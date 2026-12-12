// Compromisos: una necesidad puede recibir de varios donantes y una donación
// repartirse entre varias necesidades. Proponer no reserva; aceptar sí, y nunca por encima de lo disponible.
import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppContext, AppEnv } from '../env.js';
import type { Db, Row, Statement } from '../db/types.js';
import { DELIVERY_MODES, DONATION_AUTO, DONATION_OPEN, NEED_AUTO, NEED_OPEN, UNIT_LABELS, type Unit } from '../../shared/constants.js';
import { actorLabel, getActor, newManageToken, ownsPub, sha256Hex } from '../access.js';
import { donationStatusStmt, movementStmt, needStatusStmt, notifyStmt, pubRecipient } from '../domain.js';
import {
  fail,
  idSchema,
  insertStmt,
  isoDateSchema,
  latSchema,
  lngSchema,
  newId,
  nowIso,
  optionalText,
  qtySchema,
  rateLimit,
  readJson,
  readPublicForm,
  runAtomic,
  transition,
  verifyTurnstile,
} from '../http.js';
import { checkPlace, contactFields, isPublic } from './publications.js';

const unitText = (u: unknown) => UNIT_LABELS[u as Unit] ?? String(u);
const n = (v: unknown) => Number(v ?? 0);

async function loadNeed(db: Db, id: string) {
  return db.get<Row>('SELECT * FROM needs WHERE id = ?', [id]);
}
async function loadDonation(db: Db, id: string) {
  return db.get<Row>('SELECT * FROM donations WHERE id = ?', [id]);
}

type Side = 'donante' | 'beneficiario' | 'coordinacion';

function proposerSide(a: Actor, need: Row, donation: Row): Side {
  if (ownsPub(a, donation)) return 'donante';
  if (ownsPub(a, need)) return 'beneficiario';
  if (a.isStaff) return 'coordinacion';
  return fail(403, 'Para proponer un compromiso tienes que gestionar la necesidad o la donación.');
}

/** Quién responde a una propuesta: la otra parte (o coordinación). */
function canRespond(a: Actor, c: Row, need: Row, donation: Row): boolean {
  if (a.isStaff) return true;
  if (c.proposed_by === 'donante') return ownsPub(a, need);
  if (c.proposed_by === 'beneficiario') return ownsPub(a, donation);
  return ownsPub(a, need) || ownsPub(a, donation);
}

const linesText = (lines: { qty: number; unit: unknown; label: unknown }[]) =>
  lines.map((l) => `${l.qty} ${unitText(l.unit)} de ${String(l.label).toLowerCase()}`).join(', ');

interface ProposalLine {
  need_item_id: string;
  donation_item_id: string;
  qty: number;
}

