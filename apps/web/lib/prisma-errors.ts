/** Mã Prisma trả về khi vi phạm ràng buộc duy nhất của CSDL. */
const UNIQUE_VIOLATION = "P2002";

/** Nhận diện theo `code` thay vì `instanceof` để không phụ thuộc lớp lỗi của Prisma Client. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === UNIQUE_VIOLATION
  );
}
