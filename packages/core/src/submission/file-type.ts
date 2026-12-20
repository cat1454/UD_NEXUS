const FILE_MIME_TYPES = {
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
} as const;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const SUBMISSION_FILE_MAX_BYTES = 20 * 1024 * 1024;

export function detectSubmissionFileType(name: string, declaredMime: string, bytes: Uint8Array) {
  const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (!name.includes(".") || !Object.hasOwn(FILE_MIME_TYPES, extension)) return undefined;

  const mime = FILE_MIME_TYPES[extension as keyof typeof FILE_MIME_TYPES];
  if (declaredMime && declaredMime !== mime && declaredMime !== "application/octet-stream") {
    return undefined;
  }

  switch (mime) {
    case FILE_MIME_TYPES.pdf:
      return /^%PDF-[12]\.\d[\r\n]/.test(String.fromCharCode(...bytes.subarray(0, 9)))
        ? mime
        : undefined;
    case FILE_MIME_TYPES.png:
      return startsWith(bytes, PNG_SIGNATURE) ? mime : undefined;
    case FILE_MIME_TYPES.jpg:
      return startsWith(bytes, [0xff, 0xd8, 0xff]) ? mime : undefined;
    case FILE_MIME_TYPES.pptx:
      return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ? mime : undefined;
  }
}

function startsWith(bytes: Uint8Array, signature: readonly number[]) {
  return signature.every((byte, index) => bytes[index] === byte);
}
