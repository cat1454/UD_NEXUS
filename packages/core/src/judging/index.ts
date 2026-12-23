export {
  decideDuePublish,
  decidePublishRequest,
  type DuePublishDecision,
  type DuePublishState,
  type PublishDecision,
  type PublishRequestState,
} from "./results-publish";
export {
  COMPETITION_RESULT_MEDALS,
  COMPETITION_RESULT_OUTCOMES,
  COMPETITION_RESULT_POST_CHOICES,
  COMPETITION_RESULT_STATUSES,
  transitionCompetitionResult,
  type CompetitionResultMedal,
  type CompetitionResultOutcome,
  type CompetitionResultPostChoice,
  type CompetitionResultStatus,
  type CompetitionResultTransitionInput,
} from "./result-state-machine";
export { compareJudgeConflictDeclarations } from "./conflict-declaration";
export { calculateScoreAverage } from "./scoring";
export { rankTeams, resolveRankedTies, type TieDecision } from "./ranking";
export { canStageRoundResults } from "./result-stage-state";
export {
  countEligibleAssignedJudges,
  hasMinimumEligibleJudges,
  judgeAssignmentEligibility,
  type JudgeAssignmentEligibility,
  type JudgeAssignmentEligibilityInput,
  type JudgeAssignmentEligibilityStatus,
  type JudgeEligibilityAssignment,
} from "./assignment-eligibility";
export { RANKED_AWARD_TITLES, rankedAwardFromTitle } from "./award";
export { selectionExceptions, validateCouncilSelection } from "./council";
export { buildCertificateEvent, CERTIFICATE_RENDER } from "./certificate";
