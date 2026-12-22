export interface N11Rate {
  readonly numerator: number;
  readonly denominator: number;
  readonly value: number | null;
}

export interface N11UniversityRate extends N11Rate {
  readonly universityId: string;
  readonly universityName: string;
}

export interface N11DataQuality {
  readonly firstSubmitLegacyUnknown: number;
  readonly firstSubmitUnobservable: number;
  readonly dropTeamsExcludedMissingSource: number;
}

export interface N11MetricInput {
  readonly dropToTeam: { readonly numerator: number; readonly denominator: number };
  readonly firstSubmitValid: { readonly numerator: number; readonly denominator: number };
  readonly reports: { readonly reportCount: number; readonly messageCount: number };
  readonly universities: readonly Omit<N11UniversityRate, "value">[];
  readonly dataQuality: N11DataQuality;
}

export interface N11Metrics {
  readonly dropToTeamRate: N11Rate;
  readonly interSchoolRateByUniversity: readonly N11UniversityRate[];
  readonly firstSubmitValidRate: N11Rate;
  readonly reportsPer1000Messages: {
    readonly reportCount: number;
    readonly messageCount: number;
    readonly value: number | null;
  };
  readonly dataQuality: N11DataQuality;
}

export interface SetupCompetitionInput {
  readonly createdAt: Date;
  readonly status: string;
  readonly firstPublishedAt: Date | null;
}

export type CompetitionSetupDuration =
  | { readonly status: "MEASURED"; readonly valueHours: number }
  | { readonly status: "NOT_PUBLISHED" | "AUDIT_MISSING"; readonly valueHours: null };

export interface SystemSetupDuration {
  readonly meanHours: number | null;
  readonly sampleSize: number;
  readonly draftCount: number;
  readonly publishedAuditMissingCount: number;
}

export function calculateN11Metrics(input: N11MetricInput): N11Metrics {
  const rate = (numerator: number, denominator: number): N11Rate => ({
    numerator,
    denominator,
    value: denominator === 0 ? null : numerator / denominator,
  });
  return {
    dropToTeamRate: rate(input.dropToTeam.numerator, input.dropToTeam.denominator),
    interSchoolRateByUniversity: input.universities.map((item) => ({
      ...item,
      value: item.denominator === 0 ? null : item.numerator / item.denominator,
    })),
    firstSubmitValidRate: rate(
      input.firstSubmitValid.numerator,
      input.firstSubmitValid.denominator,
    ),
    reportsPer1000Messages: {
      reportCount: input.reports.reportCount,
      messageCount: input.reports.messageCount,
      value:
        input.reports.messageCount === 0
          ? null
          : (input.reports.reportCount / input.reports.messageCount) * 1000,
    },
    dataQuality: input.dataQuality,
  };
}

export function competitionSetupDuration(
  competition: SetupCompetitionInput,
): CompetitionSetupDuration {
  if (!competition.firstPublishedAt) {
    return competition.status === "DRAFT"
      ? { status: "NOT_PUBLISHED", valueHours: null }
      : { status: "AUDIT_MISSING", valueHours: null };
  }
  return {
    status: "MEASURED",
    valueHours:
      (competition.firstPublishedAt.getTime() - competition.createdAt.getTime()) / 3_600_000,
  };
}

export function systemSetupDuration(
  competitions: readonly SetupCompetitionInput[],
): SystemSetupDuration {
  const measured = competitions.flatMap((competition) =>
    competition.firstPublishedAt
      ? [(competition.firstPublishedAt.getTime() - competition.createdAt.getTime()) / 3_600_000]
      : [],
  );
  return {
    meanHours:
      measured.length === 0
        ? null
        : measured.reduce((sum, value) => sum + value, 0) / measured.length,
    sampleSize: measured.length,
    draftCount: competitions.filter((competition) => competition.status === "DRAFT").length,
    publishedAuditMissingCount: competitions.filter(
      (competition) => competition.status !== "DRAFT" && competition.firstPublishedAt === null,
    ).length,
  };
}