/** Valida y arma las sentencias de una propuesta. Las cantidades se revisan otra vez al aceptar. */
async function buildProposal(
  db: Db,
  actor: Actor,
  need: Row,
  donation: Row,
  lines: ProposalLine[],
  message: string,
  side: Side,
  extraNeedItems: Row[] = [],
  extraDonationItems: Row[] = [],
): Promise<{ stmts: Statement[]; ids: string[] }> {
  // Si se agregan productos nuevos a la necesidad, una necesidad "cubierta" vuelve a abrirse.
  const needOk = (extraNeedItems.length ? NEED_AUTO : NEED_OPEN) as readonly string[];
  if (!needOk.includes(String(need.status)) || !isPublic(need)) {
    fail(409, 'Esta necesidad ya no recibe ofrecimientos.');
  }
  if (!(DONATION_OPEN as readonly string[]).includes(String(donation.status)) || !isPublic(donation)) {
    fail(409, 'Esta donación ya no está disponible.');
  }
  const needItems = new Map(
    [...(await db.all<Row>('SELECT * FROM need_items WHERE need_id = ?', [need.id as string])), ...extraNeedItems].map((r) => [String(r.id), r]),
  );
  const donationItems = new Map(
    [...(await db.all<Row>('SELECT * FROM donation_items WHERE donation_id = ?', [donation.id as string])), ...extraDonationItems].map((r) => [
      String(r.id),
      r,
    ]),
  );
  const open = await db.all<{ need_item_id: string; donation_item_id: string }>(
    "SELECT need_item_id, donation_item_id FROM commitments WHERE need_id = ? AND donation_id = ? AND status = 'propuesto'",
    [need.id as string, donation.id as string],
  );
  const openPairs = new Set(open.map((o) => `${o.need_item_id}|${o.donation_item_id}`));
  const seen = new Set<string>();
  const now = nowIso();
  const stmts: Statement[] = [];
  const ids: string[] = [];
  const summary: { qty: number; unit: unknown; label: unknown }[] = [];
  for (const l of lines) {
    const ni = needItems.get(l.need_item_id);
    const di = donationItems.get(l.donation_item_id);
    if (!ni || !di) fail(400, 'Uno de los productos no pertenece a esta necesidad o donación.');
    if (ni!.unit !== di!.unit) {
      fail(400, `Las unidades no coinciden para ${String(ni!.label)}: ${unitText(ni!.unit)} y ${unitText(di!.unit)}.`);
    }
    const pair = `${l.need_item_id}|${l.donation_item_id}`;
    if (seen.has(pair)) fail(400, 'Hay un producto repetido.');
    seen.add(pair);
    if (openPairs.has(pair)) fail(409, `Ya hay una propuesta pendiente para ${String(ni!.label)}.`);
    const pending = n(ni!.qty_requested) - n(ni!.qty_committed) - n(ni!.qty_received);
    const free = n(di!.qty_available) - n(di!.qty_committed) - n(di!.qty_delivered);
    if (l.qty > pending) fail(409, `Para ${String(ni!.label)} solo faltan ${Math.max(0, pending)} ${unitText(ni!.unit)}.`);
    if (l.qty > free) fail(409, `De ${String(di!.label)} solo quedan ${Math.max(0, free)} ${unitText(di!.unit)} disponibles.`);
    const id = newId();
    ids.push(id);
    summary.push({ qty: l.qty, unit: ni!.unit, label: ni!.label });
    stmts.push(
      insertStmt('commitments', {
        id,
        need_id: need.id as string,
        need_item_id: l.need_item_id,
        donation_id: donation.id as string,
        donation_item_id: l.donation_item_id,
        qty: l.qty,
        status: 'propuesto',
        proposed_by: side,
        message,
        created_by_user_id: actor.user?.id ?? null,
        created_at: now,
        updated_at: now,
      }),
    );
  }
  const text = linesText(summary);
  if (side !== 'beneficiario') {
    stmts.push(notifyStmt(pubRecipient('need', need), 'propuesta', 'Te ofrecen ayuda', `${text}. Revisa y acepta lo que te sirva.`, `#/gestionar/necesidad/${need.id}`, now));
  }
  if (side !== 'donante') {
    stmts.push(
      notifyStmt(pubRecipient('donation', donation), 'propuesta', 'Piden tu donación', `${text} para «${String(need.title)}».`, `#/gestionar/donacion/${donation.id}`, now),
    );
  }
  return { stmts, ids };
}

const lineSchema = z.object({ need_item_id: idSchema, donation_item_id: idSchema, qty: qtySchema });

export const commitmentRoutes = new Hono<AppEnv>();

// Proponer entre una necesidad y una donación ya publicadas.
commitmentRoutes.post('/', async (c) => {
  const db = c.get('db');
  await rateLimit(c, 'proponer', 60, 3600);
  const b = await readJson(
    c,
    z.object({ need_id: idSchema, donation_id: idSchema, lines: z.array(lineSchema).min(1).max(20), message: optionalText(500) }),
  );
  const actor = await getActor(c);
  const need = await loadNeed(db, b.need_id);
  const donation = await loadDonation(db, b.donation_id);
  if (!need || !donation) fail(404, 'No encontramos la necesidad o la donación.');
  const side = proposerSide(actor, need!, donation!);
  const { stmts, ids } = await buildProposal(db, actor, need!, donation!, b.lines, b.message ?? '', side);
  await runAtomic(db, stmts);
  return c.json({ ids }, 201);
});

