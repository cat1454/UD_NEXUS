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

describe("OTP_HMAC_SECRET (T-020)", () => {
  test(".env.example có khóa OTP_HMAC_SECRET để trống", () => {
    const env = Object.fromEntries(readEnvExample());

    assert.ok("OTP_HMAC_SECRET" in env, ".env.example thiếu OTP_HMAC_SECRET");
    assert.equal(env.OTP_HMAC_SECRET, "", "OTP_HMAC_SECRET trong .env.example phải để trống");
  });

  test("chỉ service web trong Compose nhận OTP_HMAC_SECRET", async () => {
    const { services } = await configJson({ OTP_HMAC_SECRET: "local-otp-secret" });

    assert.equal(services.web.environment.OTP_HMAC_SECRET, "local-otp-secret");
    for (const name of ["realtime", "worker"]) {
      assert.ok(!("OTP_HMAC_SECRET" in services[name].environment), name);
    }
  });
});

describe("Nguồn IP thật cho giới hạn tần suất (T-049)", () => {
  test("mặc định direct, TRUSTED_PROXY_IPS rỗng", async () => {
    const { services } = await configJson({});

    assert.equal(services.web.environment.CLIENT_IP_SOURCE, "direct");
    assert.equal(services.web.environment.TRUSTED_PROXY_IPS, "");
  });

  test("giá trị trong .env tới được container web", async () => {
    const { services } = await configJson({
      CLIENT_IP_SOURCE: "forwarded",
      TRUSTED_PROXY_IPS: "10.0.0.5,172.16.0.0/12",
    });

    assert.equal(services.web.environment.CLIENT_IP_SOURCE, "forwarded");
    assert.equal(services.web.environment.TRUSTED_PROXY_IPS, "10.0.0.5,172.16.0.0/12");
  });
});

