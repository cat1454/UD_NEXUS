interface ConflictDeclaration<Kind extends string> {
  readonly teamId?: string | null;
  readonly faculty?: string | null;
  readonly kind: Kind;
  readonly reason: string;
}

function normalize<Kind extends string>(declarations: readonly ConflictDeclaration<Kind>[]) {
  const byKey = new Map(
    declarations.map((declaration) => {
      const value = {
        teamId: declaration.teamId?.toLowerCase() ?? null,
        faculty: declaration.faculty?.trim() ?? null,
        kind: declaration.kind,
        reason: declaration.reason.trim(),
      };
      return [JSON.stringify(value), value] as const;
    }),
  );
  return {
    keys: new Set(byKey.keys()),
    declarations: [...byKey.values()],
  };
}

/**
 * API-109 compares declarations as sets: order/duplicates and null vs omitted scope
 * are not changes. Trim as the input schema does; preserve faculty and reason case
 * (do not infer faculty equivalence or match teams without an authoritative source).
 */
export function compareJudgeConflictDeclarations<Kind extends string>(
  previous: readonly ConflictDeclaration<string>[],
  next: readonly ConflictDeclaration<Kind>[],
) {
  const before = normalize(previous);
  const after = normalize(next);
  const changed =
    before.keys.size !== after.keys.size || [...after.keys].some((key) => !before.keys.has(key));

  return {
    conflicts: after.declarations,
    changed,
    // Removing the last faculty declaration also changes the BTC review context.
    facultyReviewChanged:
      changed &&
      [...before.declarations, ...after.declarations].some((conflict) => conflict.faculty !== null),
  };
}
