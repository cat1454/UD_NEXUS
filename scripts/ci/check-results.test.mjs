import assert from "node:assert/strict";
import test from "node:test";
import { checkResults } from "./check-results.mjs";

for (const [gate, job] of [["build-test", "e2e"], ["db-migrate", "integration"]]) {
  function needs(code) {
    return {
      scope: { result: "success", outputs: { code } },
      ...(gate === "build-test" && {
        "quality-build": { result: "success" },
        "drop-e2e": { result: code === "true" ? "success" : "skipped" },
      }),
      [job]: { result: code === "true" ? "success" : "skipped" },
    };
  }

  test(`${gate} chấp nhận chạy đủ hoặc chỉ sửa tài liệu`, () => {
    checkResults(gate, needs("true"));
    checkResults(gate, needs("false"));
  });

  test(`${gate} chặn khi thiếu phạm vi hoặc không xác định được phạm vi`, () => {
    for (const code of [undefined, "", "unknown"]) {
      assert.throws(() => checkResults(gate, needs(code)), /phạm vi/);
    }
    assert.throws(() => checkResults(gate, { ...needs("false"), scope: {result: "failure"} }), /scope/);
  });

  test(`${gate} chặn lỗi, hủy, timeout, bỏ qua sai và thiếu kết quả`, () => {
    for (const key of Object.keys(needs("true"))) {
      for (const result of ["failure", "cancelled", "timed_out", "skipped", undefined]) {
        const input = needs("true");
        input[key] = result ? { result } : undefined;
        assert.throws(() => checkResults(gate, input), new RegExp(key));
      }
    }
  });
}

test("PR tài liệu vẫn phải qua Prettier", () => {
  assert.throws(() => checkResults("build-test", {
    scope: { result: "success", outputs: {code: "false"} },
    "quality-build": { result: "failure" },
    e2e: { result: "skipped" },
    "drop-e2e": { result: "skipped" },
  }), /quality-build/);
});
