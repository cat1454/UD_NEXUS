import { readMultipartForm } from "@/lib/submissions/file-input";

/** Đúng một trường `file` và tối đa một trường `note`; trường lạ hoặc lặp bị lược đồ từ chối. */
export async function readReportForm(request: Request) {
  const { form, size } = await readMultipartForm(request);
  const names = [...form.keys()];
  const value = new Set(names).size === names.length ? Object.fromEntries(form) : {};
  return { value, size };
}
