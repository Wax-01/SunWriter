"use client";

import { useEffect, useRef } from "react";

// La luz de la noche se enciende una vez, al llegar a ella. Sin JavaScript, sin IntersectionObserver o con
// movimiento reducido no se toca: ya está encendida.
export function NightLight({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = box.current;
    if (!element || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) {
          element.dataset.lit = "false";
          return;
        }
        if (element.dataset.lit === "false") element.dataset.lit = "true";
        observer.disconnect();
      },
      { threshold: 0.6 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      delete element.dataset.lit;
    };
  }, []);

  return (
    <div ref={box} className="night-light">
      {children}
    </div>
  );
}
