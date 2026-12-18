import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  CROSS_TAB_AUTOSAVE_MIN_INTERVAL_MS,
  clearLocalDraftSnapshot,
  computeCrossTabAutosaveWaitMs,
  markCrossTabAutosaveSent,
  readLocalDraftSnapshot,
  writeLocalDraftSnapshot,
} from "./local-draft-storage";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("local-draft-storage", () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { localStorage: createMemoryStorage() },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  });

  it("lưu và khôi phục bản nháp cục bộ đúng theo cặp (userId, submissionId), tách biệt giữa các tài khoản", () => {
    const saved = writeLocalDraftSnapshot({
      submissionId: "sub-1",
      userId: "user-a",
      baseVersion: 4,
      fields: { solutionTitle: "Bản nháp của A" },
      linkValues: { slideUrl: "https://drive.google.com/file/d/1" },
      updatedAtMs: 1_700_000_000_000,
    });
    expect(saved).toBe(true);

    const readA = readLocalDraftSnapshot("user-a", "sub-1");
    expect(readA?.fields.solutionTitle).toBe("Bản nháp của A");
    expect(readA?.baseVersion).toBe(4);

    // Tài khoản khác trên cùng trình duyệt tuyệt đối không thấy bản nháp của user-a.
    expect(readLocalDraftSnapshot("user-b", "sub-1")).toBeNull();

    clearLocalDraftSnapshot("user-a", "sub-1");
    expect(readLocalDraftSnapshot("user-a", "sub-1")).toBeNull();
  });

  it("bỏ qua dữ liệu localStorage bị hỏng mà không ném lỗi", () => {
    window.localStorage.setItem("ud_nexus:submission_draft:v1:user-a:sub-1", "{invalid-json");
    expect(readLocalDraftSnapshot("user-a", "sub-1")).toBeNull();
  });

  it("điều phối nhịp tự lưu giữa nhiều tab của cùng tài khoản theo giới hạn T-112", () => {
    const t0 = 1_700_000_000_000;
    expect(computeCrossTabAutosaveWaitMs("user-a", t0)).toBe(0);

    markCrossTabAutosaveSent("user-a", t0);
    expect(computeCrossTabAutosaveWaitMs("user-a", t0 + 500)).toBe(
      CROSS_TAB_AUTOSAVE_MIN_INTERVAL_MS - 500,
    );
    expect(computeCrossTabAutosaveWaitMs("user-a", t0 + CROSS_TAB_AUTOSAVE_MIN_INTERVAL_MS)).toBe(
      0,
    );
    // Tài khoản khác không bị giãn nhịp bởi tab của user-a.
    expect(computeCrossTabAutosaveWaitMs("user-b", t0 + 100)).toBe(0);
  });
});
