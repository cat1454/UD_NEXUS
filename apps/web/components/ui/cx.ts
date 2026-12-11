/** Ghép tên lớp CSS, bỏ giá trị rỗng/false. */
export function cx(...classes: ReadonlyArray<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}
