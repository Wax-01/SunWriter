// Lo que se escribe en el segundo paso y el archivo con los códigos de respaldo.

/** Un código de la app: se admiten los espacios con los que algunas apps lo muestran. null si no son 6 dígitos. */
export function parseTotpCode(input: string): string | null {
  const code = input.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

/** Un código de respaldo, escrito como sea, en la forma `XXXX-XXXX`. null si no tiene 8 letras o números. */
export function parseBackupCode(input: string): string | null {
  const raw = input.replace(/[\s-]/g, "").toUpperCase();
  return /^[A-Z0-9]{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4)}` : null;
}

/** El `.txt` que se descarga: un título, la cuenta y un código por línea. */
export function backupCodesText(codes: readonly string[], title: string, email: string): string {
  return [title, email, "", ...codes, ""].join("\r\n");
}
