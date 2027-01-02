-- 0015 — Escaleta: lo planeado de cada capítulo, columnas propias por libro y versiones para editar sin pisar.
-- Ver docs/adr/0026-escaleta.md.
-- Se ejecuta con el rol dueño, en UNA transacción. No pierde ni cambia datos: solo agrega columnas (con su valor
-- por defecto), una tabla y disparadores.

------------------------------------------------------------------------------------------
-- (1) Columnas nuevas
------------------------------------------------------------------------------------------
-- outline_columns: lista ordenada de {key, label, type} del libro. outline_version: su bloqueo optimista.
ALTER TABLE sunwriter.projects
  ADD COLUMN outline_columns jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(outline_columns) = 'array'),
  ADD COLUMN outline_version integer NOT NULL DEFAULT 1 CHECK (outline_version >= 1);

-- story_date: texto libre («tercer día del asedio»). outline_values: valor de cada columna propia, por su key; una
-- key sin valor no se guarda.
ALTER TABLE sunwriter.chapters
  ADD COLUMN story_date text NOT NULL DEFAULT '' CHECK (char_length(story_date) <= 200),
  ADD COLUMN outline_values jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(outline_values) = 'object'),
  ADD COLUMN outline_version integer NOT NULL DEFAULT 1 CHECK (outline_version >= 1);

ALTER TABLE sunwriter.scenes
  ADD COLUMN synopsis_version integer NOT NULL DEFAULT 1 CHECK (synopsis_version >= 1);

-- Las vistas no toman columnas nuevas solas. Las nuevas van al final, así que se reemplazan sin perder permisos.
CREATE OR REPLACE VIEW sunwriter.live_chapters WITH (security_invoker = true) AS
  SELECT * FROM sunwriter.chapters WHERE deleted_at IS NULL;
CREATE OR REPLACE VIEW sunwriter.live_scenes WITH (security_invoker = true) AS
  SELECT * FROM sunwriter.scenes WHERE deleted_at IS NULL;

------------------------------------------------------------------------------------------
-- (2) Versiones: suben con el cambio, venga de donde venga (la escaleta o el editor)
------------------------------------------------------------------------------------------
-- La versión nueva sale de OLD, así que subirla además a mano en la misma sentencia no suma dos.
CREATE FUNCTION sunwriter.bump_chapter_outline_version() RETURNS trigger
LANGUAGE plpgsql
AS $$ BEGIN NEW.outline_version := OLD.outline_version + 1; RETURN NEW; END $$;

CREATE TRIGGER chapters_outline_version
  BEFORE UPDATE ON sunwriter.chapters
  FOR EACH ROW WHEN (
    (NEW.description, NEW.story_date, NEW.outline_values)
    IS DISTINCT FROM (OLD.description, OLD.story_date, OLD.outline_values)
  )
  EXECUTE FUNCTION sunwriter.bump_chapter_outline_version();

CREATE FUNCTION sunwriter.bump_scene_synopsis_version() RETURNS trigger
LANGUAGE plpgsql
AS $$ BEGIN NEW.synopsis_version := OLD.synopsis_version + 1; RETURN NEW; END $$;

CREATE TRIGGER scenes_synopsis_version
  BEFORE UPDATE ON sunwriter.scenes
  FOR EACH ROW WHEN (NEW.synopsis IS DISTINCT FROM OLD.synopsis)
  EXECUTE FUNCTION sunwriter.bump_scene_synopsis_version();

------------------------------------------------------------------------------------------
-- (3) Fichas planeadas: aparte de las menciones del texto (scene_entities)
------------------------------------------------------------------------------------------
CREATE TABLE sunwriter.chapter_entities (
  owner_id   uuid NOT NULL DEFAULT sunwriter.request_user_id(),
  chapter_id uuid NOT NULL,
  entity_id  uuid NOT NULL,
  PRIMARY KEY (chapter_id, entity_id),
  FOREIGN KEY (chapter_id, owner_id) REFERENCES sunwriter.chapters (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (entity_id, owner_id) REFERENCES sunwriter.entities (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX chapter_entities_entity_idx ON sunwriter.chapter_entities (entity_id);

-- Un capítulo solo puede planear fichas de su libro o de la saga de su libro.
CREATE FUNCTION sunwriter.check_chapter_entity_scope() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM sunwriter.chapters c
    JOIN sunwriter.projects p ON p.id = c.project_id
    JOIN sunwriter.entities e ON e.id = NEW.entity_id
    WHERE c.id = NEW.chapter_id
      AND (e.project_id = p.id OR e.series_id = p.series_id)
  ) THEN
    RAISE EXCEPTION 'La ficha % no pertenece al libro ni a la saga del capítulo %', NEW.entity_id, NEW.chapter_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER chapter_entities_scope
  BEFORE INSERT OR UPDATE ON sunwriter.chapter_entities
  FOR EACH ROW EXECUTE FUNCTION sunwriter.check_chapter_entity_scope();

ALTER TABLE sunwriter.chapter_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.chapter_entities FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON sunwriter.chapter_entities FOR ALL TO app_user
  USING (owner_id = sunwriter.request_user_id())
  WITH CHECK (owner_id = sunwriter.request_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON sunwriter.chapter_entities TO app_user;