// "Quiero ayudar": ofrecer a una necesidad sin haber publicado antes una donación.
const offerSchema = z.object({
  need_id: idSchema,
  lines: z.array(z.object({ need_item_id: idSchema, qty: qtySchema })).min(1).max(20),
  message: optionalText(500),
  title: z.string().trim().min(3).max(120).optional(),
  province_code: z.string().regex(/^\d{2}$/),
  canton_code: z.string().regex(/^\d{4}$/),
  locality: optionalText(120),
  lat: latSchema.nullable().optional(),
  lng: lngSchema.nullable().optional(),
  delivery_mode: z.enum(DELIVERY_MODES),
  available_until: isoDateSchema.nullable().optional(),
  ...contactFields,
  org_id: z.string().max(64).nullable().optional(),
  consent: z.literal(true, { error: 'Debes aceptar el aviso de privacidad.' }),
  turnstile_token: z.string().max(4096).optional(),
});

commitmentRoutes.post('/offer', async (c) => {
  const db = c.get('db');
  await rateLimit(c, 'ofrecer', 20, 3600);
  const b = await readPublicForm(c, offerSchema);
  if (!b) return c.json({ donation_id: newId(), ids: [] }, 201);
  await verifyTurnstile(c, b.turnstile_token);
  checkPlace(b);
  const actor = await getActor(c);
  if (b.org_id && !actor.orgs.has(b.org_id)) fail(403, 'Solo los miembros de la organización pueden ofrecer en su nombre.');
  const need = await loadNeed(db, b.need_id);
  if (!need) fail(404, 'No encontramos esa necesidad.');
  if (ownsPub(actor, need)) fail(400, 'Esta necesidad es tuya.');
  const needItems = new Map((await db.all<Row>('SELECT * FROM need_items WHERE need_id = ?', [b.need_id])).map((r) => [String(r.id), r]));

  const now = nowIso();
  const donationId = newId();
  const token = actor.user ? null : newManageToken();
  const donation: Row = {
    id: donationId,
    title: b.title ?? `Aporte para: ${String(need!.title)}`.slice(0, 120),
    description: '',
    province_code: b.province_code,
    canton_code: b.canton_code,
    locality: b.locality ?? '',
    address: '',
    lat: b.lat ?? null,
    lng: b.lng ?? null,
    delivery_mode: b.delivery_mode,
    available_until: b.available_until ?? null,
    status: 'disponible',
    verification_status: 'sin_verificar',
    hidden: 0,
    owner_user_id: actor.user?.id ?? null,
    org_id: b.org_id ?? null,
    manage_token_hash: token ? await sha256Hex(token) : null,
    contact_name: b.contact_name,
    contact_phone: b.contact_phone,
    share_contact: b.share_contact ? 1 : 0,
    confirmed_at: now,
    created_at: now,
    updated_at: now,
  };
  const { verification_status: _v, hidden: _h, ...donationInsert } = donation;
  const stmts: Statement[] = [insertStmt('donations', donationInsert as Record<string, string | number | null>)];
  const donationItems: Row[] = [];
  const lines: ProposalLine[] = [];
  const label = actorLabel(actor, 'donation');
  b.lines.forEach((l, i) => {
    const ni = needItems.get(l.need_item_id);
    if (!ni) fail(400, 'Uno de los productos no pertenece a esta necesidad.');
    const di: Row = {
      id: newId(),
      donation_id: donationId,
      product_id: ni!.product_id ?? null,
      category: ni!.category,
      label: ni!.label,
      unit: ni!.unit,
      qty_available: l.qty,
      qty_committed: 0,
      qty_delivered: 0,
      sort: i,
    };
    donationItems.push(di);
    const { qty_committed: _c, qty_delivered: _d, ...ins } = di;
    stmts.push(insertStmt('donation_items', ins as Record<string, string | number | null>));
    stmts.push(movementStmt({ kind: 'publicacion', qty: l.qty, donation_id: donationId, donation_item_id: String(di.id), actor: label, actor_user_id: actor.user?.id }, now));
    lines.push({ need_item_id: l.need_item_id, donation_item_id: String(di.id), qty: l.qty });
  });
  const proposal = await buildProposal(db, actor, need!, donation, lines, b.message ?? '', 'donante', [], donationItems);
  await runAtomic(db, [...stmts, ...proposal.stmts]);
  return c.json({ donation_id: donationId, manage_token: token, ids: proposal.ids }, 201);
});

