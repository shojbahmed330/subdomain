/** Joins class names, dropping falsy entries. Keeps conditional styling readable. */
export function cn(...values: ReadonlyArray<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}
