// Registro de vistas: cada una en su archivo. Todas reciben la escaleta ya cargada y pueden pedir que se relea.
import type { ComponentType } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { BookOutline } from "@/lib/outline/client";
import { ListView } from "./ListView";
import type { OutlineViewId } from "./view-ids";

export type OutlineDict = Pick<Dictionary, "outline" | "entities" | "editor" | "errors" | "leave">;

export type OutlineViewProps = {
  lang: Locale;
  outline: BookOutline;
  /** Vuelve a pedir la escaleta; lo que se ve se conserva mientras llega. */
  reload: () => Promise<void>;
  dict: OutlineDict;
};

export const OUTLINE_VIEW_COMPONENTS: Record<OutlineViewId, ComponentType<OutlineViewProps>> = { list: ListView };
