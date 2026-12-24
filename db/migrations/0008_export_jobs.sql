-- 0008 — Cola de exportación del manuscrito a DOCX y PDF. Ver docs/adr/0011-exportacion.md.
-- Se ejecuta con el rol dueño. No toca datos existentes: solo crea una tabla.

CREATE TABLE sunwriter.export_jobs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL DEFAULT sunwriter.request_user_id(),
  project_id     uuid NOT NULL,
  format         text NOT NULL CHECK (format IN ('docx', 'pdf')),
  locale         text NOT NULL CHECK (locale IN ('es', 'en')),        -- idioma de los textos fijos
  include_author boolean NOT NULL DEFAULT false,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  attempts       integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  error_code     text,
  file           bytea,
  created_at     timestamptz NOT NULL DEFAULT now(),
  started_at     timestamptz,                                         -- del último intento
  finished_at    timestamptz,
  expires_at     timestamptz,                                         -- se fija al terminar, bien o mal
  -- Estados coherentes: hay archivo si y solo si está 'done'; hay error si y solo si está 'failed'.
  CHECK ((status = 'done') = (file IS NOT NULL)),
  CHECK ((status = 'failed') = (error_code IS NOT NULL)),
  CHECK ((status IN ('done', 'failed')) = (finished_at IS NOT NULL)),
  CHECK ((status IN ('done', 'failed')) = (expires_at IS NOT NULL)),
  CHECK (status <> 'processing' OR started_at IS NOT NULL),
  -- Borrar el libro (o la cuenta, que borra sus libros) se lleva sus exportaciones.
  FOREIGN KEY (project_id, owner_id) REFERENCES sunwriter.projects (id, owner_id) ON DELETE CASCADE
);

-- Sin trabajos duplicados en curso, ni con dos peticiones a la vez.
CREATE UNIQUE INDEX export_jobs_active_key
  ON sunwriter.export_jobs (project_id, format, locale, include_author) WHERE status IN ('pending', 'processing');
CREATE INDEX export_jobs_project_idx ON sunwriter.export_jobs (project_id, created_at DESC);
-- La cola (por antigüedad) y la limpieza de lo vencido.
CREATE INDEX export_jobs_queue_idx ON sunwriter.export_jobs (created_at) WHERE status IN ('pending', 'processing');
CREATE INDEX export_jobs_expires_idx ON sunwriter.export_jobs (expires_at) WHERE expires_at IS NOT NULL;

------------------------------------------------------------------------------------------
-- Permisos y RLS
------------------------------------------------------------------------------------------
ALTER TABLE sunwriter.export_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.export_jobs FORCE ROW LEVEL SECURITY;

-- Como el resto del dominio: cada escritor ve y modifica solo lo suyo.
CREATE POLICY owner_isolation ON sunwriter.export_jobs FOR ALL TO app_user
  USING (owner_id = sunwriter.request_user_id())
  WITH CHECK (owner_id = sunwriter.request_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON sunwriter.export_jobs TO app_user;

-- La cola: el rescate tiene que encontrar trabajos de todas las cuentas. sunwriter_app lee SOLO las columnas de
-- la cola (nunca file, ni de qué libro es) y borra SOLO lo vencido. Tomar, convertir y guardar se hace con
-- app_user, dentro de la identidad del dueño.
CREATE POLICY queue_scan ON sunwriter.export_jobs FOR SELECT TO sunwriter_app USING (true);
CREATE POLICY purge_expired ON sunwriter.export_jobs FOR DELETE TO sunwriter_app USING (expires_at <= now());
GRANT SELECT (id, owner_id, status, attempts, created_at, started_at, finished_at, expires_at)
  ON sunwriter.export_jobs TO sunwriter_app;
GRANT DELETE ON sunwriter.export_jobs TO sunwriter_app;
