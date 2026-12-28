import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { defaultLocale, hasLocale, locales } from "@/i18n/config";
import { loadDictionary } from "@/i18n/get-dictionary";

// Imagen para compartir el enlace, una por idioma, generada al construir. Colores de la mañana y la noche de la landing (landing.css).
const size = { width: 1200, height: 630 };

const file = (...path: string[]) => readFile(join(process.cwd(), "assets", ...path));
const condensed = file("fonts", "sofia-sans", "SofiaSansExtraCondensed-Bold.ttf");
const sans = file("fonts", "sofia-sans", "SofiaSans-Regular.ttf");
const mark = file("og", "sw.png");

const dictionaryFor = (lang: string) => loadDictionary(hasLocale(lang) ? lang : defaultLocale);

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateImageMetadata({ params }: { params: { lang: string } }) {
  const dict = await dictionaryFor((await params).lang);
  return [{ id: "og", alt: dict.landing.ogAlt, size, contentType: "image/png" }];
}

export default async function OpenGraphImage({ params }: { params: Promise<{ lang: string }> }) {
  const dict = await dictionaryFor((await params).lang);
  const markSrc = `data:image/png;base64,${(await mark).toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: "#ffffff", color: "#187a3c" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 24, width: 780, padding: 72 }}>
          <div style={{ fontFamily: "Sofia Condensed", fontSize: 44, textTransform: "uppercase", color: "#13231a" }}>
            {dict.common.appName}
          </div>
          <div style={{ fontFamily: "Sofia Condensed", fontSize: 84, lineHeight: 0.95, textTransform: "uppercase" }}>
            {dict.landing.morning.title}
          </div>
          <div style={{ fontFamily: "Sofia", fontSize: 30, color: "#34483b" }}>{dict.landing.morning.body}</div>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "center", background: "#0a0a0a" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse solo admite <img> */}
          <img src={markSrc} alt="" width={330} height={191} />
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Sofia Condensed", data: await condensed, weight: 700, style: "normal" },
        { name: "Sofia", data: await sans, weight: 400, style: "normal" },
      ],
    },
  );
}
