-- 0006 — Borrado suave de capítulos y escenas (papelera de 7 días) y preferencias de la cuenta.
-- Ver docs/adr/0008-papelera-y-preferencias.md para el porqué de cada decisión.
-- Se ejecuta con el rol dueño. No pierde datos: solo agrega columnas y cambia restricciones de orden.

------------------------------------------------------------------------------------------
-- (1) Marca de borrado
------------------------------------------------------------------------------------------
ALTER TABLE sunwriter.chapters ADD COLUMN deleted_at timestamptz;

ALTER TABLE sunwriter.scenes
  ADD COLUMN deleted_at timestamptz,
  -- true si la escena se borró junto con su capítulo (vuelve con él). Comparar fechas sería frágil.
  ADD COLUMN deleted_with_chapter boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT scenes_deleted_with_chapter_check CHECK (NOT deleted_with_chapter OR deleted_at IS NOT NULL);

------------------------------------------------------------------------------------------
-- (2) Orden: lo borrado conserva su posición pero no cuenta para la unicidad
------------------------------------------------------------------------------------------
ALTER TABLE sunwriter.chapters DROP CONSTRAINT chapters_project_id_position_key;
ALTER TABLE sunwriter.scenes DROP CONSTRAINT scenes_chapter_id_position_key;

CREATE UNIQUE INDEX chapters_project_position_live_key
  ON sunwriter.chapters (project_id, position) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX scenes_chapter_position_live_key
  ON sunwriter.scenes (chapter_id, position) WHERE deleted_at IS NULL;

-- Papelera y limpieza: solo indexan lo borrado, que es poco.
CREATE INDEX chapters_deleted_idx ON sunwriter.chapters (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX scenes_deleted_idx ON sunwriter.scenes (deleted_at) WHERE deleted_at IS NOT NULL;

------------------------------------------------------------------------------------------
-- (3) Vistas de lo vivo: único punto por donde pasan las lecturas y escrituras normales.
-- security_invoker (Postgres 15+): la vista se evalúa con los permisos y la RLS de quien la consulta,
-- así que el aislamiento por usuario sigue siendo el de las tablas. Son vistas simples y actualizables.
-- Restaurar, la papelera y la limpieza usan las tablas.
------------------------------------------------------------------------------------------
CREATE VIEW sunwriter.live_chapters WITH (security_invoker = true) AS
  SELECT * FROM sunwriter.chapters WHERE deleted_at IS NULL;

CREATE VIEW sunwriter.live_scenes WITH (security_invoker = true) AS
  SELECT * FROM sunwriter.scenes WHERE deleted_at IS NULL;

GRANT SELECT, UPDATE ON sunwriter.live_chapters, sunwriter.live_scenes TO app_user;

------------------------------------------------------------------------------------------
-- (4) Limpieza definitiva
-- Sin SECURITY DEFINER: corre con los permisos de quien la llama. Dentro de withUser() solo alcanza
-- al usuario de la petición (RLS). Un cron futuro la llamaría con un rol que no esté sujeto a RLS.
-- Borrar la escena o el capítulo se lleva sus versiones y menciones (ON DELETE CASCADE).
-- Devuelve cuántos capítulos y escenas borró directamente (sin contar lo que cayó en cascada).
------------------------------------------------------------------------------------------
CREATE FUNCTION sunwriter.purge_expired_trash(retention interval) RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  n_scenes integer;
  n_chapters integer;
BEGIN
  DELETE FROM sunwriter.scenes WHERE deleted_at IS NOT NULL AND deleted_at < now() - retention;
  GET DIAGNOSTICS n_scenes = ROW_COUNT;
  DELETE FROM sunwriter.chapters WHERE deleted_at IS NOT NULL AND deleted_at < now() - retention;
  GET DIAGNOSTICS n_chapters = ROW_COUNT;
  RETURN n_scenes + n_chapters;
END $$;

REVOKE ALL ON FUNCTION sunwriter.purge_expired_trash(interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sunwriter.purge_expired_trash(interval) TO app_user;

------------------------------------------------------------------------------------------
-- (5) Preferencias de la cuenta: una fila por usuario, con RLS y acceso por withUser().
-- El jsonb se valida con zod en el código: agregar una paleta o una letra no necesita migración.
------------------------------------------------------------------------------------------
CREATE TABLE sunwriter.user_preferences (
  owner_id    uuid PRIMARY KEY DEFAULT sunwriter.request_user_id() REFERENCES sunwriter.users (id) ON DELETE CASCADE,
  preferences jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(preferences) = 'object'),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER user_preferences_touch BEFORE UPDATE ON sunwriter.user_preferences
  FOR EACH ROW EXECUTE FUNCTION sunwriter.touch_updated_at();

ALTER TABLE sunwriter.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.user_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON sunwriter.user_preferences FOR ALL TO app_user
  USING (owner_id = sunwriter.request_user_id())
  WITH CHECK (owner_id = sunwriter.request_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON sunwriter.user_preferences TO app_user;
