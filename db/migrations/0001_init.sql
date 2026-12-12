-- 0001 — Roles, esquema, autenticación, dominio y RLS.
-- Se ejecuta con el rol dueño (local: superusuario del contenedor; Supabase: postgres).
-- Ver docs/adr/0002-modelo-de-datos-y-rls.md para el porqué de cada decisión.

------------------------------------------------------------------------------------------
-- Roles (son globales al servidor, por eso se crean de forma idempotente)
------------------------------------------------------------------------------------------
-- sunwriter_app: el rol con el que se conecta la app. Solo toca las tablas de autenticación.
--   NOINHERIT: no hereda los privilegios de app_user; tiene que pedirlos con SET ROLE.
--   LOGIN y contraseña se asignan fuera de las migraciones (scripts/migrate.ts), para no versionar secretos.
-- app_user: rol sin login para leer y escribir manuscritos. Sujeto a RLS.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sunwriter_app') THEN
    CREATE ROLE sunwriter_app NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
END $$;

GRANT app_user TO sunwriter_app;

------------------------------------------------------------------------------------------
-- Esquema propio: en Supabase, "public" se expone por defecto en su API REST (PostgREST).
------------------------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS sunwriter;
REVOKE ALL ON SCHEMA sunwriter FROM PUBLIC;
GRANT USAGE ON SCHEMA sunwriter TO app_user, sunwriter_app;

-- Usuario de la petición actual. Lo fija la app con set_config('app.user_id', ..., true),
-- que dura solo hasta el fin de la transacción. Sin valor devuelve NULL: ninguna política coincide.
CREATE FUNCTION sunwriter.request_user_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE FUNCTION sunwriter.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql
AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

------------------------------------------------------------------------------------------
-- Autenticación (solo sunwriter_app)
------------------------------------------------------------------------------------------
CREATE TABLE sunwriter.users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL CHECK (email = lower(btrim(email)) AND email LIKE '%_@_%'),
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON sunwriter.users (email);

CREATE TABLE sunwriter.sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES sunwriter.users (id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,                       -- SHA-256 del token de la cookie
  stage        text NOT NULL CHECK (stage IN ('mfa_pending', 'full')),
  mfa_attempts integer NOT NULL DEFAULT 0 CHECK (mfa_attempts >= 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_id_idx ON sunwriter.sessions (user_id);

-- Máquina de estados del 2FA: la ausencia de fila equivale a NOT_ENROLLED.
CREATE TABLE sunwriter.mfa_configs (
  user_id            uuid PRIMARY KEY REFERENCES sunwriter.users (id) ON DELETE CASCADE,
  totp_secret_sealed text NOT NULL,                        -- AES-256-GCM, ver src/server/auth/secret-box.ts
  status             text NOT NULL CHECK (status IN ('PENDING_VERIFICATION', 'ACTIVE')),
  last_used_step     bigint,                               -- anti-replay: solo se aceptan steps mayores
  created_at         timestamptz NOT NULL DEFAULT now(),
  activated_at       timestamptz,
  CHECK ((status = 'ACTIVE') = (activated_at IS NOT NULL))
);

CREATE TABLE sunwriter.backup_codes (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid NOT NULL REFERENCES sunwriter.users (id) ON DELETE CASCADE,
  code_hash text NOT NULL,                                 -- HMAC-SHA256 con pepper
  used_at   timestamptz,
  UNIQUE (user_id, code_hash)
);

------------------------------------------------------------------------------------------
-- Dominio (solo app_user, con RLS)
-- Cada tabla lleva owner_id (desnormalizado) y las FK son compuestas (id, owner_id):
-- las comprobaciones de FK ignoran RLS, y sin owner_id en la FK un usuario podría colgar
-- filas suyas de filas ajenas.
------------------------------------------------------------------------------------------
CREATE TABLE sunwriter.series (                            -- sagas: carpetas de proyectos
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL DEFAULT sunwriter.request_user_id() REFERENCES sunwriter.users (id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (btrim(name) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);

CREATE TABLE sunwriter.projects (                          -- un libro
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        uuid NOT NULL DEFAULT sunwriter.request_user_id() REFERENCES sunwriter.users (id) ON DELETE CASCADE,
  series_id       uuid,
  series_position text COLLATE "C",                        -- clave fraccionaria: orden del libro en la saga
  title           text NOT NULL CHECK (btrim(title) <> ''),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id),
  -- Borrar la saga no borra sus libros: solo los saca de ella (sin tocar owner_id).
  FOREIGN KEY (series_id, owner_id) REFERENCES sunwriter.series (id, owner_id) ON DELETE SET NULL (series_id)
);
CREATE INDEX projects_owner_idx ON sunwriter.projects (owner_id);
CREATE INDEX projects_series_idx ON sunwriter.projects (series_id);

CREATE TABLE sunwriter.chapters (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL DEFAULT sunwriter.request_user_id(),
  project_id uuid NOT NULL,
  title      text NOT NULL DEFAULT '',
  position   text COLLATE "C" NOT NULL,                    -- clave fraccionaria (orden byte a byte)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id),
  UNIQUE (id, project_id, owner_id),
  UNIQUE (project_id, position),
  FOREIGN KEY (project_id, owner_id) REFERENCES sunwriter.projects (id, owner_id) ON DELETE CASCADE
);

CREATE TABLE sunwriter.scenes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL DEFAULT sunwriter.request_user_id(),
  project_id   uuid NOT NULL,
  chapter_id   uuid NOT NULL,                              -- pendiente: ¿escenas sin capítulo? (entrevista)
  title        text NOT NULL DEFAULT '',
  synopsis     text NOT NULL DEFAULT '',
  content      jsonb NOT NULL DEFAULT '{"type": "doc", "content": []}', -- documento TipTap
  content_text text NOT NULL DEFAULT '',                   -- texto plano derivado, para búsqueda
  position     text COLLATE "C" NOT NULL,
  version      integer NOT NULL DEFAULT 1,                 -- bloqueo optimista del autoguardado
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id),
  UNIQUE (chapter_id, position),
  -- La escena y su capítulo pertenecen al mismo proyecto y al mismo dueño.
  FOREIGN KEY (chapter_id, project_id, owner_id)
    REFERENCES sunwriter.chapters (id, project_id, owner_id) ON DELETE CASCADE
);
CREATE INDEX scenes_project_idx ON sunwriter.scenes (project_id);