// Ayudar a varias necesidades de una zona en un solo envío: se crea una donación con lo que se da
// (sumado por producto y unidad) y una propuesta para cada necesidad. Cada quien acepta lo suyo.
const offerManySchema = offerSchema.omit({ need_id: true, lines: true }).extend({
  offers: z
    .array(z.object({ need_id: idSchema, lines: z.array(z.object({ need_item_id: idSchema, qty: qtySchema })).min(1).max(20) }))
    .min(1)
    .max(10),
});

commitmentRoutes.post('/offer-many', async (c) => {
  const db = c.get('db');
  await rateLimit(c, 'ofrecer', 20, 3600);
  const b = await readPublicForm(c, offerManySchema);
  if (!b) return c.json({ donation_id: newId(), ids: [] }, 201);
  await verifyTurnstile(c, b.turnstile_token);
  checkPlace(b);
  const actor = await getActor(c);
  if (b.org_id && !actor.orgs.has(b.org_id)) fail(403, 'Solo los miembros de la organización pueden ofrecer en su nombre.');
  if (new Set(b.offers.map((o) => o.need_id)).size !== b.offers.length) fail(400, 'Hay una necesidad repetida.');

  const needs: Row[] = [];
  const needItems = new Map<string, Row>();
  for (const o of b.offers) {
    const need = await loadNeed(db, o.need_id);
    if (!need) fail(404, 'No encontramos una de las necesidades. Recarga la página.');
    if (ownsPub(actor, need!)) fail(400, `«${String(need!.title)}» es tuya: no puedes ofrecerte ayuda a ti mismo.`);
    needs.push(need!);
    for (const r of await db.all<Row>('SELECT * FROM need_items WHERE need_id = ?', [o.need_id])) needItems.set(String(r.id), r);
  }

  const now = nowIso();
  const donationId = newId();
  const token = actor.user ? null : newManageToken();
  const donation: Row = {
    id: donationId,
    title: (b.title ?? `Aporte para: ${needs.length === 1 ? String(needs[0].title) : `${needs.length} necesidades`}`).slice(0, 120),
    description: '',
    province_code: b.province_code,
    canton_code: b.canton_code,
    locality: b.locality ?? '',
    address: '',
    lat: b.lat ?? null,
    lng: b.lng ?? null,
    delivery_mode: b.delivery_mode,
    available_until: b.available_until ?? null,
    status: 'disponible',
    verification_status: 'sin_verificar',
    hidden: 0,
    owner_user_id: actor.user?.id ?? null,
    org_id: b.org_id ?? null,
    manage_token_hash: token ? await sha256Hex(token) : null,
    contact_name: b.contact_name,
    contact_phone: b.contact_phone,
    share_contact: b.share_contact ? 1 : 0,
    confirmed_at: now,
    created_at: now,
    updated_at: now,
  };
  const { verification_status: _v, hidden: _h, ...donationInsert } = donation;
  const stmts: Statement[] = [insertStmt('donations', donationInsert as Record<string, string | number | null>)];

  // Un producto de la donación por producto y unidad: 100 litros de agua para una necesidad y 200
  // para otra son 300 litros que se reparten.
  const donationItems = new Map<string, Row>();
  const keyOf = (ni: Row) => `${ni.product_id ?? String(ni.label).trim().toLowerCase()}|${ni.unit}`;
  for (const o of b.offers) {
    for (const l of o.lines) {
      const ni = needItems.get(l.need_item_id);
      if (!ni || ni.need_id !== o.need_id) fail(400, 'Uno de los productos no pertenece a su necesidad.');
      const k = keyOf(ni!);
      const di = donationItems.get(k);
      if (di) di.qty_available = n(di.qty_available) + l.qty;
      else
        donationItems.set(k, {
          id: newId(),
          donation_id: donationId,
          product_id: ni!.product_id ?? null,
          category: ni!.category,
          label: ni!.label,
          unit: ni!.unit,
          qty_available: l.qty,
          qty_committed: 0,
          qty_delivered: 0,
          sort: donationItems.size,
        });
    }
  }
  if (donationItems.size > 20) fail(400, 'Son demasiados productos distintos para un solo envío (máximo 20).');
  const label = actorLabel(actor, 'donation');
  for (const di of donationItems.values()) {
    const { qty_committed: _c, qty_delivered: _d, ...ins } = di;
    stmts.push(insertStmt('donation_items', ins as Record<string, string | number | null>));
    stmts.push(
      movementStmt({ kind: 'publicacion', qty: n(di.qty_available), donation_id: donationId, donation_item_id: String(di.id), actor: label, actor_user_id: actor.user?.id }, now),
    );
  }
  const items = [...donationItems.values()];
  const ids: string[] = [];
  for (const [i, o] of b.offers.entries()) {
    const lines = o.lines.map((l) => ({ need_item_id: l.need_item_id, donation_item_id: String(donationItems.get(keyOf(needItems.get(l.need_item_id)!))!.id), qty: l.qty }));
    const proposal = await buildProposal(db, actor, needs[i], donation, lines, b.message ?? '', 'donante', [], items);
    stmts.push(...proposal.stmts);
    ids.push(...proposal.ids);
  }
  await runAtomic(db, stmts);
  return c.json({ donation_id: donationId, manage_token: token, ids }, 201);
});

