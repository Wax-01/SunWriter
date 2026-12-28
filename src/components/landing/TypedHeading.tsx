"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

type TypedHeadingProps = {
  level: 1 | 2;
  id: string;
  className: string;
  /** Lo que tarda en escribirse, en ms. */
  duration: number;
  children: ReactNode;
};

// La escritura es CSS (landing.css). Esto solo dice cuándo: el `h1` empieza solo desde el primer pintado; los
// `h2` esperan a que se llegue a ellos. Al terminar queda `done`, para que no vuelva a escribirse.
export function TypedHeading({ level, id, className, duration, children }: TypedHeadingProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const Tag = level === 1 ? "h1" : "h2";

  useLayoutEffect(() => {
    const element = heading.current;
    if (!element || element.dataset.typed === "done") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer: number | undefined;
    const done = () => (element.dataset.typed = "done");
    const finishLater = () => (timer = window.setTimeout(done, duration));

    if (level === 1) {
      finishLater();
      return () => window.clearTimeout(timer);
    }
    // Ya empezó antes (Next conserva la página oculta): no se repite.
    if (element.dataset.typed === "run" || !("IntersectionObserver" in window)) {
      done();
      return;
    }
    // Si el script llegó tan tarde que el título ya se había mostrado y está a la vista, no se borra.
    const letters = element.querySelector(".typed-letters");
    const box = element.getBoundingClientRect();
    const inView = box.top < window.innerHeight && box.bottom > 0;
    if (!element.dataset.typed && inView && letters && getComputedStyle(letters).visibility === "visible") {
      done();
      return;
    }
    element.dataset.typed = "waiting";
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        element.dataset.typed = "run";
        finishLater();
      },
      { threshold: 0.9 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [level, duration]);

  return (
    <Tag ref={heading} id={id} className={`${level === 1 ? "typed-now" : "typed-later"} ${className}`}>
      {children}
    </Tag>
  );
}
