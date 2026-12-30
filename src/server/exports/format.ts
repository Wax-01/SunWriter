// Formato del manuscrito y textos fijos del archivo (ADR 0011). Todo lo que se quiera ajustar tras hablar con
// escritoras está aquí; los conversores solo lo aplican.

import { DEFAULT_SEPARATOR } from "../../lib/editor/separator";

export const EXPORT_FORMATS = ["docx", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_LOCALES = ["es", "en"] as const;
export type ExportLocale = (typeof EXPORT_LOCALES)[number];

export const CONTENT_TYPES: Record<ExportFormat, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

/** Medidas en puntos (1 cm = 28,35 pt). Word usa twips: 20 por punto. */
export const LAYOUT = {
  /** A4. */
  pageWidth: 595.3,
  pageHeight: 841.9,
  /** 2,54 cm. */
  margin: 72,
  fontSize: 12,
  /** Interlineado doble. */
  lineSpacing: 2,
  /** 1,27 cm. */
  indent: 36,
  /** Distancia desde arriba a la que empieza el título en la portada. */
  coverOffset: 200,
  /** Fuente que pide el DOCX (no se incrusta). El PDF usa Liberation Serif, con las mismas medidas. */
  docxFont: "Times New Roman",
} as const;

/** El separador de quien no eligió otro, y el del PDF cuando su letra no tiene algún símbolo del elegido. */
export const SCENE_SEPARATOR = DEFAULT_SEPARATOR;

/** Tamaños del título de capítulo elegido, en puntos; sin elegir va a `LAYOUT.fontSize`. */
export const TITLE_SIZES = { small: 14, normal: 16, large: 20, xlarge: 24 } as const;

export const TEXTS: Record<ExportLocale, { chapter: (n: number) => string; numbered: string; fileName: string }> = {
  es: { chapter: (n) => `Capítulo ${n}`, numbered: "Capítulo {n}", fileName: "manuscrito" },
  en: { chapter: (n) => `Chapter ${n}`, numbered: "Chapter {n}", fileName: "manuscript" },
};