// Dar desde una donación propia ya publicada (sobre todo, el inventario de un centro) a una o varias
// necesidades: se proponen los productos que la donación tiene, sin crear otra donación.
const offerFromSchema = z.object({
  from_donation_id: idSchema,
  message: optionalText(500),
  offers: offerManySchema.shape.offers,
});

commitmentRoutes.post('/offer-from', async (c) => {
  const db = c.get('db');
  await rateLimit(c, 'proponer', 60, 3600);
  const b = await readJson(c, offerFromSchema);
  const actor = await getActor(c);
  const donation = await loadDonation(db, b.from_donation_id);
  if (!donation || !ownsPub(actor, donation)) fail(403, 'Solo quien gestiona esa donación o ese inventario puede dar desde él.');
  if (new Set(b.offers.map((o) => o.need_id)).size !== b.offers.length) fail(400, 'Hay una necesidad repetida.');
  const dItems = await db.all<Row>('SELECT * FROM donation_items WHERE donation_id = ?', [String(donation!.id)]);
  const keyOf = (r: Row) => `${r.product_id ?? String(r.label).trim().toLowerCase()}|${r.unit}`;
  const byKey = new Map(dItems.map((r) => [keyOf(r), r]));
  const stmts: Statement[] = [];
  const ids: string[] = [];
  for (const o of b.offers) {
    const need = await loadNeed(db, o.need_id);
    if (!need) fail(404, 'No encontramos una de las necesidades. Recarga la página.');
    if (ownsPub(actor, need!)) fail(400, `«${String(need!.title)}» es tuya: no puedes ofrecerte ayuda a ti mismo.`);
    const nItems = new Map((await db.all<Row>('SELECT * FROM need_items WHERE need_id = ?', [o.need_id])).map((r) => [String(r.id), r]));
    const lines = o.lines.map((l) => {
      const ni = nItems.get(l.need_item_id);
      if (!ni) fail(400, 'Uno de los productos no pertenece a su necesidad.');
      const di = byKey.get(keyOf(ni!));
      if (!di) fail(409, `No tienes ${String(ni!.label).toLowerCase()} (${unitText(ni!.unit)}) para dar.`);
      return { need_item_id: l.need_item_id, donation_item_id: String(di!.id), qty: l.qty };
    });
    const proposal = await buildProposal(db, actor, need!, donation!, lines, b.message ?? '', 'donante');
    stmts.push(...proposal.stmts);
    ids.push(...proposal.ids);
  }
  await runAtomic(db, stmts);
  return c.json({ donation_id: String(donation!.id), ids }, 201);
});

