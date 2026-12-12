// Pruebas de la API que se ejecutan igual contra SQLite y contra Postgres (PGlite).
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { configFromEnv } from '../src/server/config.js';
import type { Db } from '../src/server/db/types.js';
import { runMigrations } from '../src/server/db/migrate.js';
import { loadMigrationFiles } from '../src/server/db/migrate-node.js';

const ADMIN = { email: 'admin@ejemplo.test', password: 'clave-de-prueba-123' };

export function apiSuite(name: string, makeDb: () => Promise<Db>) {
  describe(`API (${name})`, () => {
    let app: ReturnType<typeof createApp>;
    let cookie = '';

    const call = async (method: string, path: string, body?: unknown, withCookie = false) => {
      const headers: Record<string, string> = { 'x-real-ip': `10.0.0.${Math.floor(Math.random() * 250)}` };
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (withCookie && cookie) headers.cookie = cookie;
      const res = await app.request(`http://localhost${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, data: text ? JSON.parse(text) : null, res };
    };

    beforeAll(async () => {
      const db = await makeDb();
      await runMigrations(db, loadMigrationFiles(db.dialect));
      const config = configFromEnv({
        JWT_SECRET: 'secreto-de-pruebas-0123456789abcdef',
        ADMIN_EMAIL: ADMIN.email,
        ADMIN_PASSWORD: ADMIN.password,
        PBKDF2_ITERATIONS: '10000',
      });
      app = createApp(() => ({ db, config }));
    });

    it('responde /api/health', async () => {
      const r = await call('GET', '/api/health');
      expect(r.status).toBe(200);
      expect(r.data.ok).toBe(true);
    });

    it('rechaza credenciales incorrectas y crea el primer admin con las de entorno', async () => {
      expect((await call('POST', '/api/auth/login', { email: ADMIN.email, password: 'mala' })).status).toBe(401);
      const r = await call('POST', '/api/auth/login', ADMIN);
      expect(r.status).toBe(200);
      expect(r.data.user.role).toBe('admin');
      const setCookie = r.res.headers.get('set-cookie') ?? '';
      expect(setCookie).toContain('HttpOnly');
      cookie = setCookie.split(';')[0];
      const me = await call('GET', '/api/auth/me', undefined, true);
      expect(me.data.user.email).toBe(ADMIN.email);
    });

    let requestId = '';
    let offerId = '';
    let pointId = '';

    it('un visitante crea un pedido y la respuesta pública no incluye su contacto', async () => {
      const r = await call('POST', '/api/requests', {
        category: 'agua',
        title: 'Agua para 5 familias',
        urgency: 'alta',
        zone: 'Barrio Centro',
        people_count: 20,
        lat: -5.123456,
        lng: -80.654321,
        contact_name: 'María',
        contact_phone: '+51 999 888 777',
      });
      expect(r.status).toBe(201);
      requestId = r.data.id;
      expect(r.data.contact_phone).toBeUndefined();
      expect(r.data.verified).toBe(false);

      const list = await call('GET', '/api/requests');
      const item = list.data.items.find((i: { id: string }) => i.id === requestId);
      expect(item).toBeTruthy();
      expect(item.contact_phone).toBeUndefined();
      expect(item.contact_name).toBeUndefined();
      expect(item.lat).toBe(-5.12);
      expect(item.lng).toBe(-80.65);
      // Sin sesión: el service worker puede guardar la lista para verla sin señal.
      expect(list.res.headers.get('x-private')).toBeNull();
    });

    it('el coordinador ve el contacto y la ubicación exacta', async () => {
      const r = await call('GET', `/api/requests/${requestId}`, undefined, true);
      expect(r.data.contact_phone).toBe('+51 999 888 777');
      expect(r.data.lat).toBeCloseTo(-5.123456, 5);
      // Con sesión: marcada como privada para que el service worker no la guarde.
      expect(r.res.headers.get('x-private')).toBe('1');
      const list = await call('GET', '/api/requests', undefined, true);
      expect(list.res.headers.get('x-private')).toBe('1');
    });

    it('valida los datos y responde en español', async () => {
      const r = await call('POST', '/api/requests', { category: 'agua', title: 'x' });
      expect(r.status).toBe(400);
      expect(r.data.error).toMatch(/Datos inválidos/);
    });

    it('ignora en silencio los envíos con el campo trampa', async () => {
      const r = await call('POST', '/api/requests', { website: 'spam', category: 'agua' });
      expect(r.status).toBe(201);
    });

    it('un donante ofrece una donación para el pedido', async () => {
      const r = await call('POST', '/api/offers', {
        category: 'agua',
        title: '50 bidones de agua',
        quantity: '50 bidones',
        donor_name: 'Tienda El Sol',
        donor_phone: '988 777 666',
        zone: 'Centro',
        request_id: requestId,
      });
      expect(r.status).toBe(201);
      expect(r.data.donor_phone).toBeUndefined();
      offerId = r.data.id;
    });

    it('solo el personal crea puntos de acopio', async () => {
      const body = { name: 'Parroquia San José', type: 'acopio', lat: -5.19, lng: -80.63, schedule: '8:00 a 18:00' };
      expect((await call('POST', '/api/points', body)).status).toBe(401);
      const r = await call('POST', '/api/points', body, true);
      expect(r.status).toBe(201);
      pointId = r.data.id;
      const list = await call('GET', '/api/points');
      expect(list.data.items.some((p: { id: string }) => p.id === pointId)).toBe(true);
    });

    let code = '';
    let deliveryId = '';

    it('crea una entrega, cambia su estado y actualiza el pedido y la oferta', async () => {
      const r = await call(
        'POST',
        '/api/deliveries',
        { request_id: requestId, offer_id: offerId, point_id: pointId, responsible: 'Brigada Norte' },
        true,
      );
      expect(r.status).toBe(201);
      code = r.data.code;
      deliveryId = r.data.id;
      expect(code).toMatch(/^ENT-[2-9A-Z]{6}$/);
      expect(r.data.events).toHaveLength(1);

      let req = await call('GET', `/api/requests/${requestId}`);
      expect(req.data.status).toBe('en_proceso');

      const upd = await call('PATCH', `/api/deliveries/${deliveryId}`, { status: 'en_camino', note: 'Salió el camión' }, true);
      expect(upd.status).toBe(200);
      const done = await call('PATCH', `/api/deliveries/${deliveryId}`, { status: 'entregado' }, true);
      expect(done.data.status).toBe('entregado');
      expect(done.data.events).toHaveLength(3);

      req = await call('GET', `/api/requests/${requestId}`);
      expect(req.data.status).toBe('atendido');
      const off = await call('GET', `/api/offers/${offerId}`);
      expect(off.data.status).toBe('entregada');
    });

    it('el seguimiento público por código no expone datos personales', async () => {
      const r = await call('GET', `/api/track/${code.toLowerCase()}`);
      expect(r.status).toBe(200);
      expect(r.data.status).toBe('entregado');
      expect(r.data.point_name).toBe('Parroquia San José');
      expect(JSON.stringify(r.data)).not.toContain('999 888 777');
      expect(JSON.stringify(r.data)).not.toContain('988 777 666');
      expect(r.data.id).toBeUndefined();
      expect((await call('GET', '/api/track/ENT-XXXXXX')).status).toBe(404);
    });

    it('las entregas requieren sesión', async () => {
      expect((await call('GET', '/api/deliveries')).status).toBe(401);
    });

    it('publica alertas vigentes y oculta las vencidas', async () => {
      const future = new Date(Date.now() + 3600_000).toISOString();
      const past = new Date(Date.now() - 3600_000).toISOString();
      await call('POST', '/api/alerts', { kind: 'lluvia', level: 'naranja', title: 'Lluvias fuertes esta noche', lat: -5.19, lng: -80.63, radius_km: 30, expires_at: future }, true);
      await call('POST', '/api/alerts', { kind: 'lluvia', level: 'rojo', title: 'Alerta antigua', expires_at: past }, true);
      await call('POST', '/api/alerts', { kind: 'ayuda', level: 'amarillo', title: 'Reparto de víveres el sábado' }, true);
      const r = await call('GET', '/api/alerts');
      const titles = r.data.items.map((a: { title: string }) => a.title);
      expect(titles).toContain('Lluvias fuertes esta noche');
      expect(titles).toContain('Reparto de víveres el sábado');
      expect(titles).not.toContain('Alerta antigua');
      const ayuda = r.data.items.find((a: { kind: string }) => a.kind === 'ayuda');
      expect(ayuda.level).toBe('info');
    });

    it('editar un campo no borra los demás', async () => {
      const r = await call('PATCH', `/api/points/${pointId}`, { needs: 'Agua y frazadas' }, true);
      expect(r.status).toBe(200);
      expect(r.data.schedule).toBe('8:00 a 18:00');
      expect(r.data.needs).toBe('Agua y frazadas');
    });

    it('el coordinador puede ocultar un pedido', async () => {
      await call('PATCH', `/api/requests/${requestId}`, { hidden: true }, true);
      expect((await call('GET', `/api/requests/${requestId}`)).status).toBe(404);
      const all = await call('GET', '/api/requests?all=1&status=atendido', undefined, true);
      expect(all.data.items.some((i: { id: string }) => i.id === requestId)).toBe(true);
    });

    it('el admin gestiona usuarios y un coordinador no puede', async () => {
      const r = await call('POST', '/api/users', { name: 'Coordinadora', email: 'coord@ejemplo.test', password: 'otra-clave-123', role: 'coordinador' }, true);
      expect(r.status).toBe(201);
      const adminCookie = cookie;
      const login = await call('POST', '/api/auth/login', { email: 'coord@ejemplo.test', password: 'otra-clave-123' });
      expect(login.status).toBe(200);
      cookie = (login.res.headers.get('set-cookie') ?? '').split(';')[0];
      expect((await call('GET', '/api/users', undefined, true)).status).toBe(403);
      expect((await call('GET', '/api/deliveries', undefined, true)).status).toBe(200);
      cookie = adminCookie;
    });

    it('rechaza cuerpos que no son JSON', async () => {
      const res = await app.request('http://localhost/api/requests', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', origin: 'https://otro-sitio.test' },
        body: 'hola',
      });
      expect([403, 415]).toContain(res.status);
    });

    it('cuenta las estadísticas', async () => {
      const r = await call('GET', '/api/stats');
      expect(r.status).toBe(200);
      expect(r.data.delivered).toBe(1);
      expect(r.data.points).toBe(1);
    });
  });
}
