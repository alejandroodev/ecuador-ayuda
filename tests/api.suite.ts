// Pruebas de la API que se ejecutan igual contra SQLite y contra Postgres (PGlite).
// Recorren los flujos principales: publicar, coincidir, comprometer, entregar, verificar y coordinar.
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { configFromEnv } from '../src/server/config.js';
import type { Db } from '../src/server/db/types.js';
import { runMigrations } from '../src/server/db/migrate.js';
import { loadMigrationFiles } from '../src/server/db/migrate-node.js';
import { memoryStore } from '../src/server/files/store.js';

const ADMIN = { email: 'admin@ejemplo.test', password: 'clave-de-prueba-123' };
const PASSWORD = 'clave-segura-123';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, ...new Array(64).fill(7), 0xff, 0xd9]);
const WEBP = new Uint8Array([...new TextEncoder().encode('RIFF'), 0x20, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8 '), ...new Array(24).fill(3)]);

// Datos personales de prueba que nunca deben aparecer en respuestas públicas.
const NEED_PHONE = '0991234567';
const NEED_NAME = 'María Pérez';
const NEED_ADDRESS = 'Calle 12 y avenida principal';
const DONOR_PHONE = '0987654321';
const DONOR_NAME = 'Carlos Ruiz';
const SECRET_NOTE = 'Llamar al timbre azul';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

interface CallOpts {
  as?: string;
  tokens?: string[];
  raw?: { type: string; data: Uint8Array };
  form?: FormData;
  headers?: Record<string, string>;
}

const needBody = (over: Record<string, unknown> = {}) => ({
  title: 'Agua y comida para familias del barrio',
  description: 'Familias afectadas por la inundación',
  beneficiary_type: 'familia',
  people_count: 25,
  province_code: '09',
  canton_code: '0901',
  locality: 'Barrio Las Malvinas',
  address: NEED_ADDRESS,
  lat: -2.170998,
  lng: -79.922359,
  urgency: 'critica',
  contact_name: NEED_NAME,
  contact_phone: NEED_PHONE,
  share_contact: true,
  items: [
    { product_id: 'agua-potable', unit: 'litros', qty: 100 },
    { product_id: 'kit-alimenticio', unit: 'kits', qty: 10 },
    { category: 'higiene', label: 'Jabón', unit: 'unidades', qty: 30 },
  ],
  consent: true,
  ...over,
});

const donationBody = (over: Record<string, unknown> = {}) => ({
  title: 'Agua embotellada y kits de comida',
  province_code: '09',
  canton_code: '0901',
  locality: 'Urdesa',
  address: 'Bodega 4',
  lat: -2.19,
  lng: -79.88,
  delivery_mode: 'entrega',
  contact_name: DONOR_NAME,
  contact_phone: DONOR_PHONE,
  share_contact: true,
  items: [
    { product_id: 'agua-potable', unit: 'litros', qty: 60 },
    { product_id: 'kit-alimenticio', unit: 'kits', qty: 10 },
  ],
  consent: true,
  ...over,
});

export function apiSuite(name: string, makeDb: () => Promise<Db>) {
  describe(`API (${name})`, () => {
    let app: ReturnType<typeof createApp>;
    const cookies = new Map<string, string>();
    const users = new Map<string, Json>();
    const deletedKeys: string[] = [];
    let ip = 0;

    async function call(method: string, path: string, body?: unknown, opts: CallOpts = {}) {
      ip++;
      const headers: Record<string, string> = {
        'x-real-ip': `10.${(ip >> 16) & 255}.${(ip >> 8) & 255}.${ip & 255}`,
        origin: 'http://localhost',
      };
      let payload: BodyInit | undefined;
      if (opts.form) {
        payload = opts.form; // el límite del formulario lo pone la petición
      } else if (opts.raw) {
        headers['content-type'] = opts.raw.type;
        payload = opts.raw.data as BodyInit;
      } else if (body !== undefined) {
        headers['content-type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      if (opts.as) {
        const ck = cookies.get(opts.as);
        if (!ck) throw new Error(`No hay sesión para ${opts.as}`);
        headers.cookie = ck;
      }
      if (opts.tokens?.length) headers['x-manage-token'] = opts.tokens.join(',');
      Object.assign(headers, opts.headers);
      const res = await app.request(`http://localhost${path}`, { method, headers, body: payload });
      const type = res.headers.get('content-type') ?? '';
      const data: Json = type.includes('application/json') ? await res.json() : null;
      return { status: res.status, data, res };
    }

    /** Llama y exige el código esperado (muestra el error de la API si no coincide). */
    async function expectCall(status: number, method: string, path: string, body?: unknown, opts: CallOpts = {}): Promise<Json> {
      const r = await call(method, path, body, opts);
      expect(r.status, `${method} ${path}: ${JSON.stringify(r.data)}`).toBe(status);
      return r.data;
    }

    const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0];

    async function register(key: string, nameText: string, email: string) {
      const r = await call('POST', '/api/auth/register', { name: nameText, email, password: PASSWORD, consent: true });
      expect(r.status, JSON.stringify(r.data)).toBe(201);
      cookies.set(key, cookieOf(r.res));
      users.set(key, r.data.user);
      return r.data.user;
    }

    beforeAll(async () => {
      const db = await makeDb();
      testDb = db;
      await runMigrations(db, loadMigrationFiles(db.dialect));
      const config = configFromEnv({
        JWT_SECRET: 'secreto-de-pruebas-0123456789abcdef',
        ADMIN_EMAIL: ADMIN.email,
        ADMIN_PASSWORD: ADMIN.password,
        PBKDF2_ITERATIONS: '10000',
      });
      const store = memoryStore();
      const files = { ...store, delete: async (key: string) => (deletedKeys.push(key), store.delete(key)) };
      app = createApp(() => ({ db, config, files }));
    });

    // Estado compartido entre pruebas (se ejecutan en orden).
    let N1 = ''; // necesidad publicada sin cuenta
    let T1 = ''; // su enlace de gestión
    let DA = ''; // donación con cuenta (donante)
    let DB = ''; // donación creada al ofrecer sin cuenta
    let TB = '';
    let N2 = ''; // necesidad de una organización
    let N3 = ''; // necesidad del verificador
    let ORG = '';
    let testDb: Db;
    let D1 = '';
    let D1code = '';
    let D3 = '';
    let item: Record<string, string> = {};
    let cWaterA = '';
    let cKitA = '';
    let cWaterB = '';
    let acceptedA = 0;
    let acceptedB = 0;

    it('responde /api/health y /api/config', async () => {
      expect((await expectCall(200, 'GET', '/api/health')).ok).toBe(true);
      const cfg = await expectCall(200, 'GET', '/api/config');
      expect(cfg.photos).toBe(true);
      expect(cfg.appName).toBe('Ecuador Ayuda');
    });

    it('cuentas: primer administrador, registro y roles', async () => {
      expect((await call('POST', '/api/auth/login', { email: ADMIN.email, password: 'mala' })).status).toBe(401);
      const r = await call('POST', '/api/auth/login', ADMIN);
      expect(r.status).toBe(200);
      expect(r.data.user.role).toBe('admin');
      expect(r.res.headers.get('set-cookie')).toContain('HttpOnly');
      cookies.set('admin', cookieOf(r.res));

      // Nadie puede registrarse con el correo reservado del administrador.
      expect((await call('POST', '/api/auth/register', { name: 'Intruso', email: ADMIN.email, password: PASSWORD, consent: true })).status).toBe(409);
      // Sin consentimiento no hay registro.
      expect((await call('POST', '/api/auth/register', { name: 'Sin aviso', email: 'x@ejemplo.test', password: PASSWORD })).status).toBe(400);

      await register('donante', 'Carlos Donante', 'donante@ejemplo.test');
      await register('verif', 'Vera Verificadora', 'verif@ejemplo.test');
      await register('org', 'Olga Organización', 'org@ejemplo.test');
      await register('miembro', 'Mario Miembro', 'miembro@ejemplo.test');
      await register('vol', 'Valeria Voluntaria', 'vol@ejemplo.test');
      await register('otro', 'Óscar Otro', 'otro@ejemplo.test');
      expect((await call('POST', '/api/auth/register', { name: 'Repetido', email: 'otro@ejemplo.test', password: PASSWORD, consent: true })).status).toBe(409);

      // Solo un administrador cambia roles.
      expect((await call('PATCH', `/api/admin/users/${users.get('verif').id}`, { role: 'verificador' }, { as: 'otro' })).status).toBe(403);
      await expectCall(200, 'PATCH', `/api/admin/users/${users.get('verif').id}`, { role: 'verificador' }, { as: 'admin' });
      const me = await expectCall(200, 'GET', '/api/auth/me', undefined, { as: 'verif' });
      expect(me.user.role).toBe('verificador');
    });

    it('publicar una necesidad sin cuenta devuelve un enlace de gestión', async () => {
      const r = await expectCall(201, 'POST', '/api/needs', needBody());
      N1 = r.id;
      T1 = r.manage_token;
      expect(T1).toMatch(/^[A-Za-z0-9_-]{40,}$/);
      // Sin consentimiento no se publica.
      expect((await call('POST', '/api/needs', needBody({ consent: false }))).status).toBe(400);
      // Provincia y cantón deben coincidir.
      expect((await call('POST', '/api/needs', needBody({ province_code: '17', canton_code: '0901' }))).status).toBe(400);
      // Un borrador no aparece en público.
      const draft = await expectCall(201, 'POST', '/api/needs', needBody({ title: 'Borrador de prueba', publish: false }));
      const list = await expectCall(200, 'GET', '/api/needs?status=todas');
      expect(list.items.some((n: Json) => n.id === draft.id)).toBe(false);
    });

    it('la vista pública no expone datos personales ni la ubicación exacta', async () => {
      const list = await expectCall(200, 'GET', '/api/needs');
      const pub = list.items.find((n: Json) => n.id === N1);
      expect(pub).toBeTruthy();
      expect(pub.lat).toBe(-2.17);
      expect(pub.lng).toBe(-79.92);
      expect(pub.publisher.name).toBeNull();
      const detail = await expectCall(200, 'GET', `/api/needs/${N1}`);
      for (const body of [JSON.stringify(list), JSON.stringify(detail)]) {
        for (const secret of [NEED_PHONE, NEED_NAME, NEED_ADDRESS, '-2.170998', '-79.922359']) expect(body).not.toContain(secret);
      }
      item = Object.fromEntries(detail.items.map((i: Json) => [i.product_id ?? 'jabon', i.id]));
      // La gestión exige el enlace (o la cuenta).
      expect((await call('GET', `/api/needs/${N1}/manage`)).status).toBe(403);
      const manage = await expectCall(200, 'GET', `/api/needs/${N1}/manage`, undefined, { tokens: [T1] });
      expect(manage.pub.contact_phone).toBe(NEED_PHONE);
      expect(manage.pub.lat).toBe(-2.170998);
    });

    it('filtra por provincia, categoría, urgencia y texto', async () => {
      const has = async (qs: string) => (await expectCall(200, 'GET', `/api/needs?${qs}`)).items.some((n: Json) => n.id === N1);
      expect(await has('province=09')).toBe(true);
      expect(await has('province=17')).toBe(false);
      expect(await has('canton=0901')).toBe(true);
      expect(await has('category=higiene')).toBe(true);
      expect(await has('category=salud')).toBe(false);
      expect(await has('urgency=critica')).toBe(true);
      expect(await has('urgency=baja')).toBe(false);
      expect(await has('q=malvinas')).toBe(true);
      expect(await has('q=jab')).toBe(true);
      expect(await has('q=zzzz')).toBe(false);
      const near = await expectCall(200, 'GET', '/api/needs?sort=cerca&lat=-2.2&lng=-79.9');
      expect(near.items[0].distance_km).toBeTypeOf('number');
    });

    it('una donación con cuenta aparece en las coincidencias de la necesidad', async () => {
      const r = await expectCall(201, 'POST', '/api/donations', donationBody(), { as: 'donante' });
      DA = r.id;
      expect(r.manage_token).toBeNull();
      const m = await expectCall(200, 'GET', `/api/needs/${N1}/matches`);
      const match = m.items.find((x: Json) => x.pub.id === DA);
      expect(match).toBeTruthy();
      expect(match.score).toBeGreaterThan(0);
      expect(match.lines.length).toBeGreaterThanOrEqual(2);
      const back = await expectCall(200, 'GET', `/api/donations/${DA}/matches`);
      expect(back.items.some((x: Json) => x.pub.id === N1)).toBe(true);
    });

    it('proponer respeta cantidades, unidades y permisos', async () => {
      const da = await expectCall(200, 'GET', `/api/donations/${DA}`);
      item.waterDA = da.items.find((i: Json) => i.product_id === 'agua-potable').id;
      item.kitDA = da.items.find((i: Json) => i.product_id === 'kit-alimenticio').id;
      const line = (needItem: string, donationItem: string, qty: number) => ({ need_item_id: needItem, donation_item_id: donationItem, qty });

      // Más de lo que falta: rechazado.
      expect((await call('POST', '/api/commitments', { need_id: N1, donation_id: DA, lines: [line(item['agua-potable'], item.waterDA, 200)] }, { as: 'donante' })).status).toBe(409);
      // Unidades distintas: rechazado.
      expect((await call('POST', '/api/commitments', { need_id: N1, donation_id: DA, lines: [line(item.jabon, item.waterDA, 5)] }, { as: 'donante' })).status).toBe(400);
      // Quien no gestiona ninguna de las dos partes no puede proponer.
      expect((await call('POST', '/api/commitments', { need_id: N1, donation_id: DA, lines: [line(item['agua-potable'], item.waterDA, 5)] }, { as: 'otro' })).status).toBe(403);

      const r = await expectCall(
        201,
        'POST',
        '/api/commitments',
        { need_id: N1, donation_id: DA, lines: [line(item['agua-potable'], item.waterDA, 60), line(item['kit-alimenticio'], item.kitDA, 4)], message: 'Puedo llevarlo mañana' },
        { as: 'donante' },
      );
      [cWaterA, cKitA] = r.ids;
      // Proponer no reserva: la donación sigue disponible.
      const da2 = await expectCall(200, 'GET', `/api/donations/${DA}`);
      expect(da2.status).toBe('disponible');
      // No se repite una propuesta pendiente.
      expect((await call('POST', '/api/commitments', { need_id: N1, donation_id: DA, lines: [line(item['agua-potable'], item.waterDA, 10)] }, { as: 'donante' })).status).toBe(409);
    });

    it('ofrecer sin cuenta crea la donación, la propuesta y el aviso', async () => {
      const r = await expectCall(201, 'POST', '/api/commitments/offer', {
        need_id: N1,
        lines: [{ need_item_id: item['agua-potable'], qty: 50 }],
        province_code: '09',
        canton_code: '0901',
        delivery_mode: 'retiro',
        contact_name: 'Ana Andrade',
        contact_phone: '0970000000',
        share_contact: true,
        consent: true,
      });
      DB = r.donation_id;
      TB = r.manage_token;
      cWaterB = r.ids[0];
      expect(TB).toBeTruthy();
      const notes = await expectCall(200, 'GET', '/api/notifications', undefined, { tokens: [T1] });
      expect(notes.unread).toBeGreaterThanOrEqual(2);
      expect(notes.items.every((n: Json) => n.kind === 'propuesta')).toBe(true);
      // Sin enlace no se ven los avisos de otra persona.
      expect((await expectCall(200, 'GET', '/api/notifications')).items).toHaveLength(0);
    });

    it('aceptar dos propuestas a la vez nunca supera lo pedido', async () => {
      // Quien propuso no puede aceptar su propia propuesta.
      expect((await call('POST', `/api/commitments/${cKitA}/accept`, {}, { as: 'donante' })).status).toBe(403);

      const [a, b] = await Promise.all([
        call('POST', `/api/commitments/${cWaterA}/accept`, {}, { tokens: [T1] }),
        call('POST', `/api/commitments/${cWaterB}/accept`, {}, { tokens: [T1] }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      // La que falló se acepta por lo que queda (aceptar menos de lo propuesto).
      if (a.status === 200) {
        acceptedA = 60;
        acceptedB = 40;
        await expectCall(200, 'POST', `/api/commitments/${cWaterB}/accept`, { qty: 40 }, { tokens: [T1] });
      } else {
        acceptedB = 50;
        acceptedA = 50;
        await expectCall(200, 'POST', `/api/commitments/${cWaterA}/accept`, { qty: 50 }, { tokens: [T1] });
      }
      // La misma propuesta aceptada dos veces a la vez: solo una vale.
      const [k1, k2] = await Promise.all([
        call('POST', `/api/commitments/${cKitA}/accept`, {}, { tokens: [T1] }),
        call('POST', `/api/commitments/${cKitA}/accept`, {}, { tokens: [T1] }),
      ]);
      expect([k1.status, k2.status].sort()).toEqual([200, 409]);

      const n1 = await expectCall(200, 'GET', `/api/needs/${N1}`);
      const water = n1.items.find((i: Json) => i.id === item['agua-potable']);
      expect(water.qty_committed).toBe(100);
      expect(water.qty_pending).toBe(0);
      expect(n1.status).toBe('parcialmente_cubierta');
      const da = await expectCall(200, 'GET', `/api/donations/${DA}`);
      expect(da.status).toBe('parcialmente_comprometida');
    });

    it('una donación puede repartirse entre varias necesidades', async () => {
      ORG = (await expectCall(201, 'POST', '/api/organizations', { name: 'Fundación Manos Unidas', kind: 'fundacion', province_code: '09', canton_code: '0901' }, { as: 'org' })).id;
      const n2 = await expectCall(
        201,
        'POST',
        '/api/needs',
        needBody({
          title: 'Kits para el albergue municipal',
          beneficiary_type: 'albergue',
          org_id: ORG,
          lat: null,
          lng: null,
          urgency: 'alta',
          items: [{ product_id: 'kit-alimenticio', unit: 'kits', qty: 20 }],
        }),
        { as: 'org' },
      );
      N2 = n2.id;
      // Pedir más de lo libre en la donación: rechazado (quedan 6 kits sin comprometer).
      expect((await call('POST', '/api/commitments/request', { need_id: N2, donation_id: DA, lines: [{ donation_item_id: item.kitDA, qty: 7 }] }, { as: 'org' })).status).toBe(409);
      const r = await expectCall(201, 'POST', '/api/commitments/request', { need_id: N2, donation_id: DA, lines: [{ donation_item_id: item.kitDA, qty: 5 }] }, { as: 'org' });
      // La responde quien dona.
      expect((await call('POST', `/api/commitments/${r.ids[0]}/accept`, {}, { as: 'org' })).status).toBe(403);
      await expectCall(200, 'POST', `/api/commitments/${r.ids[0]}/accept`, {}, { as: 'donante' });
      const da = await expectCall(200, 'GET', `/api/donations/${DA}`);
      expect(da.items.find((i: Json) => i.id === item.kitDA).qty_free).toBe(1);
    });

    it('cancelar un compromiso aceptado libera la cantidad', async () => {
      expect((await call('POST', `/api/commitments/${cWaterB}/cancel`, { reason: 'x' }, { as: 'otro' })).status).toBe(403);
      await expectCall(200, 'POST', `/api/commitments/${cWaterB}/cancel`, { reason: 'Se dañó el vehículo' }, { tokens: [TB] });
      const n1 = await expectCall(200, 'GET', `/api/needs/${N1}`);
      const water = n1.items.find((i: Json) => i.id === item['agua-potable']);
      expect(water.qty_committed).toBe(acceptedA);
      expect(water.qty_pending).toBe(acceptedB);
      const db = await expectCall(200, 'GET', `/api/donations/${DB}`);
      expect(db.status).toBe('disponible');
      const manage = await expectCall(200, 'GET', `/api/needs/${N1}/manage`, undefined, { tokens: [T1] });
      expect(manage.movements.some((m: Json) => m.kind === 'liberacion' && m.qty === -acceptedB)).toBe(true);
    });

    it('entregas en dos viajes con recepción parcial, confirmada solo por quien recibe', async () => {
      const stats0 = await expectCall(200, 'GET', '/api/stats');
      expect(stats0.by_unit.find((u: Json) => u.unit === 'litros')?.received ?? 0).toBe(0);

      const r = await expectCall(
        201,
        'POST',
        '/api/deliveries',
        {
          need_id: N1,
          donation_id: DA,
          transport_mode: 'donante',
          lines: [
            { commitment_id: cWaterA, qty: 30 },
            { commitment_id: cKitA, qty: 4 },
          ],
          notes: SECRET_NOTE,
          transporter_name: 'Pedro Chofer',
          transporter_phone: '0961111111',
        },
        { as: 'donante' },
      );
      D1 = r.id;
      D1code = r.code;
      expect(D1code).toMatch(/^ENT-[A-Z0-9]{6}$/);
      // No se puede planificar más de lo comprometido pendiente.
      expect((await call('POST', '/api/deliveries', { need_id: N1, donation_id: DA, transport_mode: 'donante', lines: [{ commitment_id: cWaterA, qty: acceptedA }] }, { as: 'donante' })).status).toBe(409);
      // Un compromiso cancelado no se entrega.
      expect((await call('POST', '/api/deliveries', { need_id: N1, donation_id: DB, transport_mode: 'donante', lines: [{ commitment_id: cWaterB, qty: 1 }] }, { tokens: [TB] })).status).toBe(409);

      const d = await expectCall(200, 'GET', `/api/deliveries/${D1}`, undefined, { as: 'donante' });
      const waterLine = d.lines.find((l: Json) => l.unit === 'litros').id;
      const kitLine = d.lines.find((l: Json) => l.unit === 'kits').id;
      expect(d.need.contact.phone).toBe(NEED_PHONE); // la contraparte autorizó compartirlo
      expect((await call('GET', `/api/deliveries/${D1}`, undefined, { as: 'otro' })).status).toBe(403);

      await expectCall(200, 'POST', `/api/deliveries/${D1}/dispatch`, { lines: [{ line_id: waterLine, qty: 30 }, { line_id: kitLine, qty: 4 }] }, { as: 'donante' });

      // Solo quien recibe (o coordinación) confirma la recepción.
      expect((await call('POST', `/api/deliveries/${D1}/receive`, { lines: [{ line_id: waterLine, qty: 30 }] }, { as: 'donante' })).status).toBe(403);
      expect((await call('POST', `/api/deliveries/${D1}/receive`, { lines: [{ line_id: waterLine, qty: 30 }] })).status).toBe(403);

      const partial = await expectCall(200, 'POST', `/api/deliveries/${D1}/receive`, { lines: [{ line_id: waterLine, qty: 30 }, { line_id: kitLine, qty: 3 }], note: 'Faltó un kit' }, { tokens: [T1] });
      expect(partial.status).toBe('recibida_parcial');
      let n1 = await expectCall(200, 'GET', `/api/needs/${N1}`);
      expect(n1.items.find((i: Json) => i.id === item['agua-potable']).qty_received).toBe(30);
      expect(n1.items.find((i: Json) => i.id === item['kit-alimenticio']).qty_received).toBe(3);
      // Recibir más de lo planificado: rechazado.
      expect((await call('POST', `/api/deliveries/${D1}/receive`, { lines: [{ line_id: kitLine, qty: 2 }] }, { tokens: [T1] })).status).toBe(409);
      const done = await expectCall(200, 'POST', `/api/deliveries/${D1}/receive`, { lines: [{ line_id: kitLine, qty: 1 }] }, { tokens: [T1] });
      expect(done.status).toBe('recibida');
      expect((await call('POST', `/api/deliveries/${D1}/receive`, { lines: [{ line_id: kitLine, qty: 1 }] }, { tokens: [T1] })).status).toBe(409);

      // Segundo viaje con el resto del agua.
      const d2 = await expectCall(201, 'POST', '/api/deliveries', { need_id: N1, donation_id: DA, transport_mode: 'beneficiario', lines: [{ commitment_id: cWaterA, qty: acceptedA - 30 }] }, { tokens: [T1] });
      const d2detail = await expectCall(200, 'GET', `/api/deliveries/${d2.id}`, undefined, { tokens: [T1] });
      const end = await expectCall(200, 'POST', `/api/deliveries/${d2.id}/receive`, { lines: [{ line_id: d2detail.lines[0].id, qty: acceptedA - 30 }] }, { tokens: [T1] });
      expect(end.status).toBe('recibida');

      n1 = await expectCall(200, 'GET', `/api/needs/${N1}`);
      expect(n1.items.find((i: Json) => i.id === item['agua-potable']).qty_received).toBe(acceptedA);
      const manage = await expectCall(200, 'GET', `/api/needs/${N1}/manage`, undefined, { tokens: [T1] });
      expect(manage.commitments.find((c: Json) => c.id === cWaterA).status).toBe('cumplido');
      expect(manage.commitments.find((c: Json) => c.id === cKitA).status).toBe('cumplido');

      // Estadísticas: solo cuenta lo confirmado por quien recibe.
      const stats = await expectCall(200, 'GET', '/api/stats');
      expect(stats.by_unit.find((u: Json) => u.unit === 'litros').received).toBe(acceptedA);
      expect(stats.by_unit.find((u: Json) => u.unit === 'kits').received).toBe(4);
      expect(stats.deliveries.completed).toBe(2);
    });

    it('cada cambio de cantidad queda en el historial con su responsable', async () => {
      const manage = await expectCall(200, 'GET', `/api/needs/${N1}/manage`, undefined, { tokens: [T1] });
      const kinds = new Set(manage.movements.map((m: Json) => m.kind));
      for (const k of ['publicacion', 'compromiso', 'liberacion', 'recepcion']) expect(kinds.has(k)).toBe(true);
      expect(manage.movements.every((m: Json) => typeof m.actor === 'string' && m.actor.length > 0)).toBe(true);
      const dm = await expectCall(200, 'GET', `/api/donations/${DA}/manage`, undefined, { as: 'donante' });
      expect(dm.movements.some((m: Json) => m.kind === 'despacho')).toBe(true);
    });

    it('no se cierra ni se reduce lo que tiene compromisos pendientes', async () => {
      expect((await call('PATCH', `/api/needs/${N2}`, { status: 'cerrada' }, { as: 'org' })).status).toBe(409);
      const n2 = await expectCall(200, 'GET', `/api/needs/${N2}`);
      expect((await call('PATCH', `/api/needs/${N2}/items/${n2.items[0].id}`, { qty: 3 }, { as: 'org' })).status).toBe(409);
      await expectCall(200, 'PATCH', `/api/needs/${N2}/items/${n2.items[0].id}`, { qty: 25 }, { as: 'org' });
      // Quien no publicó no edita.
      expect((await call('PATCH', `/api/needs/${N1}`, { title: 'Cambiado por otro' }, { as: 'otro' })).status).toBe(403);
      await expectCall(200, 'PATCH', `/api/needs/${N1}`, { title: 'Agua y comida para 25 familias' }, { tokens: [T1] });
    });

    it('el seguimiento por código es público y sin datos personales', async () => {
      const t = await expectCall(200, 'GET', `/api/track/${D1code.toLowerCase()}`);
      expect(t.status).toBe('recibida');
      expect(t.events.length).toBeGreaterThanOrEqual(3);
      const body = JSON.stringify(t);
      for (const secret of [NEED_NAME, NEED_PHONE, DONOR_NAME, DONOR_PHONE, SECRET_NOTE, 'Pedro Chofer', '0961111111', 'Faltó un kit']) {
        expect(body).not.toContain(secret);
      }
      expect((await call('GET', '/api/track/ENT-ZZZZZZ')).status).toBe(404);
    });

    it('el contacto solo se comparte con la contraparte de un compromiso aceptado', async () => {
      const c = await expectCall(200, 'GET', `/api/needs/${N1}/contact`, undefined, { as: 'donante' });
      expect(c.contact_phone).toBe(NEED_PHONE);
      expect((await call('GET', `/api/needs/${N1}/contact`, undefined, { as: 'otro' })).status).toBe(403);
      expect((await call('GET', `/api/needs/${N1}/contact`)).status).toBe(403);
      const back = await expectCall(200, 'GET', `/api/donations/${DA}/contact`, undefined, { tokens: [T1] });
      expect(back.contact_phone).toBe(DONOR_PHONE);
    });

    it('mensajes entre las partes y consultas, con avisos', async () => {
      const conv = (await expectCall(201, 'POST', '/api/conversations', { need_id: N1, donation_id: DA }, { as: 'donante' })).id;
      expect((await expectCall(200, 'POST', '/api/conversations', { need_id: N1, donation_id: DA }, { tokens: [T1] })).id).toBe(conv);
      await expectCall(201, 'POST', `/api/conversations/${conv}/messages`, { body: 'Llego mañana a las 9' }, { as: 'donante' });
      let list = await expectCall(200, 'GET', '/api/conversations', undefined, { tokens: [T1] });
      expect(list.items.find((x: Json) => x.id === conv).unread).toBe(1);
      const thread = await expectCall(200, 'GET', `/api/conversations/${conv}`, undefined, { tokens: [T1] });
      expect(thread.messages).toHaveLength(1);
      expect(thread.messages[0].mine).toBe(false);
      list = await expectCall(200, 'GET', '/api/conversations', undefined, { tokens: [T1] });
      expect(list.items.find((x: Json) => x.id === conv).unread).toBe(0);
      await expectCall(201, 'POST', `/api/conversations/${conv}/messages`, { body: 'Perfecto, aquí estaremos' }, { tokens: [T1] });
      const notes = await expectCall(200, 'GET', '/api/notifications', undefined, { as: 'donante' });
      expect(notes.items.some((n: Json) => n.kind === 'mensaje')).toBe(true);
      await expectCall(200, 'POST', '/api/notifications/read', {}, { as: 'donante' });
      expect((await expectCall(200, 'GET', '/api/notifications/count', undefined, { as: 'donante' })).unread).toBe(0);
      // Terceros no leen la conversación.
      expect((await call('GET', `/api/conversations/${conv}`, undefined, { as: 'otro' })).status).toBe(403);
      // Consulta de una persona con cuenta sobre una publicación ajena.
      const q = (await expectCall(201, 'POST', '/api/conversations', { need_id: N1 }, { as: 'otro' })).id;
      await expectCall(201, 'POST', `/api/conversations/${q}/messages`, { body: '¿Siguen necesitando jabón?' }, { as: 'otro' });
      list = await expectCall(200, 'GET', '/api/conversations', undefined, { tokens: [T1] });
      expect(list.items.some((x: Json) => x.id === q)).toBe(true);
      expect((await call('POST', '/api/conversations', { need_id: N1 })).status).toBe(401);
    });

    it('fotos públicas de publicaciones y evidencias privadas de entregas', async () => {
      const raw = { type: 'image/jpeg', data: JPEG };
      expect((await call('POST', `/api/files?entity_type=need&entity_id=${N1}`, undefined, { raw })).status).toBe(403);
      expect((await call('POST', `/api/files?entity_type=need&entity_id=${N1}`, undefined, { raw: { type: 'image/jpeg', data: new TextEncoder().encode('no soy una foto') }, tokens: [T1] })).status).toBe(415);
      const photo = (await expectCall(201, 'POST', `/api/files?entity_type=need&entity_id=${N1}`, undefined, { raw, tokens: [T1] })).id;
      const pub = await call('GET', `/api/files/${photo}`);
      expect(pub.status).toBe(200);
      expect(pub.res.headers.get('content-type')).toBe('image/jpeg');
      expect(pub.res.headers.get('x-content-type-options')).toBe('nosniff');
      expect((await expectCall(200, 'GET', `/api/needs/${N1}`)).photos).toContain(photo);

      // Con miniatura: `?min=1` la sirve; sin miniatura, `?min=1` cae a la foto completa.
      const form = (thumb: Uint8Array<ArrayBuffer>, type: string) => {
        const f = new FormData();
        f.append('foto', new Blob([JPEG], { type: 'image/jpeg' }), 'foto.jpg');
        f.append('miniatura', new Blob([thumb], { type }), 'miniatura');
        return f;
      };
      const withThumb = await expectCall(201, 'POST', `/api/files?entity_type=need&entity_id=${N1}`, undefined, { form: form(WEBP, 'image/webp'), tokens: [T1] });
      expect(withThumb.thumb).toBe(true);
      expect((await call('GET', `/api/files/${withThumb.id}?min=1`)).res.headers.get('content-type')).toBe('image/webp');
      expect((await call('GET', `/api/files/${withThumb.id}`)).res.headers.get('content-type')).toBe('image/jpeg');
      expect((await call('GET', `/api/files/${photo}?min=1`)).res.headers.get('content-type')).toBe('image/jpeg');
      // Una miniatura que no es imagen se ignora; la foto se guarda igual.
      const badThumb = await expectCall(201, 'POST', `/api/files?entity_type=need&entity_id=${N1}`, undefined, { form: form(new TextEncoder().encode('no soy una foto'), 'image/webp'), tokens: [T1] });
      expect(badThumb.thumb).toBe(false);
      expect((await call('GET', `/api/files/${badThumb.id}?min=1`)).res.headers.get('content-type')).toBe('image/jpeg');
      // Quitar la foto borra también su miniatura.
      await expectCall(200, 'DELETE', `/api/files/${withThumb.id}`, undefined, { tokens: [T1] });
      expect(deletedKeys.filter((k) => k.includes(withThumb.id)).sort()).toEqual([
        `need/${N1}/${withThumb.id}.jpg`,
        `need/${N1}/${withThumb.id}.min.webp`,
      ]);
      expect((await call('GET', `/api/files/${withThumb.id}?min=1`)).status).toBe(404);

      // Quien gestiona la necesidad ve las fotos de lo que le ofrecen, sin salir de su vista.
      const offered = (await expectCall(201, 'POST', `/api/files?entity_type=donation&entity_id=${DB}`, undefined, { raw, tokens: [TB] })).id;
      const nm = await expectCall(200, 'GET', `/api/needs/${N1}/manage`, undefined, { tokens: [T1] });
      const fromB = nm.commitments.filter((c: Json) => c.donation_id === DB);
      expect(fromB.length).toBeGreaterThan(0);
      expect(fromB.every((c: Json) => c.other_photos.includes(offered))).toBe(true);
      expect(nm.commitments.every((c: Json) => !('other_hidden' in c))).toBe(true);

      const ev =(await expectCall(201, 'POST', `/api/files?entity_type=delivery&entity_id=${D1}`, undefined, { raw, tokens: [T1] })).id;
      expect((await call('GET', `/api/files/${ev}`)).status).toBe(403);
      expect((await call('GET', `/api/files/${ev}`, undefined, { as: 'otro' })).status).toBe(403);
      const mine = await call('GET', `/api/files/${ev}`, undefined, { as: 'donante' });
      expect(mine.status).toBe(200);
      expect(mine.res.headers.get('x-private')).toBe('1');
      expect(mine.res.headers.get('cache-control')).toContain('no-store');
      expect((await expectCall(200, 'GET', `/api/deliveries/${D1}`, undefined, { tokens: [T1] })).photos).toContain(ev);
    });

    it('verificación: con motivo, con historial y nunca de lo propio', async () => {
      N3 = (await expectCall(201, 'POST', '/api/needs', needBody({ title: 'Necesidad del verificador', items: [{ product_id: 'arroz', unit: 'kg', qty: 50 }] }), { as: 'verif' })).id;
      expect((await call('POST', '/api/verifications', { entity_type: 'need', entity_id: N3, status: 'verificada' }, { as: 'verif' })).status).toBe(403);
      expect((await call('POST', '/api/verifications', { entity_type: 'need', entity_id: N1, status: 'verificada' }, { as: 'otro' })).status).toBe(403);
      expect((await call('POST', '/api/verifications', { entity_type: 'need', entity_id: N1, status: 'rechazada' }, { as: 'verif' })).status).toBe(400);
      expect((await call('POST', '/api/verifications', { entity_type: 'need', entity_id: N1, status: 'en_revision' }, { as: 'verif' })).status).toBe(400);
      await expectCall(200, 'POST', '/api/verifications', { entity_type: 'need', entity_id: N1, status: 'verificada' }, { as: 'verif' });
      expect((await expectCall(200, 'GET', `/api/needs/${N1}`)).verification_status).toBe('verificada');
      expect((await expectCall(200, 'GET', '/api/needs?verified=1')).items.map((n: Json) => n.id)).toContain(N1);

      const queue = await expectCall(200, 'GET', '/api/verifications/queue', undefined, { as: 'verif' });
      expect(queue.needs.some((n: Json) => n.id === N3)).toBe(true);
      await expectCall(200, 'POST', '/api/verifications', { entity_type: 'need', entity_id: N3, status: 'rechazada', reason: 'No se pudo confirmar la información' }, { as: 'admin' });
      expect((await call('GET', `/api/needs/${N3}`)).status).toBe(404);
      const own = await expectCall(200, 'GET', `/api/needs/${N3}/manage`, undefined, { as: 'verif' });
      expect(own.pub.status).toBe('rechazada');
      expect(own.verifications[0].reason).toContain('No se pudo');
      const notes = await expectCall(200, 'GET', '/api/notifications', undefined, { as: 'verif' });
      expect(notes.items.some((n: Json) => n.kind === 'verificacion')).toBe(true);
      const history = await expectCall(200, 'GET', `/api/verifications/history?entity_type=need&entity_id=${N1}`, undefined, { as: 'admin' });
      expect(history.items[0].reviewer).toBe('Vera Verificadora');

      // Organizaciones: tampoco se verifican a sí mismas.
      await expectCall(200, 'POST', '/api/verifications', { entity_type: 'organization', entity_id: ORG, status: 'verificada' }, { as: 'verif' });
      expect((await expectCall(200, 'GET', `/api/organizations/${ORG}`)).verification_status).toBe('verificada');
      // Sin compromiso entre ambas no hay conversación entre partes.
      expect((await call('POST', '/api/conversations', { need_id: N3, donation_id: DA }, { as: 'donante' })).status).toBe(409);
    });

    it('denuncias: cualquiera denuncia y coordinación oculta', async () => {
      const spam = (await expectCall(201, 'POST', '/api/donations', donationBody({ title: 'Vendo celulares baratos' }), { as: 'otro' })).id;
      await expectCall(201, 'POST', '/api/reports', { entity_type: 'donation', entity_id: spam, reason: 'spam', details: 'Es publicidad' });
      expect((await call('POST', '/api/reports', { entity_type: 'donation', entity_id: 'no-existe-1234', reason: 'spam' })).status).toBe(404);
      expect((await call('GET', '/api/reports', undefined, { as: 'otro' })).status).toBe(403);
      const reports = await expectCall(200, 'GET', '/api/reports', undefined, { as: 'verif' });
      const rep = reports.items.find((r: Json) => r.entity_id === spam);
      expect(rep.entity_title).toBe('Vendo celulares baratos');
      await expectCall(200, 'PATCH', `/api/reports/${rep.id}`, { status: 'resuelta', resolution: 'Publicidad', hide: true }, { as: 'verif' });
      expect((await call('GET', `/api/donations/${spam}`)).status).toBe(404);
      expect((await expectCall(200, 'GET', '/api/donations?status=todas')).items.some((d: Json) => d.id === spam)).toBe(false);
    });

    it('organizaciones: miembros, permisos y estadísticas', async () => {
      await expectCall(201, 'POST', `/api/organizations/${ORG}/members`, { email: 'miembro@ejemplo.test' }, { as: 'org' });
      expect((await call('POST', `/api/organizations/${ORG}/members`, { email: 'miembro@ejemplo.test' }, { as: 'org' })).status).toBe(409);
      expect((await call('POST', `/api/organizations/${ORG}/members`, { email: 'nadie@ejemplo.test' }, { as: 'org' })).status).toBe(404);
      expect((await call('POST', `/api/organizations/${ORG}/members`, { email: 'otro@ejemplo.test' }, { as: 'miembro' })).status).toBe(403);
      // Un miembro gestiona las publicaciones de su organización; otros no.
      await expectCall(200, 'GET', `/api/needs/${N2}/manage`, undefined, { as: 'miembro' });
      expect((await call('GET', `/api/needs/${N2}/manage`, undefined, { as: 'otro' })).status).toBe(403);
      // La organización necesita al menos un administrador.
      expect((await call('DELETE', `/api/organizations/${ORG}/members/${users.get('org').id}`, undefined, { as: 'org' })).status).toBe(409);
      const org = await expectCall(200, 'GET', `/api/organizations/${ORG}`);
      expect(org.stats.needs).toBe(1);
      expect(org.ruc).toBeUndefined();
      const list = await expectCall(200, 'GET', '/api/organizations?verified=1');
      expect(list.items[0].open_needs).toBe(1);
      const me = await expectCall(200, 'GET', '/api/auth/me', undefined, { as: 'miembro' });
      expect(me.orgs[0].id).toBe(ORG);
    });

    it('voluntariado: un voluntario toma un traslado', async () => {
      const manage = await expectCall(200, 'GET', `/api/needs/${N2}/manage`, undefined, { as: 'org' });
      const cm = manage.commitments.find((c: Json) => c.status === 'aceptado');
      D3 = (await expectCall(201, 'POST', '/api/deliveries', { need_id: N2, donation_id: DA, transport_mode: 'voluntario', lines: [{ commitment_id: cm.id, qty: 5 }] }, { as: 'org' })).id;
      expect((await call('POST', `/api/deliveries/${D3}/take`, undefined, { as: 'vol' })).status).toBe(403); // falta el perfil
      await expectCall(200, 'PUT', '/api/volunteers/me', { province_code: '09', canton_code: '0901', has_vehicle: true, vehicle_type: 'Camioneta', availability: 'Fines de semana' }, { as: 'vol' });
      const tasks = await expectCall(200, 'GET', '/api/deliveries?scope=tasks', undefined, { as: 'vol' });
      expect(tasks.items.some((t: Json) => t.id === D3)).toBe(true);
      expect(JSON.stringify(tasks)).not.toContain(NEED_PHONE);
      await expectCall(200, 'POST', `/api/deliveries/${D3}/take`, undefined, { as: 'vol' });
      expect((await call('POST', `/api/deliveries/${D3}/take`, undefined, { as: 'vol' })).status).toBe(409);
      const d = await expectCall(200, 'GET', `/api/deliveries/${D3}`, undefined, { as: 'vol' });
      expect(d.viewer.transporter).toBe(true);
      expect(d.status).toBe('coordinada');
      const staffList = await expectCall(200, 'GET', '/api/volunteers', undefined, { as: 'verif' });
      expect(staffList.items.some((v: Json) => v.user_id === users.get('vol').id)).toBe(true);
      expect((await call('GET', '/api/volunteers', undefined, { as: 'vol' })).status).toBe(403);
      // Las partes ven el cambio de estado.
      await expectCall(200, 'PATCH', `/api/deliveries/${D3}`, { status: 'en_transito', note: 'Saliendo' }, { as: 'vol' });
    });

    it('centros de acopio y mapa nacional sin datos privados', async () => {
      expect((await call('POST', '/api/points', { name: 'Centro X', type: 'acopio', province_code: '09', canton_code: '0901', lat: -2.2, lng: -79.9 }, { as: 'otro' })).status).toBe(403);
      const point = (await expectCall(201, 'POST', '/api/points', { name: 'Coliseo Voltaire Paladines', type: 'acopio', province_code: '09', canton_code: '0901', lat: -2.2, lng: -79.9, accepts: ['alimentacion', 'higiene'], schedule: '08:00–18:00' }, { as: 'verif' })).id;
      const map = await expectCall(200, 'GET', '/api/map');
      const n1 = map.needs.find((n: Json) => n.id === N1);
      expect(n1).toMatchObject({ lat: -2.17, lng: -79.92, approx: false });
      const n2 = map.needs.find((n: Json) => n.id === N2);
      expect(n2.approx).toBe(true);
      expect(Math.abs(n2.lat - -2.17)).toBeLessThan(0.2);
      expect(map.points.some((p: Json) => p.id === point)).toBe(true);
      expect(map.donations.some((d: Json) => d.id === DB)).toBe(true);
      expect(map.deliveries.length).toBe(1);
      const body = JSON.stringify(map);
      for (const secret of [NEED_PHONE, NEED_NAME, NEED_ADDRESS, DONOR_PHONE, DONOR_NAME, '-2.170998']) expect(body).not.toContain(secret);
      const filtered = await expectCall(200, 'GET', '/api/map?layers=needs&province=17');
      expect(filtered.needs).toHaveLength(0);
      const box = await expectCall(200, 'GET', '/api/map?layers=needs&bbox=-2.3,-80.0,-2.1,-79.8');
      expect(box.needs.some((n: Json) => n.id === N1)).toBe(true);
    });

    it('estadísticas públicas por provincia y categoría', async () => {
      const s = await expectCall(200, 'GET', '/api/stats');
      expect(s.needs.open).toBeGreaterThanOrEqual(2);
      expect(s.organizations.verified).toBe(1);
      expect(s.points).toBe(1);
      expect(s.volunteers).toBe(1);
      expect(s.by_province.find((p: Json) => p.province_code === '09').open).toBeGreaterThanOrEqual(2);
      expect(s.by_category.find((c: Json) => c.category === 'alimentacion').deliveries_received).toBe(2);
      const byProv = await expectCall(200, 'GET', '/api/stats?province=17');
      expect(byProv.needs.open).toBe(0);
    });

    it('panel personal por enlace y vincular publicaciones a una cuenta', async () => {
      const mine = await expectCall(200, 'GET', '/api/my', undefined, { tokens: [T1] });
      const n1 = mine.needs.find((n: Json) => n.id === N1);
      expect(n1.via).toBe('enlace');
      expect(n1.contact_phone).toBe(NEED_PHONE);
      await register('donanteB', 'Ana Andrade', 'ana@ejemplo.test');
      const claimed = await expectCall(200, 'POST', '/api/auth/claim', undefined, { as: 'donanteB', tokens: [TB] });
      expect(claimed.donations).toBe(1);
      const after = await expectCall(200, 'GET', '/api/my', undefined, { as: 'donanteB' });
      expect(after.donations.find((d: Json) => d.id === DB).via).toBe('cuenta');
      expect((await expectCall(200, 'GET', '/api/my')).needs ?? []).toHaveLength(0);
    });

    it('administración: usuarios, contraseñas, catálogo y moderación', async () => {
      expect((await call('GET', '/api/admin/users', undefined, { as: 'verif' })).status).toBe(403);
      const list = await expectCall(200, 'GET', '/api/admin/users', undefined, { as: 'admin' });
      expect(list.items.length).toBeGreaterThanOrEqual(8);
      // Debe quedar al menos un administrador.
      const adminId = list.items.find((u: Json) => u.email === ADMIN.email).id;
      expect((await call('PATCH', `/api/admin/users/${adminId}`, { role: 'ciudadano' }, { as: 'admin' })).status).toBe(409);
      // Restablecer contraseña (sin correo saliente).
      await expectCall(200, 'POST', `/api/admin/users/${users.get('otro').id}/password`, { password: 'nueva-clave-456' }, { as: 'admin' });
      expect((await call('POST', '/api/auth/login', { email: 'otro@ejemplo.test', password: PASSWORD })).status).toBe(401);
      await expectCall(200, 'POST', '/api/auth/login', { email: 'otro@ejemplo.test', password: 'nueva-clave-456' });
      // Catálogo ampliable.
      await expectCall(201, 'POST', '/api/admin/catalog', { category: 'salud', name: 'Suero oral', default_unit: 'sobres' }, { as: 'admin' });
      const catalog = await expectCall(200, 'GET', '/api/catalog');
      expect(catalog.products.some((p: Json) => p.name === 'Suero oral')).toBe(true);
      expect(catalog.categories).toHaveLength(7);
      // Moderación: nadie modera lo suyo; ocultar retira de lo público.
      expect((await call('POST', '/api/admin/hide', { entity_type: 'need', id: N3, hidden: true }, { as: 'verif' })).status).toBe(403);
      await expectCall(200, 'POST', '/api/admin/hide', { entity_type: 'donation', id: DB, hidden: true, reason: 'Duplicada' }, { as: 'verif' });
      expect((await call('GET', `/api/donations/${DB}`)).status).toBe(404);
      const summary = await expectCall(200, 'GET', '/api/admin/summary', undefined, { as: 'verif' });
      expect(summary.hidden).toBeGreaterThanOrEqual(2);
      const audit = await expectCall(200, 'GET', '/api/admin/audit', undefined, { as: 'admin' });
      expect(audit.items.some((a: Json) => a.action === 'Contraseña restablecida')).toBe(true);
    });

    it('reintentar con la misma clave de envío no duplica (mala señal)', async () => {
      const key = { 'idempotency-key': 'prueba-envio-0123456789abcdef' };
      const body = needBody({ title: 'Necesidad enviada dos veces' });
      const first = await expectCall(201, 'POST', '/api/needs', body, { headers: key });
      // La respuesta se perdió: el teléfono reintenta con la misma clave y recibe lo mismo, enlace incluido.
      const again = await call('POST', '/api/needs', body, { headers: key });
      expect(again.status).toBe(201);
      expect(again.res.headers.get('idempotent-replayed')).toBe('true');
      expect(again.data.id).toBe(first.id);
      expect(again.data.manage_token).toBe(first.manage_token);
      const list = await expectCall(200, 'GET', '/api/needs?q=enviada%20dos%20veces');
      expect(list.items).toHaveLength(1);
      // La misma clave no sirve para otra acción.
      expect((await call('POST', '/api/donations', donationBody(), { headers: key })).status).toBe(409);
      // Un envío que falla no deja la clave tomada: se corrige y se reintenta con la misma.
      const key2 = { 'idempotency-key': 'prueba-envio-fedcba9876543210' };
      expect((await call('POST', '/api/needs', needBody({ title: 'x' }), { headers: key2 })).status).toBe(400);
      const fixed = await expectCall(201, 'POST', '/api/needs', needBody({ title: 'Necesidad corregida y enviada' }), { headers: key2 });
      expect(fixed.id).toBeTruthy();
      // Una clave mal formada se rechaza.
      expect((await call('POST', '/api/needs', body, { headers: { 'idempotency-key': 'corta' } })).status).toBe(400);
    });

    it('por zona: resumen del cantón y ayudar a varias necesidades en un solo envío', async () => {
      const zoneNeed = (title: string, items: unknown[], urgency = 'alta') =>
        expectCall(201, 'POST', '/api/needs', needBody({ title, province_code: '09', canton_code: '0907', locality: 'Barrio El Recreo', urgency, items }));
      const a = await zoneNeed('Agua para el comedor', [{ product_id: 'agua-potable', unit: 'litros', qty: 100 }, { product_id: 'mantas', unit: 'unidades', qty: 10 }], 'critica');
      const b = await zoneNeed('Agua y arroz para la guardería', [{ product_id: 'agua-potable', unit: 'litros', qty: 200 }, { product_id: 'arroz', unit: 'kg', qty: 40 }]);

      // Resumen público del cantón: conteos y lo que falta sumado por producto y unidad, sin datos personales.
      const zones = await expectCall(200, 'GET', '/api/zones?province=09');
      const duran = zones.items.find((z: Json) => z.canton_code === '0907');
      expect(duran.needs).toBe(2);
      expect(duran.critical).toBe(1);
      const water = duran.items.find((i: Json) => i.product_id === 'agua-potable');
      expect(water).toMatchObject({ unit: 'litros', pending: 300, needs: 2 });
      expect(JSON.stringify(zones)).not.toContain(NEED_PHONE);
      expect(JSON.stringify(zones)).not.toContain(NEED_NAME);

      const na = await expectCall(200, 'GET', `/api/needs/${a.id}`);
      const nb = await expectCall(200, 'GET', `/api/needs/${b.id}`);
      const item = (n: Json, id: string) => n.items.find((i: Json) => i.product_id === id).id;
      const donor = { province_code: '09', canton_code: '0901', delivery_mode: 'entrega', contact_name: DONOR_NAME, contact_phone: DONOR_PHONE, share_contact: false, consent: true };
      const r = await expectCall(201, 'POST', '/api/commitments/offer-many', {
        ...donor,
        title: 'Aporte para Durán',
        offers: [
          { need_id: a.id, lines: [{ need_item_id: item(na, 'agua-potable'), qty: 100 }, { need_item_id: item(na, 'mantas'), qty: 10 }] },
          { need_id: b.id, lines: [{ need_item_id: item(nb, 'agua-potable'), qty: 150 }] },
        ],
      });
      expect(r.ids).toHaveLength(3);
      expect(r.manage_token).toBeTruthy();
      // Una sola donación: el agua se suma (100 + 150) y se reparte entre las dos necesidades.
      const m = await expectCall(200, 'GET', `/api/donations/${r.donation_id}/manage`, undefined, { tokens: [r.manage_token] });
      const water2 = m.pub.items.find((i: Json) => i.product_id === 'agua-potable');
      expect(water2.qty_available).toBe(250);
      expect(m.pub.items).toHaveLength(2);
      expect(m.commitments.filter((cm: Json) => cm.status === 'propuesto')).toHaveLength(3);
      // Cada necesidad recibe solo lo suyo para aceptar.
      const ma = await expectCall(200, 'GET', `/api/needs/${a.id}/manage`, undefined, { tokens: [a.manage_token] });
      expect(ma.commitments).toHaveLength(2);
      const accepted = ma.commitments.find((cm: Json) => cm.need_item_label === 'Agua potable');
      await expectCall(200, 'POST', `/api/commitments/${accepted.id}/accept`, { qty: 100 }, { tokens: [a.manage_token] });

      // No se puede repetir una necesidad, pedir más de lo que falta ni ofrecerse a uno mismo.
      const again = { ...donor, offers: [{ need_id: a.id, lines: [{ need_item_id: item(na, 'mantas'), qty: 1 }] }] };
      expect((await call('POST', '/api/commitments/offer-many', { ...donor, offers: [again.offers[0], again.offers[0]] })).status).toBe(400);
      expect((await call('POST', '/api/commitments/offer-many', { ...donor, offers: [{ need_id: b.id, lines: [{ need_item_id: item(nb, 'arroz'), qty: 41 }] }] })).status).toBe(409);
      expect((await call('POST', '/api/commitments/offer-many', again, { tokens: [a.manage_token] })).status).toBe(400);
    });

    it('inventario de un centro: entradas, salidas, recibir donaciones, cantidades ocultas y dar desde el inventario', async () => {
      const P = (await expectCall(201, 'POST', '/api/points', { name: 'Centro La Florida', type: 'acopio', province_code: '09', canton_code: '0907', lat: -2.17, lng: -79.83, org_id: ORG }, { as: 'org' })).id;
      // Solo la organización del centro; activar, su administración.
      expect((await call('GET', `/api/points/${P}/inventory`, undefined, { as: 'otro' })).status).toBe(403);
      expect((await call('POST', `/api/points/${P}/inventory`, {}, { as: 'miembro' })).status).toBe(403);
      const INV = (await expectCall(201, 'POST', `/api/points/${P}/inventory`, {}, { as: 'org' })).id;
      expect((await call('POST', `/api/points/${P}/inventory`, {}, { as: 'org' })).status).toBe(409);

      // Entradas: lo que dejan los vecinos; el mismo producto se suma.
      await expectCall(201, 'POST', `/api/points/${P}/inventory/in`, { origin: 'vecino', items: [{ product_id: 'agua-potable', unit: 'litros', qty: 200 }, { product_id: 'arroz', unit: 'kg', qty: 50 }] }, { as: 'miembro' });
      const after = await expectCall(201, 'POST', `/api/points/${P}/inventory/in`, { origin: 'compra', items: [{ product_id: 'agua-potable', unit: 'litros', qty: 100 }] }, { as: 'miembro' });
      const water = after.items.find((i: Json) => i.product_id === 'agua-potable');
      expect(water.free).toBe(300);
      expect((await call('POST', `/api/points/${P}/inventory/in`, { origin: 'vecino', items: [] }, { as: 'miembro' })).status).toBe(400);

      // Salidas: reparto (cualquier miembro) y pérdidas (solo administración), nunca más de lo libre.
      const rice = after.items.find((i: Json) => i.product_id === 'arroz');
      await expectCall(200, 'POST', `/api/points/${P}/inventory/out`, { kind: 'reparto', lines: [{ item_id: rice.id, qty: 10 }] }, { as: 'miembro' });
      expect((await call('POST', `/api/points/${P}/inventory/out`, { kind: 'merma', reason: 'vencido', lines: [{ item_id: rice.id, qty: 5 }] }, { as: 'miembro' })).status).toBe(403);
      await expectCall(200, 'POST', `/api/points/${P}/inventory/out`, { kind: 'merma', reason: 'danado', lines: [{ item_id: rice.id, qty: 5 }] }, { as: 'org' });
      expect((await call('POST', `/api/points/${P}/inventory/out`, { kind: 'reparto', lines: [{ item_id: rice.id, qty: 36 }] }, { as: 'miembro' })).status).toBe(409);

      // El público ve qué hay, sin cantidades; la ficha del centro lleva a su inventario.
      const pub = await expectCall(200, 'GET', `/api/donations/${INV}`);
      expect(pub.inventory).toBe(true);
      expect(pub.stale).toBe(false);
      expect(pub.items.every((i: Json) => i.qty_hidden && i.qty_free === null)).toBe(true);
      expect((await expectCall(200, 'GET', `/api/points/${P}`)).inventory_donation_id).toBe(INV);
      const listed = (await expectCall(200, 'GET', '/api/donations?province=09&limit=100')).items.find((d: Json) => d.id === INV);
      expect(listed.items[0].qty_free).toBeNull();
      // Quien gestiona una necesidad abierta sí ve cuánto hay (para pedir).
      const need = await expectCall(201, 'POST', '/api/needs', needBody({ title: 'Agua para la escuela de Durán', province_code: '09', canton_code: '0907', items: [{ product_id: 'agua-potable', unit: 'litros', qty: 120 }] }));
      const seen = await expectCall(200, 'GET', `/api/donations/${INV}`, undefined, { tokens: [need.manage_token] });
      expect(seen.items.find((i: Json) => i.product_id === 'agua-potable').qty_free).toBe(300);

      // Dar desde el inventario a una necesidad, sin crear otra donación.
      const nd = await expectCall(200, 'GET', `/api/needs/${need.id}`);
      const given = await expectCall(201, 'POST', '/api/commitments/offer-from', { from_donation_id: INV, offers: [{ need_id: need.id, lines: [{ need_item_id: nd.items[0].id, qty: 120 }] }] }, { as: 'miembro' });
      expect(given.donation_id).toBe(INV);
      expect((await call('POST', '/api/commitments/offer-from', { from_donation_id: INV, offers: [{ need_id: need.id, lines: [{ need_item_id: nd.items[0].id, qty: 1 }] }] }, { as: 'otro' })).status).toBe(403);
      const cm = (await expectCall(200, 'GET', `/api/needs/${need.id}/manage`, undefined, { tokens: [need.manage_token] })).commitments[0];
      await expectCall(200, 'POST', `/api/commitments/${cm.id}/accept`, { qty: 120 }, { tokens: [need.manage_token] });
      const inv = await expectCall(200, 'GET', `/api/points/${P}/inventory`, undefined, { as: 'miembro' });
      const w2 = inv.inventory.items.find((i: Json) => i.product_id === 'agua-potable');
      expect([w2.free, w2.reserved]).toEqual([180, 120]);
      expect(inv.history.some((h: Json) => h.kind === 'reparto')).toBe(true);

      // Una donación publicada "en el centro" se recibe en el inventario y queda entregada.
      const left = await expectCall(201, 'POST', '/api/donations', donationBody({ title: 'Mantas para el centro', delivery_mode: 'centro', point_id: P, items: [{ product_id: 'mantas', unit: 'unidades', qty: 15 }] }));
      const pending = await expectCall(200, 'GET', `/api/points/${P}/inventory`, undefined, { as: 'miembro' });
      expect(pending.left_here.map((d: Json) => d.id)).toContain(left.id);
      await expectCall(200, 'POST', `/api/points/${P}/inventory/receive/${left.id}`, {}, { as: 'miembro' });
      expect((await call('POST', `/api/points/${P}/inventory/receive/${left.id}`, {}, { as: 'miembro' })).status).toBe(409);
      expect((await expectCall(200, 'GET', `/api/donations/${left.id}`)).status).toBe('entregada');
      const inv2 = await expectCall(200, 'GET', `/api/points/${P}/inventory`, undefined, { as: 'miembro' });
      expect(inv2.inventory.items.find((i: Json) => i.product_id === 'mantas').free).toBe(15);
      expect(inv2.left_here).toHaveLength(0);

      // El reparto en el centro se cuenta aparte en las estadísticas.
      const stats = await expectCall(200, 'GET', '/api/stats');
      expect(stats.deliveries.distributed_at_points).toBeGreaterThanOrEqual(1);
      expect(stats.by_unit.find((u: Json) => u.unit === 'kg').distributed).toBeGreaterThanOrEqual(10);
    });

    it('marcar dónde se entregó: con o sin cuenta, zona aproximada, mapa, zona, fotos, denuncia y quitar', async () => {
      const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
      const day = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
      const mark = { province_code: '09', canton_code: '0910', locality: 'Recinto La Esperanza', lat: -2.134567, lng: -79.587654, categories: ['alimentacion', 'higiene'], people_count: 40, people_unit: 'familias', delivered_on: today, by_label: 'Vecinos del recinto', note: 'Kits y agua en la casa comunal' };
      // Validación: qué, dónde y cuándo.
      expect((await call('POST', '/api/marks', { ...mark, categories: [] })).status).toBe(400);
      expect((await call('POST', '/api/marks', { ...mark, lat: undefined, lng: undefined })).status).toBe(400);
      expect((await call('POST', '/api/marks', { ...mark, canton_code: '0101' })).status).toBe(400);
      expect((await call('POST', '/api/marks', { ...mark, delivered_on: day(3) })).status).toBe(400);
      expect((await call('POST', '/api/marks', { ...mark, delivered_on: day(-61) })).status).toBe(400);

      // Sin cuenta: devuelve un enlace para quitarla después.
      const M = await expectCall(201, 'POST', '/api/marks', mark);
      expect(M.manage_token).toBeTruthy();
      const pub = await expectCall(200, 'GET', `/api/marks/${M.id}`);
      expect(pub).toMatchObject({ lat: -2.13, lng: -79.59, approx: false, categories: ['alimentacion', 'higiene'], people_count: 40, by_label: 'Vecinos del recinto', can_manage: false });
      expect(JSON.stringify(pub)).not.toContain('134567');
      expect((await expectCall(200, 'GET', `/api/marks/${M.id}`, undefined, { tokens: [M.manage_token] })).can_manage).toBe(true);
      // Con cuenta: sin enlace, la gestiona la cuenta.
      const M2 = await expectCall(201, 'POST', '/api/marks', { ...mark, categories: ['vestimenta'], delivered_on: day(-1), by_label: '' }, { as: 'donante' });
      expect(M2.manage_token).toBeNull();
      expect((await expectCall(200, 'GET', `/api/marks/${M2.id}`, undefined, { as: 'donante' })).can_manage).toBe(true);

      // Una entrega confirmada en la plataforma aparece sola, en la zona de la necesidad.
      const D = (await expectCall(201, 'POST', '/api/donations', donationBody({ title: 'Agua para el recinto', items: [{ product_id: 'agua-potable', unit: 'litros', qty: 40 }] }), { as: 'donante' })).id;
      const N = await expectCall(201, 'POST', '/api/needs', needBody({ title: 'Agua para el recinto', canton_code: '0910', items: [{ product_id: 'agua-potable', unit: 'litros', qty: 40 }] }));
      const ni = (await expectCall(200, 'GET', `/api/needs/${N.id}`)).items[0].id;
      await expectCall(201, 'POST', '/api/commitments/offer-from', { from_donation_id: D, offers: [{ need_id: N.id, lines: [{ need_item_id: ni, qty: 40 }] }] }, { as: 'donante' });
      const cm = (await expectCall(200, 'GET', `/api/needs/${N.id}/manage`, undefined, { tokens: [N.manage_token] })).commitments[0];
      await expectCall(200, 'POST', `/api/commitments/${cm.id}/accept`, { qty: 40 }, { tokens: [N.manage_token] });
      const del = await expectCall(201, 'POST', '/api/deliveries', { need_id: N.id, donation_id: D, transport_mode: 'donante', lines: [{ commitment_id: cm.id, qty: 40 }] }, { as: 'donante' });
      const zoneBefore = await expectCall(200, 'GET', '/api/marks?province=09&canton=0910');
      expect(zoneBefore.items.some((g: Json) => g.source === 'entrega')).toBe(false);
      const line = (await expectCall(200, 'GET', `/api/deliveries/${del.id}`, undefined, { tokens: [N.manage_token] })).lines[0];
      await expectCall(200, 'POST', `/api/deliveries/${del.id}/receive`, { lines: [{ line_id: line.id, qty: 40 }] }, { tokens: [N.manage_token] });
      const zone = await expectCall(200, 'GET', '/api/marks?province=09&canton=0910');
      expect(zone.items.map((g: Json) => g.source).sort()).toEqual(['entrega', 'marca', 'marca']);
      const fromDelivery = zone.items.find((g: Json) => g.source === 'entrega');
      expect(fromDelivery).toMatchObject({ need_id: N.id, categories: ['alimentacion'], delivered_on: today });
      expect(JSON.stringify(zone)).not.toContain(NEED_PHONE);
      // En el mapa, como capa propia y con el filtro de categoría.
      const map = await expectCall(200, 'GET', '/api/map?layers=given&canton=0910');
      expect(map.given.length).toBe(3);
      expect((await expectCall(200, 'GET', '/api/map?layers=given&canton=0910&category=vestimenta')).given.map((g: Json) => g.id)).toEqual([M2.id]);
      expect((await expectCall(200, 'GET', '/api/map?layers=needs')).given).toEqual([]);

      // Fotos: las sube quien dejó la marca y son públicas.
      const raw = { type: 'image/jpeg', data: JPEG };
      expect((await call('POST', `/api/files?entity_type=mark&entity_id=${M.id}`, undefined, { raw })).status).toBe(403);
      const photo = (await expectCall(201, 'POST', `/api/files?entity_type=mark&entity_id=${M.id}`, undefined, { raw, tokens: [M.manage_token] })).id;
      expect((await expectCall(200, 'GET', `/api/marks/${M.id}`)).photos).toEqual([photo]);
      expect((await call('GET', `/api/files/${photo}`)).status).toBe(200);

      // Denuncia: coordinación la oculta y deja de verse.
      await expectCall(201, 'POST', '/api/reports', { entity_type: 'mark', entity_id: M2.id, reason: 'datos_falsos' });
      const rep = (await expectCall(200, 'GET', '/api/reports', undefined, { as: 'verif' })).items.find((r: Json) => r.entity_id === M2.id);
      expect(rep.entity_title).toBe('Recinto La Esperanza');
      await expectCall(200, 'PATCH', `/api/reports/${rep.id}`, { status: 'resuelta', hide: true }, { as: 'verif' });
      expect((await call('GET', `/api/marks/${M2.id}`)).status).toBe(404);

      // Quitar del mapa: solo quien la dejó.
      expect((await call('DELETE', `/api/marks/${M.id}`, undefined, { as: 'otro' })).status).toBe(403);
      await expectCall(200, 'DELETE', `/api/marks/${M.id}`, undefined, { tokens: [M.manage_token] });
      expect((await call('GET', `/api/marks/${M.id}`)).status).toBe(404);
      expect((await call('GET', `/api/files/${photo}`)).status).toBe(403);
      expect((await expectCall(200, 'GET', '/api/marks?province=09&canton=0910')).items.map((g: Json) => g.source)).toEqual(['entrega']);
    });

    it('llamados: minga con «Voy» por teléfono, reparto, mapa, completo, cancelado, vencido y denuncia', async () => {
      const at = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
      const minga = {
        kind: 'limpieza', title: 'Minga para sacar el lodo de la escuela', province_code: '09', canton_code: '0912', locality: 'Barrio Lindo',
        meeting_point: 'Frente a la Escuela Fiscal 23', lat: -2.123456, lng: -79.654321, starts_at: at(20), ends_at: at(24),
        people_needed: 20, bring: ['botas', 'palas', 'guantes'], by_label: 'Junta del barrio', contact_phone: '',
      };
      // Validación.
      expect((await call('POST', '/api/calls', { ...minga, title: 'Hoy' })).status).toBe(400);
      expect((await call('POST', '/api/calls', { ...minga, meeting_point: '' })).status).toBe(400);
      expect((await call('POST', '/api/calls', { ...minga, starts_at: at(-30), ends_at: null })).status).toBe(400);
      expect((await call('POST', '/api/calls', { ...minga, starts_at: at(24 * 70), ends_at: null })).status).toBe(400);
      expect((await call('POST', '/api/calls', { ...minga, ends_at: at(19) })).status).toBe(400);
      expect((await call('POST', '/api/calls', { ...minga, kind: 'reparto' })).status).toBe(400);

      const C = await expectCall(201, 'POST', '/api/calls', minga);
      expect(C.manage_token).toBeTruthy();
      const pub = await expectCall(200, 'GET', `/api/calls/${C.id}`);
      // El punto de encuentro es público y exacto; no hay teléfono si no se escribió.
      expect(pub).toMatchObject({ lat: -2.123456, lng: -79.654321, meeting_point: 'Frente a la Escuela Fiscal 23', going: 0, people_needed: 20, bring: ['botas', 'palas', 'guantes'], status: 'abierto', can_manage: false, contact_phone: '' });

      // «Voy», por teléfono: cambiar cuántos van no suma dos veces.
      const devA = 'telefono-a-0123456789';
      const devB = 'telefono-b-0123456789';
      expect((await call('POST', `/api/calls/${C.id}/going`, { device: 'corto', people: 1 })).status).toBe(400);
      expect((await expectCall(200, 'POST', `/api/calls/${C.id}/going`, { device: devA, people: 3 })).going).toBe(3);
      expect((await expectCall(200, 'POST', `/api/calls/${C.id}/going`, { device: devA, people: 2 })).going).toBe(2);
      expect((await expectCall(200, 'POST', `/api/calls/${C.id}/going`, { device: devB, people: 1 })).going).toBe(3);
      expect((await expectCall(200, 'POST', `/api/calls/${C.id}/not-going`, { device: devA })).going).toBe(1);

      // Un reparto: qué se reparte, sin «Voy». Con cuenta, sin enlace. Con teléfono publicado.
      const R = await expectCall(201, 'POST', '/api/calls', { ...minga, kind: 'reparto', title: 'Reparto de kits en la casa comunal', categories: ['alimentacion'], for_whom: 'Familias del sector', people_needed: 50, bring: ['botas'], contact_phone: '0990001111', starts_at: at(2), ends_at: null }, { as: 'donante' });
      expect(R.manage_token).toBeNull();
      const rep = await expectCall(200, 'GET', `/api/calls/${R.id}`, undefined, { as: 'donante' });
      expect(rep).toMatchObject({ categories: ['alimentacion'], for_whom: 'Familias del sector', people_needed: null, bring: [], contact_phone: '0990001111', can_manage: true });
      expect((await call('POST', `/api/calls/${R.id}/going`, { device: devA, people: 1 })).status).toBe(409);

      // Lista y mapa: los más próximos primero.
      const listed = await expectCall(200, 'GET', '/api/calls?province=09&canton=0912');
      expect(listed.items.map((x: Json) => x.id)).toEqual([R.id, C.id]);
      expect((await expectCall(200, 'GET', '/api/calls?canton=0912&kind=limpieza')).items.map((x: Json) => x.id)).toEqual([C.id]);
      expect((await expectCall(200, 'GET', '/api/map?layers=calls&canton=0912')).calls.length).toBe(2);

      // Quien convoca: ya hay suficiente gente; luego lo cancela con el motivo.
      expect((await call('POST', `/api/calls/${C.id}/status`, { status: 'completo' }, { as: 'otro' })).status).toBe(403);
      await expectCall(200, 'POST', `/api/calls/${C.id}/status`, { status: 'completo' }, { tokens: [C.manage_token] });
      expect((await expectCall(200, 'GET', `/api/calls/${C.id}`)).status).toBe('completo');
      expect((await call('POST', `/api/calls/${C.id}/status`, { status: 'cancelado' }, { tokens: [C.manage_token] })).status).toBe(400);
      await expectCall(200, 'POST', `/api/calls/${C.id}/status`, { status: 'cancelado', note: 'Se suspende por la lluvia' }, { tokens: [C.manage_token] });
      expect((await call('POST', `/api/calls/${C.id}/going`, { device: devB, people: 1 })).status).toBe(409);
      // Cancelado: fuera del mapa y de la lista normal, pero se ve en la lista con cancelados.
      expect((await expectCall(200, 'GET', '/api/map?layers=calls&canton=0912')).calls.map((x: Json) => x.id)).toEqual([R.id]);
      expect((await expectCall(200, 'GET', '/api/calls?canton=0912&cancelled=1')).items.find((x: Json) => x.id === C.id)).toMatchObject({ status: 'cancelado', status_note: 'Se suspende por la lluvia' });

      // Vencido: deja de verse solo.
      await testDb.run('UPDATE calls SET visible_until = ? WHERE id = ?', [at(-1), R.id]);
      expect((await expectCall(200, 'GET', '/api/calls?canton=0912')).items).toEqual([]);
      expect((await expectCall(200, 'GET', `/api/calls/${R.id}`)).ended).toBe(true);

      // Denuncia: coordinación lo oculta.
      const D = await expectCall(201, 'POST', '/api/calls', { ...minga, title: 'Llamado falso de prueba', starts_at: at(5), ends_at: null });
      await expectCall(201, 'POST', '/api/reports', { entity_type: 'call', entity_id: D.id, reason: 'datos_falsos' });
      const rr = (await expectCall(200, 'GET', '/api/reports', undefined, { as: 'verif' })).items.find((r: Json) => r.entity_id === D.id);
      expect(rr.entity_title).toBe('Llamado falso de prueba');
      await expectCall(200, 'PATCH', `/api/reports/${rr.id}`, { status: 'resuelta', hide: true }, { as: 'verif' });
      expect((await call('GET', `/api/calls/${D.id}`)).status).toBe(404);
    });

    it('eliminar la cuenta anonimiza los datos personales (LOPDP)', async () => {
      await register('temporal', 'Tomás Temporal', 'temporal@ejemplo.test');
      const nt = (await expectCall(201, 'POST', '/api/needs', needBody({ title: 'Necesidad temporal', contact_name: 'Tomás Temporal', contact_phone: '0955555555' }), { as: 'temporal' })).id;
      expect((await call('POST', '/api/auth/delete', { password: 'mala' }, { as: 'temporal' })).status).toBe(400);
      await expectCall(200, 'POST', '/api/auth/delete', { password: PASSWORD }, { as: 'temporal' });
      expect((await call('POST', '/api/auth/login', { email: 'temporal@ejemplo.test', password: PASSWORD })).status).toBe(401);
      const m = await expectCall(200, 'GET', `/api/needs/${nt}/manage`, undefined, { as: 'admin' });
      expect(m.pub.contact_name).toBe('Cuenta eliminada');
      expect(m.pub.contact_phone).toBe('');
      expect(m.pub.status).toBe('cerrada');
      const users2 = await expectCall(200, 'GET', '/api/admin/users?q=temporal', undefined, { as: 'admin' });
      expect(users2.items).toHaveLength(0);
    });
  });
}
