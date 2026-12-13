-- 0004 — Orden de los libros dentro de una saga: coherencia y unicidad garantizadas por la BD.
-- Ver docs/adr/0005-sagas.md.
--
-- Postgres ejecuta los triggers BEFORE UPDATE de una tabla en orden ALFABÉTICO de nombre:
--   projects_series_clear_position  ->  projects_touch (0001)  ->  projects_untouch_series_only
-- Renombrar cualquiera de ellos puede romper ese orden.

-- (1) Un libro que sale de su saga pierde la posición. Cubre sobre todo el borrado de la saga: la FK
-- usa ON DELETE SET NULL (series_id), que no toca series_position.
CREATE FUNCTION sunwriter.clear_series_position() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.series_id IS NULL THEN
    NEW.series_position := NULL;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER projects_series_clear_position
  BEFORE UPDATE ON sunwriter.projects
  FOR EACH ROW EXECUTE FUNCTION sunwriter.clear_series_position();

-- (2) Meter, sacar u ordenar un libro en una saga no es escribir en él: no debe subirlo en "recientes".
-- Va DESPUÉS de projects_touch (que pone updated_at = now()) y repone el valor anterior, pero solo si
-- cambió la saga o la posición y ninguna otra columna. Así touchProject (solo updated_at) sigue igual.
CREATE FUNCTION sunwriter.untouch_series_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  ignored CONSTANT text[] := ARRAY['series_id', 'series_position', 'updated_at'];
BEGIN
  IF (NEW.series_id IS DISTINCT FROM OLD.series_id OR NEW.series_position IS DISTINCT FROM OLD.series_position)
     AND to_jsonb(NEW) - ignored = to_jsonb(OLD) - ignored THEN
    NEW.updated_at := OLD.updated_at;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER projects_untouch_series_only
  BEFORE UPDATE ON sunwriter.projects
  FOR EACH ROW EXECUTE FUNCTION sunwriter.untouch_series_only();

-- (3) Limpieza de posiciones huérfanas antes de exigir coherencia.
UPDATE sunwriter.projects SET series_position = NULL WHERE series_id IS NULL AND series_position IS NOT NULL;

-- (4) Posición si y solo si hay saga.
ALTER TABLE sunwriter.projects
  ADD CONSTRAINT projects_series_position_check CHECK ((series_id IS NULL) = (series_position IS NULL));

-- (5) Sin posiciones repetidas en una saga (red de seguridad; el servicio reintenta ante un choque).
-- Los libros sueltos (NULL, NULL) no chocan entre sí.
ALTER TABLE sunwriter.projects
  ADD CONSTRAINT projects_series_id_position_key UNIQUE (series_id, series_position);
