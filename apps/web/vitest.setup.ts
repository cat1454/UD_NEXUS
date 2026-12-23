// Test đơn vị không có Redis: bỏ qua mức trần ghi chung mà mọi request ghi đi qua (T-502).
// Test của chính mức trần này gọi `vi.unmock`.
import { vi } from "vitest";

vi.mock("@/lib/security/account-write-limit", () => ({
  enforceAccountWriteLimit: () => Promise.resolve(),
}));
