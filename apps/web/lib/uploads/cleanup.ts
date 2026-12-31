import { createHash } from "node:crypto";

/** Xóa tệp cũ sau khi CSDL đã đổi: thử lại vài lần, hỏng thì ghi log chứ không làm hỏng thao tác. */
export async function bestEffortDelete(
  deleteObject: (key: string) => Promise<void>,
  key: string,
  ownerId: string,
  operationId: string,
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await deleteObject(key);
      return;
    } catch {
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
  const keyDigest = createHash("sha256").update(key).digest("hex").slice(0, 12);
  console.error(`[${operationId}] uploaded file cleanup failed after retries`, {
    ownerId,
    objectKeySha256Prefix: keyDigest,
  });
}