// Pedir una donación para una necesidad propia (los productos que falten se agregan a la necesidad).
commitmentRoutes.post('/request', async (c) => {
  const db = c.get('db');
  await rateLimit(c, 'proponer', 60, 3600);
  const b = await readJson(
    c,
    z.object({
      need_id: idSchema,
      donation_id: idSchema,
      lines: z.array(z.object({ donation_item_id: idSchema, qty: qtySchema })).min(1).max(20),
      message: optionalText(500),
    }),
  );
  const actor = await getActor(c);
  const need = await loadNeed(db, b.need_id);
  const donation = await loadDonation(db, b.donation_id);
  if (!need || !donation) fail(404, 'No encontramos la necesidad o la donación.');
  if (!ownsPub(actor, need) && !actor.isStaff) fail(403, 'Solo quien publicó la necesidad puede pedir para ella.');
  if (ownsPub(actor, donation)) fail(400, 'Esta donación es tuya.');
  const needItems = await db.all<Row>('SELECT * FROM need_items WHERE need_id = ?', [b.need_id]);
  const donationItems = new Map((await db.all<Row>('SELECT * FROM donation_items WHERE donation_id = ?', [b.donation_id])).map((r) => [String(r.id), r]));
  const now = nowIso();
  const stmts: Statement[] = [];
  const created: Row[] = [];
  const lines: ProposalLine[] = [];
  const label = actorLabel(actor, 'need');
  for (const l of b.lines) {
    const di = donationItems.get(l.donation_item_id);
    if (!di) fail(400, 'Uno de los productos no pertenece a esta donación.');
    let ni =
      needItems.find((x) => di!.product_id && x.product_id === di!.product_id && x.unit === di!.unit) ??
      needItems.find((x) => x.category === di!.category && String(x.label).toLowerCase() === String(di!.label).toLowerCase() && x.unit === di!.unit);
    if (!ni) {
      ni = {
        id: newId(),
        need_id: b.need_id,
        product_id: di!.product_id ?? null,
        category: di!.category,
        label: di!.label,
        unit: di!.unit,
        qty_requested: l.qty,
        qty_committed: 0,
        qty_received: 0,
        sort: needItems.length + created.length,
      };
      created.push(ni);
      const { qty_committed: _c, qty_received: _r, ...ins } = ni;
      stmts.push(insertStmt('need_items', ins as Record<string, string | number | null>));
      stmts.push(movementStmt({ kind: 'publicacion', qty: l.qty, need_id: b.need_id, need_item_id: String(ni.id), actor: label, actor_user_id: actor.user?.id }, now));
    }
    lines.push({ need_item_id: String(ni.id), donation_item_id: l.donation_item_id, qty: l.qty });
  }
  const proposal = await buildProposal(db, actor, need!, donation!, lines, b.message ?? '', ownsPub(actor, need) ? 'beneficiario' : 'coordinacion', created);
  if (created.length) stmts.push(needStatusStmt(b.need_id, now));
  await runAtomic(db, [...stmts, ...proposal.stmts]);
  return c.json({ ids: proposal.ids }, 201);
});

