-- 0005 — Bloqueo optimista de fichas y plantillas (ver docs/adr/0004-fichas-y-plantillas.md).
-- Cada edición exige la versión que el cliente leyó; si otra la cambió antes, no se sobrescribe.
ALTER TABLE sunwriter.entities
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version >= 1);

ALTER TABLE sunwriter.entity_templates
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version >= 1);
