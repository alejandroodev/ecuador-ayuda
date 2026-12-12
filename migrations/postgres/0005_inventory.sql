-- Inventario de centros de acopio: una donación permanente por centro (inventory = 1) a la que entran
-- productos sin publicar (lo que dejan los vecinos) y de la que salen entregas y repartos.
ALTER TABLE donations ADD COLUMN IF NOT EXISTS inventory INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_donations_inventory_point ON donations (point_id) WHERE inventory = 1;
-- De dónde vino una entrada (vecino, donación, compra, otro) y qué donación se recibió en el centro.
ALTER TABLE quantity_movements ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT '';
ALTER TABLE quantity_movements ADD COLUMN IF NOT EXISTS ref_donation_id TEXT;
CREATE INDEX IF NOT EXISTS idx_movements_kind ON quantity_movements (kind, created_at);
