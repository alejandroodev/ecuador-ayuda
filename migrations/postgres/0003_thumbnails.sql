-- Miniatura de cada foto (la genera el teléfono al subirla): las vistas pequeñas no descargan la foto completa.
ALTER TABLE files ADD COLUMN IF NOT EXISTS thumb_key TEXT;
ALTER TABLE files ADD COLUMN IF NOT EXISTS thumb_type TEXT;
