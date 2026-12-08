// Test cấu hình docker-compose.yml (T-009): chỉ chạy `docker compose config`, không tạo container,
// không cần build. Chạy: node --test scripts/docker/compose-config.test.mjs
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";

import {
  REQUIRED_VARS,
  cleanupTempEnvFiles,
  composeRunner,
  mustSucceed,
  readEnvExample,
  writeEnvFile,
} from "./lib.mjs";

const PROJECT = "ud-nexus-config-test";

after(cleanupTempEnvFiles);

async function config(overrides) {
  const compose = composeRunner({ project: PROJECT, envFile: writeEnvFile(overrides) });
  return compose(["config", "--format", "json"]);
}

async function configJson(overrides) {
  const { stdout } = await mustSucceed(config(overrides));
  return JSON.parse(stdout);
}

const publishedPorts = (service) =>
  (service.ports ?? []).map((port) => ({
    hostIp: port.host_ip,
    published: String(port.published),
    target: port.target,
  }));

describe("biến môi trường bắt buộc", () => {
  test("cấu hình hợp lệ với .env.example", async () => {
    await configJson({});
  });

  test("không có biến nào (chưa tạo .env) thì dừng và chỉ cách tạo .env", async () => {
    const empty = Object.fromEntries(readEnvExample().map(([name]) => [name, null]));
    const result = await config(empty);

    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /cp \.env\.example \.env/);
  });

  for (const name of REQUIRED_VARS) {
    test(`thiếu ${name} thì dừng và nêu tên biến`, async () => {
      const result = await config({ [name]: null });

      assert.notEqual(result.code, 0, `Compose phải dừng khi thiếu ${name}`);
      assert.match(result.stderr, new RegExp(`Thiếu ${name}\\b`));
    });

    test(`${name} rỗng cũng bị coi là thiếu`, async () => {
      const result = await config({ [name]: "" });

      assert.notEqual(result.code, 0);
      assert.match(result.stderr, new RegExp(`Thiếu ${name}\\b`));
    });
  }
});

describe("OAuth Google (T-190)", () => {
  test(".env.example có khóa GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET nhưng để trống", () => {
    const env = Object.fromEntries(readEnvExample());

    for (const name of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]) {
      assert.ok(name in env, `.env.example thiếu ${name}`);
      assert.equal(env[name], "", `${name} trong .env.example phải để trống, không commit giá trị thật`);
    }
  });

  test("web trong Compose nhận GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET từ .env", async () => {
    const { services } = await configJson({
      GOOGLE_CLIENT_ID: "test-client.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "test-secret",
    });

    assert.equal(services.web.environment.GOOGLE_CLIENT_ID, "test-client.apps.googleusercontent.com");
    assert.equal(services.web.environment.GOOGLE_CLIENT_SECRET, "test-secret");
  });

  test("để trống thì web vẫn chạy được, Realtime và Worker không nhận secret Google", async () => {
    const { services } = await configJson({});

    assert.equal(services.web.environment.GOOGLE_CLIENT_ID, "");
    assert.equal(services.web.environment.GOOGLE_CLIENT_SECRET, "");
    for (const name of ["realtime", "worker"]) {
      assert.ok(!("GOOGLE_CLIENT_SECRET" in services[name].environment), name);
      assert.ok(!("GOOGLE_CLIENT_ID" in services[name].environment), name);
    }
  });
});

describe("Mailpit và cổng", () => {
  test(".env.example trỏ SMTP tới Mailpit trên máy và có MAIL_FROM", () => {
    const env = Object.fromEntries(readEnvExample());

    assert.equal(env.SMTP_HOST, "localhost");
    assert.equal(env.SMTP_PORT, "1025");
    assert.ok(env.MAIL_FROM?.trim(), "MAIL_FROM không được rỗng");
    assert.equal(env.MAILPIT_UI_PORT, "8025");
  });

  test("Mailpit publish SMTP 1025 và hộp thư 8025 theo mặc định", async () => {
    const { services } = await configJson({});

    assert.deepEqual(publishedPorts(services.mailpit), [
      { hostIp: "127.0.0.1", published: "1025", target: 1025 },
      { hostIp: "127.0.0.1", published: "8025", target: 8025 },
    ]);
  });

  test("đổi SMTP_PORT thì cổng publish của Mailpit đổi theo, luôn khớp với app chạy trên máy", async () => {
    const { services } = await configJson({ SMTP_PORT: "2525" });

    assert.equal(publishedPorts(services.mailpit)[0].published, "2525");
  });

  test("app trong Compose gửi thư tới service mailpit:1025", async () => {
    const { services } = await configJson({ SMTP_PORT: "2525" });

    for (const name of ["web", "realtime", "worker"]) {
      assert.equal(services[name].environment.SMTP_HOST, "mailpit", name);
      assert.equal(services[name].environment.SMTP_PORT, "1025", name);
      assert.match(services[name].environment.DATABASE_URL, /@postgres:5432\//, name);
      assert.equal(services[name].environment.REDIS_URL, "redis://redis:6379", name);
      assert.equal(services[name].environment.S3_ENDPOINT, "http://minio:9000", name);
    }
  });

  test("mọi cổng chỉ mở trên 127.0.0.1", async () => {
    const { services } = await configJson({});
    let checked = 0;

    for (const [name, service] of Object.entries(services)) {
      for (const port of publishedPorts(service)) {
        assert.equal(port.hostIp, "127.0.0.1", `${name} publish ${port.published} ra ngoài máy`);
        checked += 1;
      }
    }
    // postgres, redis, minio x2, mailpit x2, web, realtime, worker
    assert.equal(checked, 9, "số cổng publish khác dự kiến, cập nhật test nếu cố ý thêm cổng");
  });
});
