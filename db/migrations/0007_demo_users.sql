-- 0007 — Cuentas de demo temporales. Ver docs/adr/0009-demo-y-mantenimiento.md.
-- Se ejecuta con el rol dueño. No pierde datos: solo agrega una columna y un índice.

-- Con fecha, la cuenta es de demo y deja de valer a esa hora; NULL = cuenta normal. Borrar la fila se
-- lleva en cascada sus sesiones y todo su dominio.
-- Sin permisos nuevos: sunwriter_app ya tiene los de la tabla y app_user sigue sin acceso a users.
ALTER TABLE sunwriter.users ADD COLUMN demo_expires_at timestamptz;

-- Para la limpieza: solo indexa las demos.
CREATE INDEX users_demo_expires_idx ON sunwriter.users (demo_expires_at) WHERE demo_expires_at IS NOT NULL;
