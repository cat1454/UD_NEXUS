/** Phiên bản lấy từ tên tệp ngẫu nhiên: thay ảnh thì đường dẫn đổi nên trình duyệt được phép nhớ lâu. */
export function fileVersion(fileKey: string): string {
  return (fileKey.split("/").at(-1) ?? "").slice(0, 8);
}
