import { ApiError } from "@ud-nexus/core/api";

const MIN_CRITERIA = 3;
const MAX_CRITERIA = 5;

export interface PublishConfiguration {
  readonly roundCount: number;
  readonly criterionCount: number;
  readonly minTeamSize: number;
  readonly maxTeamSize: number;
  readonly minUniversities: number;
  readonly dropPrompt: string | null;
  readonly scheduledSessionCount: number;
  /** Thể lệ không tải bù hay thay được sau phát hành nên phải có trước. */
  readonly hasRulesFile: boolean;
}

/** Các mục còn thiếu hoặc chưa đúng trước khi phát hành (API-85); rỗng là đủ điều kiện. */
export function missingPublishRequirements(config: PublishConfiguration): readonly string[] {
  const isTeamSizeValid = config.minTeamSize >= 1 && config.maxTeamSize >= config.minTeamSize;
  const checks: readonly (readonly [ok: boolean, label: string])[] = [
    [config.roundCount >= 1, "ít nhất một vòng thi"],
    [
      config.criterionCount >= MIN_CRITERIA && config.criterionCount <= MAX_CRITERIA,
      `từ ${MIN_CRITERIA} đến ${MAX_CRITERIA} tiêu chí chấm (đang có ${config.criterionCount})`,
    ],
    [isTeamSizeValid, "quy mô đội hợp lệ"],
    [
      config.minUniversities >= 1 && config.minUniversities <= config.maxTeamSize,
      "số trường tối thiểu từ 1 đến quy mô đội tối đa",
    ],
    [(config.dropPrompt ?? "").trim() !== "", "đề bài tình huống của Phiên ghép đội"],
    [
      config.scheduledSessionCount >= 1,
      "ít nhất một Phiên ghép đội chính trước hạn nộp bài vòng 1",
    ],
    [config.hasRulesFile, "tệp PDF thể lệ"],
  ];
  return checks.filter(([ok]) => !ok).map(([, label]) => label);
}

export function assertPublishRequirements(config: PublishConfiguration): void {
  const missing = missingPublishRequirements(config);
  if (missing.length === 0) return;
  throw new ApiError("CONFLICT", {
    message: "Cuộc thi chưa đủ điều kiện phát hành.",
    hint: `Còn thiếu: ${missing.join("; ")}.`,
    details: { missing },
  });
}
