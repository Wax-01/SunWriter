/**
 * El nombre de un capítulo a la vista. Con la numeración de «solo número» se ve «1», y el lector de pantalla oye
 * «Capítulo 1».
 */
export function ChapterName({ shown, spoken }: { shown: string; spoken: string }) {
  if (shown === spoken) return shown;
  return (
    // `relative`: el texto oculto es `absolute` y suelto alargaría la página.
    <span className="relative">
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}
