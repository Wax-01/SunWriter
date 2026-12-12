-- 0002 — Nombre del usuario (perfil privado: no hay perfiles públicos).
-- Patrón seguro para agregar una columna obligatoria a una tabla que puede tener filas:
-- 1) agregarla nullable, 2) rellenar, 3) volverla NOT NULL y validar.
ALTER TABLE sunwriter.users ADD COLUMN name text;

UPDATE sunwriter.users SET name = split_part(email, '@', 1) WHERE name IS NULL;

ALTER TABLE sunwriter.users
  ALTER COLUMN name SET NOT NULL,
  ADD CONSTRAINT users_name_check CHECK (btrim(name) <> '' AND length(name) <= 100);
