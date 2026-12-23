/** Đủ cho mọi câu lệnh cố định của một tiến trình; mỗi kết nối PostgreSQL giữ tối đa chừng này kế hoạch. */
export const MAX_PREPARED_STATEMENTS = 200;

/**
 * Đặt tên cho câu lệnh để PostgreSQL chuẩn bị một lần trên mỗi kết nối rồi dùng lại kế hoạch. Các truy
 * vấn JOIN của phòng thảo luận tốn thời gian lập kế hoạch gấp nhiều lần thời gian chạy.
 *
 * `IN (...)` của Prisma đổi nội dung theo số phần tử, nên quá {@link MAX_PREPARED_STATEMENTS} câu khác
 * nhau thì trả chuỗi rỗng (`pg` chạy câu đó không chuẩn bị) thay vì để bộ nhớ PostgreSQL tăng mãi.
 */
export function createStatementNamer(
  max: number = MAX_PREPARED_STATEMENTS,
): (query: { readonly sql: string }) => string {
  const names = new Map<string, string>();
  return ({ sql }) => {
    const known = names.get(sql);
    if (known !== undefined) return known;
    if (names.size >= max) return "";
    const name = `ud_${names.size + 1}`;
    names.set(sql, name);
    return name;
  };
}
