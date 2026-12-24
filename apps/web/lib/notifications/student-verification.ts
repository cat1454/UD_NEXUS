// Ghi thông báo kết quả xét hồ sơ sinh viên, dùng chung cho Quản trị viên và Ban tổ chức.
import {
  buildStudentVerificationDecidedEvent,
  type StudentVerificationDecidedInput,
} from "@ud-nexus/core";
import { enqueueEvent, type Prisma } from "@ud-nexus/db";

export interface StudentVerificationNotice extends StudentVerificationDecidedInput {
  readonly correlationId: string;
}

/** Chạy trong cùng giao dịch với quyết định: ghi thông báo lỗi thì quyết định cũng rollback. */
export type StudentVerificationNotifier = (
  tx: Prisma.TransactionClient,
  notice: StudentVerificationNotice,
) => Promise<void>;

export const notifyStudentVerification: StudentVerificationNotifier = async (tx, notice) => {
  await enqueueEvent(tx, {
    ...buildStudentVerificationDecidedEvent(notice),
    correlationId: notice.correlationId,
  });
};
