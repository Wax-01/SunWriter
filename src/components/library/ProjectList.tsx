"use client";

import { useId, useRef, useState } from "react";
import { Rows, SquaresFour } from "@phosphor-icons/react/ssr";
import { translateApiError, type ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import { manuscriptApi, type Preferences } from "@/lib/manuscript/client";
import { FormMessage } from "../FormMessage";
import { ProjectRow, type LibraryDict, type LibraryProject } from "./ProjectRow";

type View = Preferences["projectsView"];

export type ProjectListDict = {
  listLabel: string;
  viewLabel: string;
  viewRows: string;
  viewCards: string;
  row: LibraryDict;
};

type Props = { lang: Locale; initialView: View; projects: LibraryProject[]; dict: ProjectListDict };

/** Los proyectos en filas o en recuadros. La vista elegida se guarda en la cuenta. */
export function ProjectList({ lang, initialView, projects, dict }: Props) {
  const [view, setView] = useState(initialView);
  const [error, setError] = useState<ApiError | null>(null);
  // Los guardados van en fila, para que en la cuenta quede el último elegido; solo su resultado se enseña.
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const turn = useRef(0);
  // Un grupo de radios por instancia: Next conserva páginas ocultas en el documento.
  const name = useId();

  function choose(next: View) {
    const mine = ++turn.current;
    setView(next);
    setError(null);
    saves.current = saves.current.then(async () => {
      const result = await manuscriptApi.updatePreferences({ projectsView: next });
      if (mine === turn.current && !result.ok) setError(result.error);
    });
  }

  const options: { value: View; label: string; Icon: typeof Rows }[] = [
    { value: "rows", label: dict.viewRows, Icon: Rows },
    { value: "cards", label: dict.viewCards, Icon: SquaresFour },
  ];

  return (
    <div className="flex flex-col gap-3">
      <fieldset className="flex min-w-0 justify-end">
        <legend className="sr-only">{dict.viewLabel}</legend>
        <div className="flex rounded-control border border-border bg-sheet">
          {options.map(({ value, label, Icon }) => (
            <label
              key={value}
              className="relative inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 px-3 text-sm transition-colors duration-(--duration-state) ease-(--ease-state) first:rounded-l-[0.3rem] last:rounded-r-[0.3rem] hover:bg-surface has-checked:bg-accent has-checked:text-on-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
            >
              <input
                type="radio"
                name={name}
                value={value}
                checked={view === value}
                onChange={() => choose(value)}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
              />
              <Icon aria-hidden="true" size={18} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <FormMessage>{error && <p>{translateApiError(dict.row.errors, error).message}</p>}</FormMessage>
      <ul
        aria-label={dict.listLabel}
        className={
          view === "cards"
            ? "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
            : "divide-y divide-divider rounded-sheet border border-divider bg-sheet"
        }
      >
        {projects.map((project) => (
          <ProjectRow key={project.id} lang={lang} view={view} project={project} dict={dict.row} />
        ))}
      </ul>
    </div>
  );
}
