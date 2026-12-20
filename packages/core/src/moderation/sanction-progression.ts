export const MODERATION_SANCTION_LEVELS = ["WARNING", "ANON_RESTRICT_7D", "ACCOUNT_LOCK"] as const;
export type ModerationSanctionLevel = (typeof MODERATION_SANCTION_LEVELS)[number];

/** Returns the next level in QT11's monotonic sanction ladder. The final level is a ceiling. */
export function nextModerationSanctionLevel(
  priorConfirmedViolations: number,
): ModerationSanctionLevel {
  if (!Number.isSafeInteger(priorConfirmedViolations) || priorConfirmedViolations < 0) {
    throw new RangeError("priorConfirmedViolations must be a non-negative safe integer");
  }
  if (priorConfirmedViolations === 0) return "WARNING";
  if (priorConfirmedViolations === 1) return "ANON_RESTRICT_7D";
  return "ACCOUNT_LOCK";
}
