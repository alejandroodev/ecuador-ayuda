-- Envíos sin duplicados: con mala señal, la página reintenta con la misma clave y recibe la respuesta
-- guardada en vez de crear otra publicación. La clave se guarda como hash y la respuesta va cifrada
-- con la propia clave (así el enlace de gestión que contiene no queda legible en la base).
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key_hash TEXT PRIMARY KEY,
  route TEXT NOT NULL,
  status INTEGER,
  body TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys (created_at);
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
