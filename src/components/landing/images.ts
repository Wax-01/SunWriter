// Las imágenes de la landing, en un solo sitio. Para cambiar una se reemplaza su archivo en public/landing/.
// Se importan, en vez de escribir su ruta: así las medidas salen del archivo y la URL cambia con el contenido. Con la
// ruta fija, `next/image` y los navegadores seguían sirviendo la captura anterior.
import cardsEn from "../../../public/landing/cards-en.webp";
import cardsEnDark from "../../../public/landing/cards-en-dark.webp";
import cardsEs from "../../../public/landing/cards-es.webp";
import cardsEsDark from "../../../public/landing/cards-es-dark.webp";
import editorEn from "../../../public/landing/editor-en.webp";
import editorEnDark from "../../../public/landing/editor-en-dark.webp";
import editorEs from "../../../public/landing/editor-es.webp";
import editorEsDark from "../../../public/landing/editor-es-dark.webp";
import mark from "../../../public/landing/sw.webp";

export const landingImages = {
  /** «SW», provisional hasta que haya logo. Con transparencia. */
  mark,
  /** El editor con la estructura, la hoja y el panel de fichas, con el tema claro y con el oscuro. */
  editor: { es: { light: editorEs, dark: editorEsDark }, en: { light: editorEn, dark: editorEnDark } },
  /** Una ficha abierta con las escenas donde aparece, y sus menciones resaltadas. */
  cards: { es: { light: cardsEs, dark: cardsEsDark }, en: { light: cardsEn, dark: cardsEnDark } },
};
