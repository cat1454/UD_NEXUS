export function isCriterionScore(value: number | undefined): value is number {
  return value !== undefined && value >= 1 && value <= 10 && Number.isInteger(value * 10);
}

/** Return the arithmetic mean at NUMERIC(4,2) precision using half-up rounding. */
export function calculateScoreAverage(values: readonly number[]): string {
  if (values.length < 3 || values.length > 5 || values.some((value) => !isCriterionScore(value))) {
    throw new RangeError("A score average requires three to five values from 1 to 10 in tenths.");
  }

  const sum = values.reduce((total, value) => total + value * 10, 0);
  const cents = Math.floor((sum * 20 + values.length) / (2 * values.length));
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