CREATE TABLE sunwriter.scene_versions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL DEFAULT sunwriter.request_user_id(),
  scene_id   uuid NOT NULL,
  content    jsonb NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('auto', 'manual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (scene_id, owner_id) REFERENCES sunwriter.scenes (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX scene_versions_scene_idx ON sunwriter.scene_versions (scene_id, created_at DESC);

-- Fichas de personajes y lugares. Pertenecen a un libro o a una saga (exactamente uno).
CREATE TABLE sunwriter.entities (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL DEFAULT sunwriter.request_user_id(),
  project_id  uuid,
  series_id   uuid,
  kind        text NOT NULL CHECK (kind IN ('character', 'place')),
  name        text NOT NULL CHECK (btrim(name) <> ''),
  description text,
  age         text,                                        -- texto: "unos 300 años", "desconocida"
  appearance  text,
  personality text,
  origin      text,
  extra       jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(extra) = 'object'), -- campos de la plantilla del autor
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id),
  CHECK (num_nonnulls(project_id, series_id) = 1),
  FOREIGN KEY (project_id, owner_id) REFERENCES sunwriter.projects (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (series_id, owner_id) REFERENCES sunwriter.series (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX entities_project_idx ON sunwriter.entities (project_id);
CREATE INDEX entities_series_idx ON sunwriter.entities (series_id);

-- Plantilla personalizada del autor por tipo de ficha: lista de {key, label, type}.
CREATE TABLE sunwriter.entity_templates (
  owner_id   uuid NOT NULL DEFAULT sunwriter.request_user_id() REFERENCES sunwriter.users (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('character', 'place')),
  fields     jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(fields) = 'array'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, kind)
);

-- Escena <-> ficha (muchos a muchos). Se sincroniza desde las menciones al guardar la escena.
CREATE TABLE sunwriter.scene_entities (
  owner_id  uuid NOT NULL DEFAULT sunwriter.request_user_id(),
  scene_id  uuid NOT NULL,
  entity_id uuid NOT NULL,
  PRIMARY KEY (scene_id, entity_id),
  FOREIGN KEY (scene_id, owner_id) REFERENCES sunwriter.scenes (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (entity_id, owner_id) REFERENCES sunwriter.entities (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX scene_entities_entity_idx ON sunwriter.scene_entities (entity_id); -- "¿en qué escenas aparece?"

-- Una escena solo puede enlazar fichas de su libro o de la saga de su libro.
CREATE FUNCTION sunwriter.check_scene_entity_scope() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM sunwriter.scenes s
    JOIN sunwriter.projects p ON p.id = s.project_id
    JOIN sunwriter.entities e ON e.id = NEW.entity_id
    WHERE s.id = NEW.scene_id
      AND (e.project_id = p.id OR e.series_id = p.series_id)
  ) THEN
    RAISE EXCEPTION 'La ficha % no pertenece al libro ni a la saga de la escena %', NEW.entity_id, NEW.scene_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER scene_entities_scope
  BEFORE INSERT OR UPDATE ON sunwriter.scene_entities
  FOR EACH ROW EXECUTE FUNCTION sunwriter.check_scene_entity_scope();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['series', 'projects', 'chapters', 'scenes', 'entities', 'entity_templates'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON sunwriter.%I
                    FOR EACH ROW EXECUTE FUNCTION sunwriter.touch_updated_at()', t || '_touch', t);
  END LOOP;
END $$;

------------------------------------------------------------------------------------------
-- Permisos y RLS
------------------------------------------------------------------------------------------
-- Dominio: app_user ve y modifica solo sus filas. FORCE aplica RLS incluso al dueño de la tabla
-- (en Supabase, el rol postgres no es superusuario, así que FORCE sí lo alcanza).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['series', 'projects', 'chapters', 'scenes', 'scene_versions',
                           'entities', 'entity_templates', 'scene_entities'] LOOP
    EXECUTE format('ALTER TABLE sunwriter.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE sunwriter.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_isolation ON sunwriter.%I FOR ALL TO app_user
                    USING (owner_id = sunwriter.request_user_id())
                    WITH CHECK (owner_id = sunwriter.request_user_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON sunwriter.%I TO app_user', t);
  END LOOP;
END $$;

-- Autenticación: solo sunwriter_app. RLS activado igual (defensa en profundidad): cualquier otro
-- rol que recibiera permisos por error seguiría sin ver filas.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'sessions', 'mfa_configs', 'backup_codes'] LOOP
    EXECUTE format('ALTER TABLE sunwriter.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE sunwriter.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY auth_service ON sunwriter.%I FOR ALL TO sunwriter_app
                    USING (true) WITH CHECK (true)', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON sunwriter.%I TO sunwriter_app', t);
  END LOOP;
END $$;
