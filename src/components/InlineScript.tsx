"use client";

// Script en línea que corre antes del primer pintado (ver preventing-flash-before-hydration.md).
// En el cliente se vuelve inerte (`text/plain`) para que React no avise de un <script> al renderizar.
export function InlineScript({ code }: { code: string }) {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: code }}
    />
  );
}
