-- Marcas de entrega: "aquí ya se entregó ayuda". Cualquiera las deja (con o sin cuenta), aunque la
-- entrega no se haya coordinado en la plataforma. En el mapa se ve la zona aproximada, no el punto.
CREATE TABLE IF NOT EXISTS aid_marks (
  id TEXT PRIMARY KEY,
  province_code TEXT NOT NULL,
  canton_code TEXT NOT NULL,
  locality TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  categories TEXT NOT NULL DEFAULT '',
  people_count INTEGER,
  people_unit TEXT NOT NULL DEFAULT 'familias',
  note TEXT NOT NULL DEFAULT '',
  by_label TEXT NOT NULL DEFAULT '',
  delivered_on TEXT NOT NULL,
  owner_user_id TEXT REFERENCES users (id),
  manage_token_hash TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_aid_marks_zone ON aid_marks (province_code, canton_code, delivered_on);
CREATE INDEX IF NOT EXISTS idx_aid_marks_day ON aid_marks (delivered_on);
CREATE INDEX IF NOT EXISTS idx_aid_marks_token ON aid_marks (manage_token_hash);
ALTER TABLE aid_marks ENABLE ROW LEVEL SECURITY;
