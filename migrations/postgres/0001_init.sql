-- Esquema de Ecuador Ayuda (Postgres / Supabase). Generado desde migrations/sqlite/0001_init.sql.
-- RLS queda activado y sin políticas: la API pública de Supabase (clave "anon") no puede leer nada;
-- solo la app, que se conecta con la cadena de conexión del servidor.
-- Fechas en texto ISO 8601 (UTC). Booleanos como 0/1. Cantidades enteras.
-- Las restricciones CHECK con nombre protegen las cantidades: ninguna operación puede
-- comprometer más de lo disponible, aunque dos personas lo intenten a la vez.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'ciudadano',
  phone TEXT NOT NULL DEFAULT '',
  community_name TEXT NOT NULL DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'sin_verificar',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  ruc TEXT NOT NULL DEFAULT '',
  province_code TEXT NOT NULL DEFAULT '',
  canton_code TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'sin_verificar',
  hidden INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS org_members (
  org_id TEXT NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'miembro',
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_org_members_user ON org_members (user_id);

CREATE TABLE IF NOT EXISTS volunteer_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  province_code TEXT NOT NULL DEFAULT '',
  canton_code TEXT NOT NULL DEFAULT '',
  availability TEXT NOT NULL DEFAULT '',
  skills TEXT NOT NULL DEFAULT '',
  has_vehicle INTEGER NOT NULL DEFAULT 0,
  vehicle_type TEXT NOT NULL DEFAULT '',
  capacity_kg INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_products (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  default_unit TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS collection_points (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  province_code TEXT NOT NULL DEFAULT '',
  canton_code TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  schedule TEXT NOT NULL DEFAULT '',
  responsible TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  accepts TEXT NOT NULL DEFAULT '',
  needs TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'abierto',
  org_id TEXT REFERENCES organizations (id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS needs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  beneficiary_type TEXT NOT NULL,
  people_count INTEGER,
  province_code TEXT NOT NULL,
  canton_code TEXT NOT NULL,
  locality TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  urgency TEXT NOT NULL,
  needed_by TEXT,
  status TEXT NOT NULL DEFAULT 'abierta',
  verification_status TEXT NOT NULL DEFAULT 'sin_verificar',
  owner_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  org_id TEXT REFERENCES organizations (id) ON DELETE SET NULL,
  manage_token_hash TEXT,
  contact_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  share_contact INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  confirmed_at TEXT NOT NULL,
  closed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_needs_public ON needs (hidden, status, created_at);
CREATE INDEX IF NOT EXISTS idx_needs_province ON needs (province_code, canton_code);
CREATE INDEX IF NOT EXISTS idx_needs_owner ON needs (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_needs_org ON needs (org_id);
CREATE INDEX IF NOT EXISTS idx_needs_token ON needs (manage_token_hash);

CREATE TABLE IF NOT EXISTS need_items (
  id TEXT PRIMARY KEY,
  need_id TEXT NOT NULL REFERENCES needs (id) ON DELETE CASCADE,
  product_id TEXT,
  category TEXT NOT NULL,
  label TEXT NOT NULL,
  unit TEXT NOT NULL,
  qty_requested INTEGER NOT NULL,
  qty_committed INTEGER NOT NULL DEFAULT 0,
  qty_received INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT need_items_qty CHECK (
    qty_requested > 0 AND qty_committed >= 0 AND qty_received >= 0
    AND qty_committed + qty_received <= qty_requested
  )
);
CREATE INDEX IF NOT EXISTS idx_need_items_need ON need_items (need_id);
CREATE INDEX IF NOT EXISTS idx_need_items_category ON need_items (category, product_id);

CREATE TABLE IF NOT EXISTS donations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  province_code TEXT NOT NULL,
  canton_code TEXT NOT NULL,
  locality TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  delivery_mode TEXT NOT NULL,
  point_id TEXT REFERENCES collection_points (id) ON DELETE SET NULL,
  available_from TEXT,
  available_until TEXT,
  status TEXT NOT NULL DEFAULT 'disponible',
  verification_status TEXT NOT NULL DEFAULT 'sin_verificar',
  owner_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  org_id TEXT REFERENCES organizations (id) ON DELETE SET NULL,
  manage_token_hash TEXT,
  contact_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  share_contact INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  confirmed_at TEXT NOT NULL,
  closed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_donations_public ON donations (hidden, status, created_at);
CREATE INDEX IF NOT EXISTS idx_donations_province ON donations (province_code, canton_code);
CREATE INDEX IF NOT EXISTS idx_donations_owner ON donations (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_donations_org ON donations (org_id);
CREATE INDEX IF NOT EXISTS idx_donations_token ON donations (manage_token_hash);

CREATE TABLE IF NOT EXISTS donation_items (
  id TEXT PRIMARY KEY,
  donation_id TEXT NOT NULL REFERENCES donations (id) ON DELETE CASCADE,
  product_id TEXT,
  category TEXT NOT NULL,
  label TEXT NOT NULL,
  unit TEXT NOT NULL,
  qty_available INTEGER NOT NULL,
  qty_committed INTEGER NOT NULL DEFAULT 0,
  qty_delivered INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT donation_items_qty CHECK (
    qty_available > 0 AND qty_committed >= 0 AND qty_delivered >= 0
    AND qty_committed + qty_delivered <= qty_available
  )
);
CREATE INDEX IF NOT EXISTS idx_donation_items_donation ON donation_items (donation_id);
CREATE INDEX IF NOT EXISTS idx_donation_items_category ON donation_items (category, product_id);

CREATE TABLE IF NOT EXISTS commitments (
  id TEXT PRIMARY KEY,
  need_id TEXT NOT NULL REFERENCES needs (id),
  need_item_id TEXT NOT NULL REFERENCES need_items (id),
  donation_id TEXT NOT NULL REFERENCES donations (id),
  donation_item_id TEXT NOT NULL REFERENCES donation_items (id),
  qty INTEGER NOT NULL,
  qty_delivered INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'propuesto',
  proposed_by TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CONSTRAINT commitments_qty CHECK (qty > 0 AND qty_delivered >= 0 AND qty_delivered <= qty)
);
CREATE INDEX IF NOT EXISTS idx_commitments_need ON commitments (need_id, status);
CREATE INDEX IF NOT EXISTS idx_commitments_donation ON commitments (donation_id, status);

CREATE TABLE IF NOT EXISTS deliveries (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  need_id TEXT NOT NULL REFERENCES needs (id),
  donation_id TEXT NOT NULL REFERENCES donations (id),
  status TEXT NOT NULL DEFAULT 'pendiente_coordinacion',
  transport_mode TEXT NOT NULL DEFAULT 'donante',
  needs_volunteer INTEGER NOT NULL DEFAULT 0,
  transporter_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  transporter_name TEXT NOT NULL DEFAULT '',
  transporter_phone TEXT NOT NULL DEFAULT '',
  pickup_place TEXT NOT NULL DEFAULT '',
  pickup_point_id TEXT REFERENCES collection_points (id) ON DELETE SET NULL,
  dropoff_place TEXT NOT NULL DEFAULT '',
  dropoff_point_id TEXT REFERENCES collection_points (id) ON DELETE SET NULL,
  planned_at TEXT,
  dispatched_at TEXT,
  received_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deliveries_need ON deliveries (need_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_donation ON deliveries (donation_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_status ON deliveries (status, updated_at);

CREATE TABLE IF NOT EXISTS delivery_lines (
  id TEXT PRIMARY KEY,
  delivery_id TEXT NOT NULL REFERENCES deliveries (id) ON DELETE CASCADE,
  commitment_id TEXT NOT NULL REFERENCES commitments (id),
  qty_planned INTEGER NOT NULL,
  qty_dispatched INTEGER NOT NULL DEFAULT 0,
  qty_received INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT delivery_lines_qty CHECK (
    qty_planned > 0 AND qty_dispatched >= 0 AND qty_dispatched <= qty_planned
    AND qty_received >= 0 AND qty_received <= qty_planned
  )
);
CREATE INDEX IF NOT EXISTS idx_delivery_lines_delivery ON delivery_lines (delivery_id);
CREATE INDEX IF NOT EXISTS idx_delivery_lines_commitment ON delivery_lines (commitment_id);

CREATE TABLE IF NOT EXISTS delivery_events (
  id TEXT PRIMARY KEY,
  delivery_id TEXT NOT NULL REFERENCES deliveries (id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_delivery_events_delivery ON delivery_events (delivery_id, created_at);

-- Historial de cada cambio de cantidad, con su responsable.
CREATE TABLE IF NOT EXISTS quantity_movements (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  need_id TEXT,
  need_item_id TEXT,
  donation_id TEXT,
  donation_item_id TEXT,
  commitment_id TEXT,
  delivery_id TEXT,
  qty INTEGER NOT NULL,
  actor TEXT NOT NULL DEFAULT '',
  actor_user_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_movements_need ON quantity_movements (need_id, created_at);
CREATE INDEX IF NOT EXISTS idx_movements_donation ON quantity_movements (donation_id, created_at);

-- Cada cambio de estado deja una clave única: si dos personas actúan a la vez sobre lo mismo,
-- la segunda falla en vez de aplicar el cambio dos veces.
CREATE TABLE IF NOT EXISTS state_transitions (
  key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verifications (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  reviewer_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verifications_entity ON verifications (entity_type, entity_id, created_at);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  reporter_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'abierta',
  resolution TEXT NOT NULL DEFAULT '',
  resolved_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status, created_at);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'publica',
  uploaded_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_entity ON files (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  need_id TEXT REFERENCES needs (id),
  donation_id TEXT REFERENCES donations (id),
  user_id TEXT REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  last_message_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversations_need ON conversations (need_id);
CREATE INDEX IF NOT EXISTS idx_conversations_donation ON conversations (donation_id);
CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations (user_id);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  sender_side TEXT NOT NULL,
  sender_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  sender_label TEXT NOT NULL,
  body TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS conversation_reads (
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  reader_key TEXT NOT NULL,
  last_read_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, reader_key)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  recipient_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications (recipient_key, created_at);

-- Quién vio el contacto de quién (trazabilidad del contacto externo).
CREATE TABLE IF NOT EXISTS contact_access (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  viewer TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contact_access_entity ON contact_access (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  actor_label TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log (created_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO meta (key, value) VALUES ('maintenance', '1970-01-01T00:00:00.000Z') ON CONFLICT (key) DO NOTHING;

-- Seguridad a nivel de fila en todas las tablas.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE volunteer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE needs ENABLE ROW LEVEL SECURITY;
ALTER TABLE need_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE donations ENABLE ROW LEVEL SECURITY;
ALTER TABLE donation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE commitments ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE quantity_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE state_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversation_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta ENABLE ROW LEVEL SECURITY;
