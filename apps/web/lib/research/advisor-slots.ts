// Suất hướng dẫn còn lại của giảng viên so với số sinh viên đã nhận qua đề tài gợi ý (ADR-58).
import { RESEARCH_ADVISING_STATUSES } from "@ud-nexus/core/research";
import type { PrismaClient } from "@ud-nexus/db";

export interface AdvisorSlots {
  /** Số đề tài đang tính vào giới hạn. */
  readonly advising: number;
  readonly max: number;
  /** Sinh viên đã nhận qua đề tài gợi ý nhưng giảng viên chưa xác nhận thuyết minh, nên chưa tính suất. */
  readonly accepted: number;
}

export async function loadAdvisorSlots(
  prisma: PrismaClient,
  advisorId: string,
  max: number,
): Promise<AdvisorSlots> {
  const [advising, accepted] = await Promise.all([
    prisma.researchProject.count({
      where: { advisorId, status: { in: [...RESEARCH_ADVISING_STATUSES] } },
    }),
    prisma.researchProject.count({
      where: {
        advisorId,
        status: { in: ["DRAFT", "AWAITING_ADVISOR"] },
        topicApplication: { is: { status: "ACCEPTED" } },
      },
    }),
  ]);
  return { advising, max, accepted };
}

export function slotsLeft({ advising, max }: AdvisorSlots): number {
  return Math.max(max - advising, 0);
}

/** Báo cho chủ nhiệm bản nháp; không nêu số cụ thể của giảng viên. */
export function advisorCapacity(slots: AdvisorSlots): "FULL" | "CROWDED" | null {
  const left = slotsLeft(slots);
  if (left === 0) return "FULL";
  return slots.accepted > left ? "CROWDED" : null;
}

/** Câu báo khi giảng viên đã hết suất hướng dẫn; null khi còn suất. */
export function advisorFullText(slots: AdvisorSlots): string | null {
  if (slotsLeft(slots) > 0) return null;
  return `Bạn đã hướng dẫn đủ ${slots.advising}/${slots.max} đề tài. Chờ một đề tài nghiệm thu xong rồi nhận thêm.`;
}

/** Câu cho giảng viên về số sinh viên đã nhận; rỗng khi chưa nhận ai. */
export function acceptedStudentsText(slots: AdvisorSlots): string {
  if (slots.accepted === 0) return "";
  const left = slotsLeft(slots);
  const summary = `Bạn đã nhận ${slots.accepted} sinh viên qua đề tài gợi ý và còn ${left} suất hướng dẫn.`;
  return slots.accepted > left
    ? `${summary} Bạn chỉ xác nhận được thuyết minh của ${left} người, hãy báo sớm cho những người còn lại.`
    : summary;
}
