import type { Worker } from '../types';

/**
 * Normalizes a Spanish/Latin full name by removing accents and punctuation,
 * returning uppercase alphabetic tokens.
 */
export function tokenizeWorkerName(fullName: string): string[] {
  return fullName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Extracts 2 initials from a worker's full name:
 * - First name initial + First surname initial.
 * - For 2 tokens ("ÁNGEL VARANIS") -> "AV"
 * - For 3 tokens ("CARLOS PÉREZ GÓMEZ" / "JUAN CARLOS PÉREZ") -> tokens[0][0] + tokens[1][0]
 * - For 4+ tokens ("JUAN CARLOS PÉREZ GÓMEZ") -> tokens[0][0] + tokens[2][0] (1st name + 1st surname)
 * - For 1 token ("CARLOS") -> "CA" (or padded with X)
 */
export function extractWorkerInitials(fullName: string): string {
  const tokens = tokenizeWorkerName(fullName);
  if (tokens.length === 0) return 'XX';
  if (tokens.length === 1) {
    const first = tokens[0][0] || 'X';
    const second = tokens[0][1] || 'X';
    return `${first}${second}`;
  }
  const firstInitial = tokens[0][0] || 'X';
  const surnameToken = tokens.length >= 4 ? tokens[2] : tokens[1];
  const surnameInitial = surnameToken[0] || tokens[0][1] || 'X';
  return `${firstInitial}${surnameInitial}`;
}

/**
 * Formats an immutable MOVELPRO worker code: MP-XX-0001
 */
export function formatWorkerCode(initials: string, seq: number): string {
  const cleanInitials = initials
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 2)
    .padEnd(2, 'X');
  const safeSeq = Math.max(1, Math.floor(Number.isFinite(seq) ? seq : 1));
  return `MP-${cleanInitials}-${String(safeSeq).padStart(4, '0')}`;
}

/**
 * Builds the full worker code from a worker's full name and sequence number.
 */
export function buildAutoWorkerCode(fullName: string, seq: number): string {
  return formatWorkerCode(extractWorkerInitials(fullName), seq);
}

/**
 * Extracts the numeric sequence from an existing MP-XX-NNNN worker code.
 */
export function extractMpSequenceNumber(code: string | undefined): number {
  if (!code) return 0;
  const match = /^MP-[A-Z]{2}-(\d+)$/i.exec(code.trim());
  return match ? Number(match[1]) || 0 : 0;
}

/**
 * Computes the highest existing sequence among MP-XX-NNNN worker records.
 */
export function computeMaxExistingWorkerSeq(workers: Pick<Worker, 'code'>[]): number {
  let maxSeq = 0;
  for (const w of workers) {
    const num = extractMpSequenceNumber(w.code);
    if (num > maxSeq) maxSeq = num;
  }
  return maxSeq;
}
