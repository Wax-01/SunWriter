import { z } from "zod";
import { EXPORT_FORMATS, EXPORT_LOCALES } from "./format";

export const createExportSchema = z.object({
  format: z.enum(EXPORT_FORMATS),
  locale: z.enum(EXPORT_LOCALES),
  includeAuthor: z.boolean().default(false),
});
