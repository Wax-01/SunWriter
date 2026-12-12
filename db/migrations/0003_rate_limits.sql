-- 0003 — Límite de intentos (login, registro, segundo factor).
-- Contador por ventana fija: una fila por (clave, inicio de ventana). El incremento es un UPSERT
-- atómico, así que varias instancias serverless comparten el mismo contador sin carreras.
-- La clave es un SHA-256 (de "login:ip+email:<ip>:<email>", etc.): la tabla no guarda emails ni IPs en claro.
CREATE TABLE sunwriter.rate_limits (
  key          text NOT NULL,
  window_start timestamptz NOT NULL,
  hits         integer NOT NULL DEFAULT 1 CHECK (hits > 0),
  PRIMARY KEY (key, window_start)
);
CREATE INDEX rate_limits_window_idx ON sunwriter.rate_limits (window_start); -- para la limpieza

ALTER TABLE sunwriter.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.rate_limits FORCE ROW LEVEL SECURITY;
CREATE POLICY auth_service ON sunwriter.rate_limits FOR ALL TO sunwriter_app USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON sunwriter.rate_limits TO sunwriter_app;
