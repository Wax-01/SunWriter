// Copiar al portapapeles y descargar un texto como archivo, sin salir del navegador.

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false; // sin permiso o sin HTTPS
  }
}

export function downloadText(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  // La descarga empieza después del clic: se libera un poco más tarde.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
