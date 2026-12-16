import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { ConfigError } from "../env";

import {
  createJsonLogger,
  logRef,
  observationJson,
  observationLevel,
  pseudonymizeUserId,
  readLogHmacKey,
  summarizeError,
} from "./telemetry";

it("serializes only approved fields and pseudonyms", () => {
  const data = {
    service: "web",
    event: "http",
    correlationId: "request-1",
    status: 200,
    durationMs: -1,
    userId: "sensitive",
    cookie: "private",
    message: "secret",
  } as const;
  const line = observationJson(data, new Date(0), () => "digest");
  expect(line).not.toMatch(/sensitive|private|secret/);
  expect(JSON.parse(line)).toMatchObject({ durationMs: 0, actor: "digest", level: "info" });
  expect(observationJson(data, new Date(), () => undefined)).not.toContain("actor");
});

describe("pseudonymizeUserId", () => {
  it("là HMAC có khóa: không trùng hash trần và đổi theo khóa", () => {
    const id = "0192f3a0-7b1c-7d2e-8f3a-4b5c6d7e8f90";
    const a = pseudonymizeUserId(id, "a".repeat(32));

    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(pseudonymizeUserId(id, "a".repeat(32)));
    expect(a).not.toBe(pseudonymizeUserId(id, "b".repeat(32)));
    expect(a).not.toBe(createHash("sha256").update(id).digest("hex"));
  });
});

describe("readLogHmacKey", () => {
  it("không đặt hoặc để trống thì không có khóa", () => {
    expect(readLogHmacKey({})).toBeUndefined();
    expect(readLogHmacKey({ LOG_HMAC_KEY: "  " })).toBeUndefined();
  });

  it("nhận khóa đủ dài; khóa ngắn là ConfigError và thông báo không chứa khóa", () => {
    expect(readLogHmacKey({ LOG_HMAC_KEY: ` ${"k".repeat(32)} ` })).toBe("k".repeat(32));
    try {
      readLogHmacKey({ LOG_HMAC_KEY: "ngan-bi-mat" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect(String((error as ConfigError).message)).not.toContain("ngan-bi-mat");
    }
  });
});

describe("summarizeError và createJsonLogger", () => {
  it("giữ tên, mã và stack, bỏ thông điệp có thể chứa email hay giá trị truy vấn", () => {
    const error = Object.assign(new Error("duplicate hoa@vku.udn.vn"), { code: "P2002" });
    const summary = summarizeError(error);

    expect(summary).toMatchObject({ name: "Error", code: "P2002" });
    expect(JSON.stringify(summary)).not.toContain("hoa@vku.udn.vn");
  });

  it("logger ghi mỗi dòng một JSON có mức và thời điểm, không ghi thông điệp của lỗi", () => {
    const sink = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const logger = createJsonLogger("realtime", sink, () => new Date(0));

    logger.error("Không đồng bộ được", new Error("bí mật"));
    logger.warn("Cảnh báo");

    const entry = JSON.parse(String(sink.error.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(entry).toMatchObject({
      timestamp: "1970-01-01T00:00:00.000Z",
      service: "realtime",
      level: "error",
      msg: "Không đồng bộ được",
    });
    expect(JSON.stringify(entry)).not.toContain("bí mật");
    expect(sink.warn).toHaveBeenCalledOnce();
  });

  it("ghi ID tham chiếu dạng HMAC rút gọn và correlationId khi có khóa", () => {
    const sink = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const key = "k".repeat(32);
    const logger = createJsonLogger(
      "worker",
      sink,
      () => new Date(0),
      () => key,
    );
    const id = "0190c8e2-0000-7000-8000-000000000001";

    logger.error("Outbox lỗi", undefined, {
      correlationId: "c0ffee00-0000-4000-8000-000000000000",
      refs: { outboxEvent: id },
    });

    const line = String(sink.error.mock.calls[0]?.[0]);
    const entry = JSON.parse(line) as { refs: Record<string, string>; correlationId: string };
    expect(line).not.toContain(id);
    expect(entry.correlationId).toBe("c0ffee00-0000-4000-8000-000000000000");
    expect(entry.refs.outboxEvent).toBe(logRef(id, key));
    expect(entry.refs.outboxEvent).toMatch(/^[0-9a-f]{16}$/);
  });

  it("thiếu khóa thì bỏ hẳn ID tham chiếu, không ghi ID thô", () => {
    const sink = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const logger = createJsonLogger("realtime", sink, () => new Date(0));

    logger.info("Phòng đổi trạng thái", { refs: { room: "room-raw-id" } });

    const line = String(sink.info.mock.calls[0]?.[0]);
    expect(line).not.toContain("room-raw-id");
    expect(JSON.parse(line)).not.toHaveProperty("refs");
  });

  it("bỏ correlationId có ký tự không an toàn (chống chèn log)", () => {
    const sink = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const logger = createJsonLogger("worker", sink, () => new Date(0));

    logger.warn("x", { correlationId: "hoa@vku.udn.vn" });

    expect(String(sink.warn.mock.calls[0]?.[0])).not.toContain("hoa@vku.udn.vn");
  });

  it("mức: 5xx không lường trước là error, 4xx và 5xx có chủ đích là warn", () => {
    expect(observationLevel(500, "INTERNAL_ERROR")).toBe("error");
    expect(observationLevel(503, "SERVICE_NOT_READY")).toBe("warn");
    expect(observationLevel(404)).toBe("warn");
    expect(observationLevel(200)).toBe("info");
  });

  it("summarizeError giữ mã lỗi con trong AggregateError mà không rò message", () => {
    const inner = Object.assign(new Error("connect failed hoa@vku.udn.vn"), {
      code: "ECONNREFUSED",
    });
    const summary = summarizeError(new AggregateError([inner], "all failed hoa@vku.udn.vn"));
    const serialized = JSON.stringify(summary);
    expect(summary.name).toBe("AggregateError");
    expect(summary.errors?.[0]?.code).toBe("ECONNREFUSED");
    expect(serialized).not.toContain("hoa@vku.udn.vn");
  });
});
