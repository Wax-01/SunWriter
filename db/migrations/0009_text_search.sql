-- 0009 — Búsqueda por texto en el manuscrito. Ver docs/adr/0012-busqueda-por-texto.md.
-- Se ejecuta con el rol dueño. No pierde datos: agrega una columna derivada (reescribe la tabla scenes).

------------------------------------------------------------------------------------------
-- (1) unaccent, en el esquema "extensions" (el que usa Supabase; en local se crea).
------------------------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
-- Imprescindible: app_user ejecuta la columna generada en cada autoguardado.
GRANT USAGE ON SCHEMA extensions TO app_user;

------------------------------------------------------------------------------------------
-- (2) Única regla de normalización: sin tildes y en minúsculas. unaccent() es STABLE porque su
-- diccionario depende del search_path; con el diccionario y el esquema escritos se puede declarar IMMUTABLE.
------------------------------------------------------------------------------------------
CREATE FUNCTION sunwriter.normalize_text(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT pg_catalog.lower(extensions.unaccent('extensions.unaccent'::pg_catalog.regdictionary, value)) $$;

------------------------------------------------------------------------------------------
-- (3) Texto normalizado, siempre al día con content_text. Sin índice: con RLS no se usaría (ADR 0012).
------------------------------------------------------------------------------------------
ALTER TABLE sunwriter.scenes
  ADD COLUMN search_text text GENERATED ALWAYS AS (sunwriter.normalize_text(content_text)) STORED;

-- El SELECT * de una vista queda fijado al crearla: hay que recrearla para que vea la columna nueva.
CREATE OR REPLACE VIEW sunwriter.live_scenes WITH (security_invoker = true) AS
  SELECT * FROM sunwriter.scenes WHERE deleted_at IS NULL;

------------------------------------------------------------------------------------------
-- (4) Renombrar una ficha reescribe content_text sin cambiar version: la autora no editó esa escena,
-- así que updated_at no se toca. El autoguardado y la restauración siempre suben version.
------------------------------------------------------------------------------------------
DROP TRIGGER scenes_touch ON sunwriter.scenes;
CREATE TRIGGER scenes_touch BEFORE UPDATE ON sunwriter.scenes
  FOR EACH ROW WHEN (NOT (NEW.content_text IS DISTINCT FROM OLD.content_text AND NEW.version = OLD.version))
  EXECUTE FUNCTION sunwriter.touch_updated_at();