describe("TEAM_INVITE_TTL_DAYS (T-021)", () => {
  test(".env.example có khóa TEAM_INVITE_TTL_DAYS mặc định 7", () => {
    const env = Object.fromEntries(readEnvExample());

    assert.equal(env.TEAM_INVITE_TTL_DAYS, "7");
  });

  test("web trong Compose nhận TEAM_INVITE_TTL_DAYS mặc định 7 và nhận giá trị cấu hình khác 7", async () => {
    const defaultCfg = await configJson({});
    assert.equal(defaultCfg.services.web.environment.TEAM_INVITE_TTL_DAYS, "7");

    const customCfg = await configJson({ TEAM_INVITE_TTL_DAYS: "14" });
    assert.equal(customCfg.services.web.environment.TEAM_INVITE_TTL_DAYS, "14");
    for (const name of ["realtime", "worker"]) {
      assert.ok(!("TEAM_INVITE_TTL_DAYS" in customCfg.services[name].environment), name);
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

describe("staging (T-048)", () => {
  const STAGING_FILES = ["docker-compose.yml", "docker-compose.staging.yml"];
  const STAGING_VARS = {
    WEB_ORIGIN: "https://staging.example.test",
    GOOGLE_CLIENT_ID: "staging-client-id",
    GOOGLE_CLIENT_SECRET: "staging-client-secret",
    OTP_HMAC_SECRET: "staging-otp-hmac-secret",
    CLOUDFLARE_TUNNEL_TOKEN: "staging-tunnel-token",
  };
  const APPS = ["web", "realtime", "worker"];

  function stagingConfig(overrides = {}) {
    const compose = composeRunner({
      project: PROJECT,
      envFile: writeEnvFile({ ...STAGING_VARS, ...overrides }),
      files: STAGING_FILES,
    });
    return compose(["config", "--format", "json"]);
  }

  async function stagingJson(overrides) {
    const { stdout } = await mustSucceed(stagingConfig(overrides));
    return JSON.parse(stdout);
  }

  test("thư mặc định vào Mailpit; đặt SMTP_* thì Web và Worker đổi sang nhà cung cấp thật (T-044)", async () => {
    // .env.example trỏ SMTP_HOST về localhost cho `pnpm dev`; máy staging không có .env nên hai biến này trống.
    const local = await stagingJson({ SMTP_HOST: null, SMTP_PORT: null });
    for (const name of ["web", "worker"]) {
      assert.equal(local.services[name].environment.SMTP_HOST, "mailpit", name);
      assert.equal(local.services[name].environment.SMTP_PORT, "1025", name);
    }

    const real = await stagingJson({
      SMTP_HOST: "smtp.resend.com",
      SMTP_PORT: "465",
      SMTP_SECURE: "true",
      SMTP_USER: "resend",
      SMTP_PASS: "re_secret",
      MAIL_DKIM_DOMAIN: "example.test",
      MAIL_DKIM_SELECTOR: "s1",
      MAIL_DKIM_PRIVATE_KEY: "pem",
    });
    for (const name of ["web", "worker"]) {
      const env = real.services[name].environment;
      assert.equal(env.SMTP_HOST, "smtp.resend.com", name);
      assert.equal(env.SMTP_PORT, "465", name);
      assert.equal(env.SMTP_SECURE, "true", name);
      assert.equal(env.SMTP_USER, "resend", name);
      assert.equal(env.SMTP_PASS, "re_secret", name);
      assert.equal(env.MAIL_DKIM_DOMAIN, "example.test", name);
      assert.equal(env.MAIL_DKIM_PRIVATE_KEY, "pem", name);
    }
  });

  test("không publish cổng nào ra máy chủ: chỉ vào qua Cloudflare Tunnel", async () => {
    const { services } = await stagingJson();

    for (const [name, service] of Object.entries(services)) {
      assert.deepEqual(publishedPorts(service), [], `${name} không được publish cổng trên staging`);
    }
  });

  for (const name of Object.keys(STAGING_VARS)) {
    test(`thiếu ${name} thì dừng và nêu tên biến`, async () => {
      const result = await stagingConfig({ [name]: null });

      assert.notEqual(result.code, 0, `Compose phải dừng khi thiếu ${name}`);
      assert.match(result.stderr, new RegExp(`Thiếu ${name}\\b`));
    });
  }

  test("migrate chạy sau Postgres, cả ba app chờ migrate xong mới khởi động", async () => {
    const { services } = await stagingJson();

    assert.equal(services.migrate.build.target, "migrate");
    assert.equal(services.migrate.depends_on.postgres.condition, "service_healthy");
    assert.match(services.migrate.environment.DATABASE_URL, /@postgres:5432\//);
    for (const name of APPS) {
      assert.equal(
        services[name].depends_on.migrate?.condition,
        "service_completed_successfully",
        `${name} phải chờ migrate`,
      );
      // Giữ các phụ thuộc của bản cục bộ khi ghép tệp.
      assert.equal(services[name].depends_on.postgres.condition, "service_healthy", name);
    }
  });

  test("ba app dùng WEB_ORIGIN của staging; web dùng client OAuth staging và tắt đăng nhập dev", async () => {
    const { services } = await stagingJson();

    for (const name of APPS) {
      assert.equal(services[name].environment.WEB_ORIGIN, STAGING_VARS.WEB_ORIGIN, name);
    }
    assert.equal(services.web.environment.GOOGLE_CLIENT_ID, STAGING_VARS.GOOGLE_CLIENT_ID);
    assert.equal(services.web.environment.GOOGLE_CLIENT_SECRET, STAGING_VARS.GOOGLE_CLIENT_SECRET);
    assert.equal(services.web.environment.OTP_HMAC_SECRET, STAGING_VARS.OTP_HMAC_SECRET);
    assert.equal(services.web.environment.DEV_LOGIN_ENABLED, "false");
  });

  test("tài khoản mẫu tắt mặc định, bật được bằng SEED_DEMO_ACCOUNTS", async () => {
    const off = await stagingJson({ SEED_DEMO_ACCOUNTS: null });
    const on = await stagingJson({ SEED_DEMO_ACCOUNTS: "true" });

    assert.equal(off.services.migrate.environment.SEED_DEMO_ACCOUNTS, "false");
    assert.equal(on.services.migrate.environment.SEED_DEMO_ACCOUNTS, "true");
  });

  test("cloudflared ghim phiên bản, nhận token tunnel và chờ web, realtime khỏe", async () => {
    const { services } = await stagingJson();
    const tunnel = services.cloudflared;

    assert.match(tunnel.image, /^cloudflare\/cloudflared:\d{4}\.\d+\.\d+$/);
    assert.equal(tunnel.environment.TUNNEL_TOKEN, STAGING_VARS.CLOUDFLARE_TUNNEL_TOKEN);
    assert.equal(tunnel.depends_on.web.condition, "service_healthy");
    assert.equal(tunnel.depends_on.realtime.condition, "service_healthy");
  });
});
