// Máquina de estados del 2FA (Process Manager). Portado de github.com/Wax-01/MFA (mfa_state.py).
//
//  NOT_ENROLLED ──enroll──▶ PENDING_VERIFICATION ──primer código válido──▶ ACTIVE
//                                │  ▲                                        │
//                                └──┘ QR nuevo si nunca se escaneó            │
//  NOT_ENROLLED ◀────────────────────────── disable (2FA es opcional) ───────┘
//
// Un QR generado y nunca escaneado no bloquea al usuario: el login solo exige el segundo factor en ACTIVE.
// Diferencia con MFA: allí el 2FA era obligatorio; aquí el usuario puede desactivarlo (con reautenticación).

export const MfaStatus = {
  NOT_ENROLLED: "NOT_ENROLLED", // virtual: no existe fila en mfa_configs
  PENDING_VERIFICATION: "PENDING_VERIFICATION",
  ACTIVE: "ACTIVE",
} as const;
export type MfaStatus = (typeof MfaStatus)[keyof typeof MfaStatus];

const TRANSITIONS: Record<MfaStatus, readonly MfaStatus[]> = {
  NOT_ENROLLED: ["PENDING_VERIFICATION"],
  PENDING_VERIFICATION: ["PENDING_VERIFICATION", "ACTIVE", "NOT_ENROLLED"],
  ACTIVE: ["NOT_ENROLLED"], // un ACTIVE nunca se re-aprovisiona directamente: primero se desactiva
};

export class MfaStateError extends Error {}

export function ensureTransition(from: MfaStatus, to: MfaStatus): void {
  if (!TRANSITIONS[from].includes(to)) throw new MfaStateError(`Transición de 2FA inválida: ${from} -> ${to}`);
}

export const requiresSecondFactor = (status: MfaStatus) => status === MfaStatus.ACTIVE;
