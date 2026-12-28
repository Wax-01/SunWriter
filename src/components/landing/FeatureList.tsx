"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { FeatureRow, FeatureTitle, featureHandleClasses, featureMainClasses } from "./FeatureRow";
import { featureIds } from "./features";

export type FeatureListProps = {
  lang: Locale;
  dict: Dictionary["landing"]["afternoon"];
  demo: Dictionary["demo"];
  errors: Dictionary["errors"];
};

// La lista tal como llega del servidor. Sin JavaScript se ven las explicaciones; con él, las filas ya miden lo que
// medirán, y el código para arrastrarlas y abrirlas se descarga al acercarse.
export function FeatureList(props: FeatureListProps) {
  const [Sorter, setSorter] = useState<ComponentType<FeatureListProps> | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let alive = true;
    let started = false;
    let observer: IntersectionObserver | undefined;
    const stop = () => {
      observer?.disconnect();
      window.removeEventListener("keydown", onKey);
    };
    const load = () => {
      if (started) return;
      started = true;
      stop();
      import("./FeatureSorter").then(
        (module) => alive && setSorter(() => module.FeatureSorter),
        () => alive && setFailed(true),
      );
    };
    // Con el tabulador se puede saltar la sección sin llegar a verla.
    const onKey = (event: KeyboardEvent) => event.key === "Tab" && load();

    if ("IntersectionObserver" in window) {
      observer = new IntersectionObserver(([entry]) => entry.isIntersecting && load(), { rootMargin: "100px 0px" });
      observer.observe(element);
      window.addEventListener("keydown", onKey);
    } else load();

    return () => {
      alive = false;
      stop();
    };
  }, []);

  const { dict } = props;
  return (
    <div ref={box} data-failed={failed || undefined}>
      {Sorter ? (
        <Sorter {...props} />
      ) : (
        <>
          {/* Si el código de la lista no se descarga no se puede abrir ni arrastrar: la ayuda sobra. */}
          {!failed && <p className="feature-hint mb-3 text-base text-text-muted">{dict.hint}</p>}
          <ul className="divide-y divide-border border-y border-border text-lg">
            {featureIds.map((id) => (
              <li key={id}>
                <FeatureRow
                  handle={<span aria-hidden="true" className={featureHandleClasses} />}
                  main={
                    <span className={featureMainClasses}>
                      <FeatureTitle title={dict.items[id].title} soon={id === "outline" ? dict.comingSoon : undefined} />
                      <span aria-hidden="true" className="feature-handle w-5 shrink-0" />
                    </span>
                  }
                >
                  <p className="feature-static-body pb-3 pl-12 text-base">{dict.items[id].body}</p>
                </FeatureRow>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
