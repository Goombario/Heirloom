/**
 * A `.zip` backup chosen on the recovery screen (#294), handed to the import
 * page once the stuck storage has been cleared, so it isn't picked twice. Held
 * in memory only: a reload drops it.
 */
let handed: File | null = null;

export function handOffImport(file: File): void {
  handed = file;
}

/** The handed file, if any; it stays until `clearHandedImport`. */
export function peekHandedImport(): File | null {
  return handed;
}

export function clearHandedImport(): void {
  handed = null;
}
