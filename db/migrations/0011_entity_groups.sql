-- 0011 — Fichas generales: grupos propios, tipos y campos editables, por saga o libro suelto.
-- Ver docs/adr/0020-grupos-y-tipos-de-fichas.md.
-- Se ejecuta con el rol dueño, en UNA transacción: si algo falla (o falta un valor al comparar), no cambia nada.
-- MODIFICA datos y ELIMINA entities.kind, las cinco columnas de campos básicos y entity_templates: el código
-- anterior deja de funcionar con esta base.

------------------------------------------------------------------------------------------
-- (0) El dueño también tiene que ver todas las filas
------------------------------------------------------------------------------------------
-- Con FORCE, un dueño que no es superusuario (Supabase) no vería ninguna fila. Se suspende solo dentro de esta
-- transacción y se repone al final; app_user sigue sujeto a RLS en todo momento.
ALTER TABLE sunwriter.series NO FORCE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.projects NO FORCE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.entities NO FORCE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.entity_templates NO FORCE ROW LEVEL SECURITY;

------------------------------------------------------------------------------------------
-- (1) Tablas nuevas
------------------------------------------------------------------------------------------
-- Un grupo es de un libro suelto o de una saga (exactamente uno). Un grupo por defecto no guarda nombre, sino
-- cuál es (builtin): se traduce en el cliente hasta que se renombra.
-- fields: lista ordenada de {key, label, type, builtin?}; label es null mientras un campo por defecto no se renombre.
CREATE TABLE sunwriter.entity_groups (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL DEFAULT sunwriter.request_user_id(),
  project_id uuid,
  series_id  uuid,
  name       text CHECK (btrim(name) <> ''),
  builtin    text CHECK (builtin IN ('characters', 'places')),
  fields     jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(fields) = 'array'),
  position   text COLLATE "C" NOT NULL,
  version    integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id),
  CHECK (num_nonnulls(project_id, series_id) = 1),
  CHECK (num_nonnulls(name, builtin) = 1),
  FOREIGN KEY (project_id, owner_id) REFERENCES sunwriter.projects (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (series_id, owner_id) REFERENCES sunwriter.series (id, owner_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX entity_groups_project_position_key ON sunwriter.entity_groups (project_id, position);
CREATE UNIQUE INDEX entity_groups_series_position_key ON sunwriter.entity_groups (series_id, position);
CREATE UNIQUE INDEX entity_groups_project_name_key ON sunwriter.entity_groups (project_id, lower(name));
CREATE UNIQUE INDEX entity_groups_series_name_key ON sunwriter.entity_groups (series_id, lower(name));
CREATE UNIQUE INDEX entity_groups_project_builtin_key ON sunwriter.entity_groups (project_id, builtin);
CREATE UNIQUE INDEX entity_groups_series_builtin_key ON sunwriter.entity_groups (series_id, builtin);

CREATE TABLE sunwriter.entity_types (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL DEFAULT sunwriter.request_user_id(),
  group_id   uuid NOT NULL,
  name       text NOT NULL CHECK (btrim(name) <> ''),
  fields     jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(fields) = 'array'),
  position   text COLLATE "C" NOT NULL,
  version    integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, group_id),
  UNIQUE (group_id, position),
  FOREIGN KEY (group_id, owner_id) REFERENCES sunwriter.entity_groups (id, owner_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX entity_types_group_name_key ON sunwriter.entity_types (group_id, lower(name));

-- Nombre que tenía un campo que ya no está en ninguna plantilla, para seguir nombrando sus valores sobrantes.
CREATE TABLE sunwriter.entity_retired_fields (
  owner_id uuid NOT NULL DEFAULT sunwriter.request_user_id() REFERENCES sunwriter.users (id) ON DELETE CASCADE,
  key      text NOT NULL,
  label    text,
  builtin  text,
  type     text NOT NULL CHECK (type IN ('text', 'long_text')),
  PRIMARY KEY (owner_id, key),
  CHECK (num_nonnulls(label, builtin) = 1)
);

ALTER TABLE sunwriter.entities
  ADD COLUMN group_id uuid,
  ADD COLUMN type_id uuid;

------------------------------------------------------------------------------------------
-- (2) Copia de los datos
------------------------------------------------------------------------------------------
-- Cada valor que hay antes de tocar nada, para compararlo al final.
CREATE TEMP TABLE before_values ON COMMIT DROP AS
  SELECT e.id AS entity_id, v.value
  FROM sunwriter.entities e
  CROSS JOIN LATERAL (VALUES
    (to_jsonb(e.description)), (to_jsonb(e.age)), (to_jsonb(e.appearance)),
    (to_jsonb(e.personality)), (to_jsonb(e.origin))) AS v (value)
  WHERE v.value IS NOT NULL
  UNION ALL
  SELECT e.id, x.value FROM sunwriter.entities e CROSS JOIN LATERAL jsonb_each(e.extra) AS x;
CREATE TEMP TABLE before_entities ON COMMIT DROP AS SELECT id FROM sunwriter.entities;

-- Migrar no es editar: las fichas conservan su fecha.
ALTER TABLE sunwriter.entities DISABLE TRIGGER entities_touch;

-- En un libro de saga, todas las fichas pasan a la saga con el mismo id (las menciones siguen valiendo).
UPDATE sunwriter.entities e SET project_id = NULL, series_id = p.series_id
FROM sunwriter.projects p
WHERE e.project_id = p.id AND p.series_id IS NOT NULL;

-- Un grupo de personajes en cada saga y libro suelto; uno de lugares donde haya lugares, o en todos los de la
-- cuenta si personalizó la plantilla de lugares (para no perderla).
CREATE TEMP TABLE new_groups ON COMMIT DROP AS
  WITH scopes AS (
    SELECT owner_id, NULL::uuid AS project_id, id AS series_id FROM sunwriter.series
    UNION ALL
    SELECT owner_id, id, NULL FROM sunwriter.projects WHERE series_id IS NULL
  )
  SELECT gen_random_uuid() AS id, s.*, 'character' AS kind FROM scopes s
  UNION ALL
  SELECT gen_random_uuid(), s.*, 'place' FROM scopes s
  WHERE EXISTS (
      SELECT 1 FROM sunwriter.entities e
      WHERE e.kind = 'place' AND (e.project_id = s.project_id OR e.series_id = s.series_id))
    OR EXISTS (
      SELECT 1 FROM sunwriter.entity_templates t
      WHERE t.owner_id = s.owner_id AND t.kind = 'place' AND jsonb_array_length(t.fields) > 0);

-- Campos de cada grupo, con claves nuevas. old_key: la columna antigua, o la key de la plantilla de la cuenta.
CREATE TEMP TABLE new_fields ON COMMIT DROP AS
  SELECT g.id AS group_id, f.old_key, 'f_' || substr(md5(gen_random_uuid()::text), 1, 10) AS new_key,
         f.label, f.type, f.builtin, f.ord
  FROM new_groups g
  CROSS JOIN LATERAL (
    SELECT b.builtin AS old_key, NULL::text AS label, b.type, b.builtin, b.ord::bigint AS ord
    FROM (VALUES
      ('character', 'age', 'text', 1), ('character', 'appearance', 'long_text', 2),
      ('character', 'personality', 'long_text', 3), ('character', 'origin', 'long_text', 4),
      ('place', 'description', 'long_text', 1)) AS b (kind, builtin, type, ord)
    WHERE b.kind = g.kind
    UNION ALL
    SELECT x.field ->> 'key', x.field ->> 'label', x.field ->> 'type', NULL, 100 + x.ord
    FROM sunwriter.entity_templates t
    CROSS JOIN LATERAL jsonb_array_elements(t.fields) WITH ORDINALITY AS x (field, ord)
    WHERE t.owner_id = g.owner_id AND t.kind = g.kind
  ) AS f;

INSERT INTO sunwriter.entity_groups (id, owner_id, project_id, series_id, builtin, fields, position)
SELECT g.id, g.owner_id, g.project_id, g.series_id,
       CASE g.kind WHEN 'character' THEN 'characters' ELSE 'places' END,
       (SELECT coalesce(jsonb_agg(
                 jsonb_build_object('key', f.new_key, 'label', f.label, 'type', f.type)
                 || CASE WHEN f.builtin IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('builtin', f.builtin) END
                 ORDER BY f.ord), '[]')
        FROM new_fields f WHERE f.group_id = g.id),
       CASE g.kind WHEN 'character' THEN 'a0' ELSE 'a1' END
FROM new_groups g;

UPDATE sunwriter.entities e SET group_id = g.id
FROM new_groups g
WHERE g.kind = e.kind AND (g.project_id = e.project_id OR g.series_id = e.series_id);

-- Columnas con texto en una ficha cuyo tipo no las usa (la API nunca lo permitió): quedan como dato sobrante,
-- con su nombre.
CREATE TEMP TABLE stray_fields ON COMMIT DROP AS
  SELECT DISTINCT e.owner_id, c.column_name, c.type
  FROM sunwriter.entities e
  CROSS JOIN LATERAL (VALUES
    ('description', 'long_text', e.description, 'place'), ('age', 'text', e.age, 'character'),
    ('appearance', 'long_text', e.appearance, 'character'), ('personality', 'long_text', e.personality, 'character'),
    ('origin', 'long_text', e.origin, 'character')) AS c (column_name, type, value, kind)
  WHERE c.value IS NOT NULL AND c.kind <> e.kind;
ALTER TABLE stray_fields ADD COLUMN new_key text;
UPDATE stray_fields SET new_key = 'f_' || substr(md5(gen_random_uuid()::text), 1, 10);
INSERT INTO sunwriter.entity_retired_fields (owner_id, key, builtin, type)
SELECT owner_id, new_key, column_name, type FROM stray_fields;

-- Los valores de la plantilla pasan a la key nueva; las keys que ya no estaban en la plantilla se conservan.
UPDATE sunwriter.entities e SET extra =
  coalesce((
    SELECT jsonb_object_agg(coalesce(f.new_key, x.key), x.value)
    FROM jsonb_each(e.extra) AS x
    LEFT JOIN new_fields f ON f.group_id = e.group_id AND f.old_key = x.key AND f.builtin IS NULL
  ), '{}')
  || coalesce((
    SELECT jsonb_object_agg(coalesce(f.new_key, s.new_key), c.value)
    FROM (VALUES
      ('description', e.description), ('age', e.age), ('appearance', e.appearance),
      ('personality', e.personality), ('origin', e.origin)) AS c (column_name, value)
    LEFT JOIN new_fields f ON f.group_id = e.group_id AND f.builtin = c.column_name
    LEFT JOIN stray_fields s ON s.owner_id = e.owner_id AND s.column_name = c.column_name
    WHERE c.value IS NOT NULL
  ), '{}');

------------------------------------------------------------------------------------------
-- (3) Comprobación: ni una ficha ni un valor de menos
------------------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT id FROM before_entities EXCEPT SELECT id FROM sunwriter.entities)
     OR (SELECT count(*) FROM before_entities) <> (SELECT count(*) FROM sunwriter.entities) THEN
    RAISE EXCEPTION '0011: las fichas no coinciden con las de antes de migrar';
  END IF;
  IF EXISTS (
    WITH after_values AS (
      SELECT e.id AS entity_id, x.value FROM sunwriter.entities e CROSS JOIN LATERAL jsonb_each(e.extra) AS x
    )
    (SELECT entity_id, value FROM before_values EXCEPT ALL SELECT entity_id, value FROM after_values)
    UNION ALL
    (SELECT entity_id, value FROM after_values EXCEPT ALL SELECT entity_id, value FROM before_values)
  ) THEN
    RAISE EXCEPTION '0011: los valores de las fichas no coinciden con los de antes de migrar';
  END IF;
END $$;

------------------------------------------------------------------------------------------
-- (4) Restricciones, y fuera lo antiguo
------------------------------------------------------------------------------------------
ALTER TABLE sunwriter.entities ENABLE TRIGGER entities_touch;

-- NO ACTION (no RESTRICT): al borrar un libro o una cuenta, fichas y grupos caen en la misma sentencia.
ALTER TABLE sunwriter.entities
  ALTER COLUMN group_id SET NOT NULL,
  ADD FOREIGN KEY (group_id, owner_id) REFERENCES sunwriter.entity_groups (id, owner_id),
  ADD FOREIGN KEY (type_id, group_id) REFERENCES sunwriter.entity_types (id, group_id),
  DROP COLUMN kind,
  DROP COLUMN description,
  DROP COLUMN age,
  DROP COLUMN appearance,
  DROP COLUMN personality,
  DROP COLUMN origin;
CREATE INDEX entities_group_idx ON sunwriter.entities (group_id);
CREATE INDEX entities_type_idx ON sunwriter.entities (type_id);

DROP TABLE sunwriter.entity_templates;

-- Una ficha solo puede usar un grupo de su misma saga o libro.
CREATE FUNCTION sunwriter.check_entity_group_scope() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM sunwriter.entity_groups g
    WHERE g.id = NEW.group_id
      AND g.project_id IS NOT DISTINCT FROM NEW.project_id
      AND g.series_id IS NOT DISTINCT FROM NEW.series_id
  ) THEN
    RAISE EXCEPTION 'El grupo % no es del libro ni de la saga de la ficha %', NEW.group_id, NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER entities_group_scope
  BEFORE INSERT OR UPDATE OF group_id, project_id, series_id ON sunwriter.entities
  FOR EACH ROW EXECUTE FUNCTION sunwriter.check_entity_group_scope();

CREATE TRIGGER entity_groups_touch BEFORE UPDATE ON sunwriter.entity_groups
  FOR EACH ROW EXECUTE FUNCTION sunwriter.touch_updated_at();
CREATE TRIGGER entity_types_touch BEFORE UPDATE ON sunwriter.entity_types
  FOR EACH ROW EXECUTE FUNCTION sunwriter.touch_updated_at();

------------------------------------------------------------------------------------------
-- (5) Permisos y RLS
------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['entity_groups', 'entity_types', 'entity_retired_fields'] LOOP
    EXECUTE format('ALTER TABLE sunwriter.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE sunwriter.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_isolation ON sunwriter.%I FOR ALL TO app_user
                    USING (owner_id = sunwriter.request_user_id())
                    WITH CHECK (owner_id = sunwriter.request_user_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON sunwriter.%I TO app_user', t);
  END LOOP;
END $$;

ALTER TABLE sunwriter.series FORCE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.projects FORCE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.entities FORCE ROW LEVEL SECURITY;
