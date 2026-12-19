/** Return the arithmetic mean at NUMERIC(4,2) precision using half-up rounding. */
export function calculateScoreAverage(values: readonly number[]): string {
  if (
    values.length < 3 ||
    values.length > 5 ||
    values.some((value) => !Number.isInteger(value) || value < 1 || value > 10)
  ) {
    throw new RangeError("A score average requires three to five integer values from 1 to 10.");
  }

  const sum = values.reduce((total, value) => total + value, 0);
  const cents = Math.floor((sum * 200 + values.length) / (2 * values.length));
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
