-- Miniatura de cada foto (la genera el teléfono al subirla): las vistas pequeñas no descargan la foto completa.
ALTER TABLE files ADD COLUMN thumb_key TEXT;
ALTER TABLE files ADD COLUMN thumb_type TEXT;
