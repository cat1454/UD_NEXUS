// Chạy trên trình duyệt: thu nhỏ ảnh chụp trước khi tải lên. Ảnh được vẽ lại nên không còn vị trí GPS và
// thông tin máy ảnh, và ảnh chụp dọc vẫn đúng chiều.
export const MAX_PHOTO_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_PHOTO_EDGE_PX = 2000;
const JPEG_QUALITY = 0.85;

export class PhotoInputError extends Error {}

/** Kích thước sau khi thu cạnh dài về giới hạn; ảnh nhỏ giữ nguyên. */
export function fitPhoto(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_PHOTO_EDGE_PX / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export async function shrinkPhoto(file: File): Promise<File> {
  if (file.size > MAX_PHOTO_INPUT_BYTES) throw new PhotoInputError("Ảnh gốc tối đa 25 MB.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new PhotoInputError("Không đọc được ảnh này. Hãy chọn ảnh PNG, JPEG hoặc WebP khác.");
  }
  try {
    const canvas = document.createElement("canvas");
    Object.assign(canvas, fitPhoto(bitmap.width, bitmap.height));
    const context = canvas.getContext("2d");
    if (context === null) throw new PhotoInputError("Trình duyệt không xử lý được ảnh này.");
    // JPEG không có nền trong suốt: thiếu nền trắng thì vùng trong suốt thành đen.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    if (blob === null) throw new PhotoInputError("Trình duyệt không xử lý được ảnh này.");
    return new File([blob], "anh-doi.jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
