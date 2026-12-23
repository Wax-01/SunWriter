import { z } from "zod";
import { DEMO_LOCALES } from "./sample-content";

export const createDemoSchema = z.object({ locale: z.enum(DEMO_LOCALES) });