async function loadCommitment(c: AppContext) {
  const db = c.get('db');
  const cm = await db.get<Row>(
    `SELECT c.*, ni.label AS need_item_label, ni.unit AS unit FROM commitments c JOIN need_items ni ON ni.id = c.need_item_id WHERE c.id = ?`,
    [c.req.param('id') ?? ''],
  );
  if (!cm) fail(404, 'No encontramos ese compromiso.');
  const need = (await loadNeed(db, String(cm!.need_id)))!;
  const donation = (await loadDonation(db, String(cm!.donation_id)))!;
  return { cm: cm!, need, donation, actor: await getActor(c), db };
}

// Aceptar (se puede aceptar una cantidad menor a la propuesta).
commitmentRoutes.post('/:id/accept', async (c) => {
  const { cm, need, donation, actor, db } = await loadCommitment(c);
  const b = await readJson(c, z.object({ qty: qtySchema.optional() }));
  if (cm.status !== 'propuesto') fail(409, 'Esta propuesta ya fue respondida.');
  if (!canRespond(actor, cm, need, donation)) fail(403, 'Esta propuesta la responde la otra parte.');
  if (!(NEED_AUTO as readonly string[]).includes(String(need.status))) fail(409, 'La necesidad ya no está abierta.');
  if (!(DONATION_AUTO as readonly string[]).includes(String(donation.status))) fail(409, 'La donación ya no está disponible.');
  const qty = b.qty ?? n(cm.qty);
  if (qty > n(cm.qty)) fail(400, 'No puedes aceptar más de lo propuesto.');
  const now = nowIso();
  const id = String(cm.id);
  const side = ownsPub(actor, need) ? 'need' : ownsPub(actor, donation) ? 'donation' : undefined;
  const text = `${qty} ${unitText(cm.unit)} de ${String(cm.need_item_label).toLowerCase()}`;
  const stmts: Statement[] = [
    transition(`commitment:${id}:propuesto`, now),
    { sql: 'UPDATE need_items SET qty_committed = qty_committed + ? WHERE id = ?', params: [qty, cm.need_item_id as string] },
    { sql: 'UPDATE donation_items SET qty_committed = qty_committed + ? WHERE id = ?', params: [qty, cm.donation_item_id as string] },
    { sql: "UPDATE commitments SET status = 'aceptado', qty = ?, updated_at = ? WHERE id = ?", params: [qty, now, id] },
    movementStmt(
      {
        kind: 'compromiso',
        qty,
        need_id: String(need.id),
        need_item_id: String(cm.need_item_id),
        donation_id: String(donation.id),
        donation_item_id: String(cm.donation_item_id),
        commitment_id: id,
        actor: actorLabel(actor, side),
        actor_user_id: actor.user?.id,
      },
      now,
    ),
    needStatusStmt(String(need.id), now),
    donationStatusStmt(String(donation.id), now),
  ];
  if (cm.proposed_by !== 'beneficiario') {
    stmts.push(notifyStmt(pubRecipient('donation', donation), 'aceptado', 'Aceptaron tu ofrecimiento', `${text}. Coordinen la entrega.`, `#/gestionar/donacion/${donation.id}`, now));
  }
  if (cm.proposed_by !== 'donante') {
    stmts.push(notifyStmt(pubRecipient('need', need), 'aceptado', 'Aceptaron tu pedido', `${text}. Coordinen la entrega.`, `#/gestionar/necesidad/${need.id}`, now));
  }
  await runAtomic(db, stmts);
  return c.json({ ok: true });
});

