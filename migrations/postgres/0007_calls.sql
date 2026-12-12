-- Llamados: mingas de limpieza, "se necesitan manos", repartos de ayuda. El punto de encuentro es un
-- lugar público y se muestra exacto para que la gente llegue. "Voy" se cuenta por teléfono (sin cuenta).
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  province_code TEXT NOT NULL,
  canton_code TEXT NOT NULL,
  locality TEXT NOT NULL DEFAULT '',
  meeting_point TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  visible_until TEXT NOT NULL,
  people_needed INTEGER,
  bring TEXT NOT NULL DEFAULT '',
  categories TEXT NOT NULL DEFAULT '',
  for_whom TEXT NOT NULL DEFAULT '',
  by_label TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'abierto',
  status_note TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT REFERENCES users (id),
  manage_token_hash TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calls_visible ON calls (visible_until, starts_at);
CREATE INDEX IF NOT EXISTS idx_calls_zone ON calls (province_code, canton_code, starts_at);
CREATE INDEX IF NOT EXISTS idx_calls_token ON calls (manage_token_hash);

CREATE TABLE IF NOT EXISTS call_rsvps (
  call_id TEXT NOT NULL REFERENCES calls (id),
  device_hash TEXT NOT NULL,
  people INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (call_id, device_hash)
);
ALTER TABLE calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_rsvps ENABLE ROW LEVEL SECURITY;
