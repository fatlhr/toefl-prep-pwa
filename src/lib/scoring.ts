/**
 * Konversi rasio benar (0..1) atau skor 0..5 ke skala band TOEFL iBT 2026 (1.0 - 6.0, kelipatan 0.5).
 */
export function ratioToBand(ratio: number): number {
  const clamped = Math.max(0, Math.min(1, ratio));
  const raw = 1 + clamped * 5;
  return Math.round(raw * 2) / 2;
}

export function fiveScaleToBand(score0to5: number): number {
  return ratioToBand(score0to5 / 5);
}

export function roundHalf(val: number): number {
  return Math.round(val * 2) / 2;
}