commitmentRoutes.post('/:id/reject', async (c) => {
  const { cm, need, donation, actor, db } = await loadCommitment(c);
  const b = await readJson(c, z.object({ reason: optionalText(300) }));
  if (cm.status !== 'propuesto') fail(409, 'Esta propuesta ya fue respondida.');
  if (!canRespond(actor, cm, need, donation)) fail(403, 'Esta propuesta la responde la otra parte.');
  const now = nowIso();
  const id = String(cm.id);
  const proposerKind = cm.proposed_by === 'beneficiario' ? 'need' : 'donation';
  const proposer = proposerKind === 'need' ? need : donation;
  await runAtomic(db, [
    transition(`commitment:${id}:propuesto`, now),
    { sql: "UPDATE commitments SET status = 'rechazado', reason = ?, updated_at = ? WHERE id = ?", params: [b.reason ?? '', now, id] },
    notifyStmt(
      pubRecipient(proposerKind, proposer),
      'rechazado',
      'No aceptaron tu propuesta',
      b.reason ? `Motivo: ${b.reason}` : `${String(cm.need_item_label)}: la otra parte no la aceptó.`,
      `#/gestionar/${proposerKind === 'need' ? 'necesidad' : 'donacion'}/${proposer.id}`,
      now,
    ),
  ]);
  return c.json({ ok: true });
});

// Cancelar: libera lo que no se entregó.
commitmentRoutes.post('/:id/cancel', async (c) => {
  const { cm, need, donation, actor, db } = await loadCommitment(c);
  const b = await readJson(c, z.object({ reason: optionalText(300) }));
  const owns = ownsPub(actor, need) || ownsPub(actor, donation);
  if (!owns && !actor.isStaff) fail(403, 'Solo las partes o coordinación pueden cancelar.');
  const now = nowIso();
  const id = String(cm.id);
  const side = ownsPub(actor, need) ? 'need' : ownsPub(actor, donation) ? 'donation' : undefined;
  const stmts: Statement[] = [];
  if (cm.status === 'propuesto') {
    stmts.push(transition(`commitment:${id}:propuesto`, now));
  } else if (cm.status === 'aceptado') {
    const open = await db.get<{ code: string }>(
      `SELECT d.code FROM delivery_lines l JOIN deliveries d ON d.id = l.delivery_id
       WHERE l.commitment_id = ? AND d.status NOT IN ('recibida', 'recibida_parcial', 'cancelada') LIMIT 1`,
      [id],
    );
    if (open) fail(409, `Hay una entrega en curso (${open.code}). Cancélala o recíbela primero.`);
    const release = n(cm.qty) - n(cm.qty_delivered);
    stmts.push(transition(`commitment:${id}:aceptado`, now));
    if (release > 0) {
      stmts.push(
        { sql: 'UPDATE need_items SET qty_committed = qty_committed - ? WHERE id = ?', params: [release, cm.need_item_id as string] },
        { sql: 'UPDATE donation_items SET qty_committed = qty_committed - ? WHERE id = ?', params: [release, cm.donation_item_id as string] },
        movementStmt(
          {
            kind: 'liberacion',
            qty: -release,
            need_id: String(need.id),
            need_item_id: String(cm.need_item_id),
            donation_id: String(donation.id),
            donation_item_id: String(cm.donation_item_id),
            commitment_id: id,
            actor: actorLabel(actor, side),
            actor_user_id: actor.user?.id,
            note: b.reason,
          },
          now,
        ),
      );
    }
  } else {
    fail(409, 'Este compromiso ya está cerrado.');
  }
  stmts.push({ sql: "UPDATE commitments SET status = 'cancelado', reason = ?, updated_at = ? WHERE id = ?", params: [b.reason ?? '', now, id] });
  stmts.push(needStatusStmt(String(need.id), now), donationStatusStmt(String(donation.id), now));
  const text = `${String(cm.need_item_label)}${b.reason ? `. Motivo: ${b.reason}` : ''}`;
  if (side !== 'need') stmts.push(notifyStmt(pubRecipient('need', need), 'cancelado', 'Se canceló un compromiso', text, `#/gestionar/necesidad/${need.id}`, now));
  if (side !== 'donation') stmts.push(notifyStmt(pubRecipient('donation', donation), 'cancelado', 'Se canceló un compromiso', text, `#/gestionar/donacion/${donation.id}`, now));
  await runAtomic(db, stmts);
  return c.json({ ok: true });
});
