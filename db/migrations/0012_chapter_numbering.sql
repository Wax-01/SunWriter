-- 0012 — Numeración de capítulos, descripción y formato del título.
-- Ver docs/adr/0022-numeracion-y-formato-de-capitulos.md.
-- Se ejecuta con el rol dueño, en UNA transacción. No pierde datos: agrega columnas y marca los libros que ya
-- tienen capítulos para que sigan viéndose como hasta ahora.

------------------------------------------------------------------------------------------
-- (1) Columnas nuevas
------------------------------------------------------------------------------------------
-- chapter_numbering NULL: todavía no se eligió (se enseña como números arábigos).
-- title_font, title_size y title_align son el formato de los títulos de capítulo de todo el libro; NULL: se ven y se
-- exportan como hasta ahora.
ALTER TABLE sunwriter.projects
  ADD COLUMN chapter_numbering text CHECK (chapter_numbering IN ('arabic', 'roman', 'none')),
  ADD COLUMN ask_chapter_description boolean NOT NULL DEFAULT true,
  ADD COLUMN title_font text CHECK (title_font IN ('serif', 'literata', 'geist', 'sans')),
  ADD COLUMN title_size text CHECK (title_size IN ('small', 'normal', 'large', 'xlarge')),
  ADD COLUMN title_align text CHECK (title_align IN ('left', 'center', 'right'));

ALTER TABLE sunwriter.chapters
  ADD COLUMN description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  ADD COLUMN numbered boolean NOT NULL DEFAULT true;

-- La vista no toma columnas nuevas sola. Las nuevas van al final, así que se puede reemplazar sin perder permisos.
CREATE OR REPLACE VIEW sunwriter.live_chapters WITH (security_invoker = true) AS
  SELECT * FROM sunwriter.chapters WHERE deleted_at IS NULL;

------------------------------------------------------------------------------------------
-- (2) Los libros que ya tienen capítulos quedan con título propio
------------------------------------------------------------------------------------------
-- Con FORCE, un dueño que no es superusuario (Supabase) no vería ninguna fila. Se suspende solo dentro de esta
-- transacción y se repone enseguida; app_user sigue sujeto a RLS en todo momento.
ALTER TABLE sunwriter.projects NO FORCE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.chapters NO FORCE ROW LEVEL SECURITY;
-- Migrar no es editar: los libros conservan su fecha.
ALTER TABLE sunwriter.projects DISABLE TRIGGER projects_touch;

-- Cuentan también los capítulos que están en la papelera: al restaurarlos no deben aparecer numerados.
UPDATE sunwriter.projects p SET chapter_numbering = 'none'
WHERE EXISTS (SELECT 1 FROM sunwriter.chapters c WHERE c.project_id = p.id);

ALTER TABLE sunwriter.projects ENABLE TRIGGER projects_touch;
ALTER TABLE sunwriter.projects FORCE ROW LEVEL SECURITY;
ALTER TABLE sunwriter.chapters FORCE ROW LEVEL SECURITY;
