import { Fragment, type CSSProperties } from "react";
import { TypedHeading } from "./TypedHeading";
import { typingPlan } from "./typing";

// Un título que se escribe letra a letra. El texto entero va dos veces en el HTML: uno para los lectores de
// pantalla y otro, por letras, a la vista. Las letras ocupan su sitio desde el principio: nada se mueve.
export function TypedTitle({ level, id, className, text }: { level: 1 | 2; id: string; className: string; text: string }) {
  const { words, duration } = typingPlan(text);
  return (
    <TypedHeading level={level} id={id} className={className} duration={duration}>
      <span className="sr-only select-none">{text}</span>
      <span aria-hidden="true" className="typed-letters">
        {words.map((word, w) => (
          <Fragment key={w}>
            {w > 0 && " "}
            {word.map(({ char, at, hold }, i) => (
              <span key={i} className="typed-letter" style={{ "--at": `${at}ms`, "--hold": `${hold}ms` } as CSSProperties}>
                {char}
              </span>
            ))}
          </Fragment>
        ))}
      </span>
    </TypedHeading>
  );
}
