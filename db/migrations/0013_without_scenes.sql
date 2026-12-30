-- 0013 — Escribir sin escenas y numeración de «solo número».
-- Ver docs/adr/0023-escribir-sin-escenas.md.
-- Se ejecuta con el rol dueño, en UNA transacción. No pierde datos: agrega una columna (los libros que ya existen
-- quedan «con escenas»), rehace el disparador de fechas de las escenas y admite dos numeraciones más.

ALTER TABLE sunwriter.projects ADD COLUMN without_scenes boolean NOT NULL DEFAULT false;

------------------------------------------------------------------------------------------
-- Fecha de las escenas
------------------------------------------------------------------------------------------
-- Conserva la condición de la 0009 (renombrar una ficha no es editar) y añade una excepción: la transacción que
-- pone títulos al volver a «con escenas» activa app.keep_scene_dates con set_config(..., true). Si no, el libro
-- dejaría de abrirse por la última escena editada.
DROP TRIGGER scenes_touch ON sunwriter.scenes;
CREATE TRIGGER scenes_touch BEFORE UPDATE ON sunwriter.scenes
  FOR EACH ROW WHEN (
    NOT (NEW.content_text IS DISTINCT FROM OLD.content_text AND NEW.version = OLD.version)
    AND current_setting('app.keep_scene_dates', true) IS DISTINCT FROM 'on'
  )
  EXECUTE FUNCTION sunwriter.touch_updated_at();

------------------------------------------------------------------------------------------
-- Numeración de capítulos: solo el número (ADR 0022)
------------------------------------------------------------------------------------------
-- Se amplían los valores admitidos; ninguna fila cambia.
ALTER TABLE sunwriter.projects
  DROP CONSTRAINT projects_chapter_numbering_check,
  ADD CONSTRAINT projects_chapter_numbering_check
    CHECK (chapter_numbering IN ('arabic', 'roman', 'arabic_plain', 'roman_plain', 'none'));
