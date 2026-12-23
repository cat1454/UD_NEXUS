// Test cấu hình docker-compose.yml (T-009): chỉ chạy `docker compose config`, không tạo container,
// không cần build. Chạy: node --test scripts/docker/compose-config.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("T-084: clamd chỉ nối mạng Web và Worker, có giới hạn tài nguyên và PING healthcheck", async () => {
  const { services } = await configJson({});
  const { clamav, realtime, worker, web } = services;
  assert.deepEqual(publishedPorts(clamav), []);
  assert.deepEqual(Object.keys(clamav.networks), ["antivirus"]);
  for (const service of [web, worker]) {
    assert.deepEqual(Object.keys(service.networks).sort(), ["antivirus", "default"]);
  }
  assert.ok(!("antivirus" in realtime.networks));
  assert.equal(worker.environment.SUBMISSION_CLAMAV_HOST, "clamav");
  assert.equal(web.environment.RULES_PDF_CLAMAV_HOST, "clamav");
  assert.equal(Number(clamav.mem_limit), 3 * 1024 ** 3);
  assert.equal(Number(clamav.memswap_limit), Number(clamav.mem_limit));
  assert.equal(Number(clamav.cpus), 1);
  assert.match(clamav.healthcheck.test.join(" "), /PING.*PONG/);
});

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

describe("LOG_HMAC_KEY (T-082)", () => {
  test(".env.example có khóa LOG_HMAC_KEY để trống", () => {
    const env = Object.fromEntries(readEnvExample());

    assert.ok("LOG_HMAC_KEY" in env, ".env.example thiếu LOG_HMAC_KEY");
    assert.equal(env.LOG_HMAC_KEY, "");
  });

  test("web, Realtime và Worker nhận khóa từ .env", async () => {
    const key = "k".repeat(32);
    const { services } = await configJson({ LOG_HMAC_KEY: key });

    assert.equal(services.web.environment.LOG_HMAC_KEY, key);
    assert.equal(services.realtime.environment.LOG_HMAC_KEY, key);
    assert.equal(services.worker.environment.LOG_HMAC_KEY, key);
  });

  test("để trống thì Compose vẫn dựng được (log bỏ định danh)", async () => {
    const { services } = await configJson({});

    assert.equal(services.web.environment.LOG_HMAC_KEY, "");
    assert.equal(services.realtime.environment.LOG_HMAC_KEY, "");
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

  test("Web và Worker có thể đổi kho bằng S3_ENDPOINT", async () => {
    const endpoint = "https://account.r2.cloudflarestorage.com";
    const { services } = await configJson({ S3_ENDPOINT: endpoint });
    for (const name of ["web", "worker"]) {
      assert.equal(services[name].environment.S3_ENDPOINT, endpoint, name);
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

  test("Web dùng cổng Realtime đã publish ở local và proxy cùng origin trên staging", async () => {
    const local = await configJson({ REALTIME_PORT: "14001" });
    assert.equal(local.services.web.build.args.NEXT_PUBLIC_REALTIME_URL, "http://localhost:14001");
    const staging = await stagingJson();
    assert.equal(staging.services.web.build.args.NEXT_PUBLIC_REALTIME_URL, "");
  });

  test("T-084: tổng giới hạn container staging nằm trong ngân sách 8 GB", async () => {
    const { services } = await stagingJson();
    let total = 0;
    for (const [name, service] of Object.entries(services)) {
      const limit = Number(service.mem_limit);
      assert.ok(limit > 0, `${name} cần mem_limit`);
      total += limit;
    }
    assert.ok(total <= 7 * 1024 ** 3, `Tổng mem_limit: ${total} byte`);
  });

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

  test("khóa Web Push mặc định trống và chỉ Worker nhận khóa riêng (T-085)", async () => {
    const off = await stagingJson();
    assert.equal(off.services.worker.environment.VAPID_PRIVATE_KEY, "");

    const { services } = await stagingJson({
      VAPID_PUBLIC_KEY: "public",
      VAPID_PRIVATE_KEY: "private",
      VAPID_SUBJECT: "mailto:test@example.test",
    });
    assert.equal(services.worker.environment.VAPID_PUBLIC_KEY, "public");
    assert.equal(services.worker.environment.VAPID_PRIVATE_KEY, "private");
    assert.equal(services.worker.environment.VAPID_SUBJECT, "mailto:test@example.test");
    assert.equal(services.web.environment.VAPID_PUBLIC_KEY, "public");
    for (const name of ["web", "realtime"]) {
      assert.equal(services[name].environment.VAPID_PRIVATE_KEY, undefined, name);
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

  test("cloudflared ghim phiên bản, nhận token tunnel và chờ nginx, web, realtime khỏe", async () => {
    const { services } = await stagingJson();
    const tunnel = services.cloudflared;

    assert.match(tunnel.image, /^cloudflare\/cloudflared:\d{4}\.\d+\.\d+$/);
    assert.equal(tunnel.environment.TUNNEL_TOKEN, STAGING_VARS.CLOUDFLARE_TUNNEL_TOKEN);
    for (const name of ["nginx", "web", "realtime"]) {
      assert.equal(tunnel.depends_on[name]?.condition, "service_healthy", `cloudflared phải chờ ${name}`);
    }
  });

  test("nginx build từ docker/nginx (ghim OpenResty), health check nội bộ và chờ web, realtime", async () => {
    const { services } = await stagingJson();
    const proxy = services.nginx;

    assert.ok(proxy.build?.context, "nginx phải build từ docker/nginx thay vì bind-mount tệp đơn");
    assert.match(proxy.build.context.replaceAll("\\", "/"), /docker\/nginx$/);
    assert.equal(proxy.volumes, undefined, "không bind-mount tệp đơn để tránh stale inode");
    assert.ok(
      proxy.healthcheck?.test?.some((part) => part.includes("127.0.0.1:8080/nginx-health")),
      "health check nginx phải đi qua cổng loopback nội bộ 127.0.0.1:8080",
    );
    assert.equal(proxy.depends_on.web.condition, "service_healthy");
    assert.equal(proxy.depends_on.realtime.condition, "service_healthy");
  });
});

describe("cấu hình nginx staging khớp cấu hình gửi ĐHĐN", () => {
  const dockerfile = readFileSync(new URL("../../docker/nginx/Dockerfile", import.meta.url), "utf8");
  const mainConf = readFileSync(new URL("../../docker/nginx/nginx.conf", import.meta.url), "utf8");
  const conf = readFileSync(new URL("../../docker/nginx/staging.conf", import.meta.url), "utf8");
  const healthServer = conf.match(/server \{[^}]*listen 127\.0\.0\.1:8080;[\s\S]*?\n\}/)?.[0] ?? "";
  const publicServer = conf.match(/server \{\s*listen 80;[\s\S]*?\n\}/)?.[0] ?? "";
  const socketBlock = publicServer.match(/location \^~ \/socket\.io\/ \{([^}]*)\}/)?.[1] ?? "";
  const webBlock = publicServer.match(/location \/ \{([^}]*)\}/)?.[1] ?? "";

  test("Dockerfile ghim OpenResty, đóng gói cấu hình và kiểm cú pháp bằng openresty -t", () => {
    assert.match(dockerfile, /^FROM openresty\/openresty:\d+\.\d+\.\d+\.\d+-alpine$/m);
    assert.match(dockerfile, /COPY nginx\.conf \/usr\/local\/openresty\/nginx\/conf\/nginx\.conf/);
    assert.match(dockerfile, /COPY staging\.conf \/etc\/nginx\/conf\.d\/default\.conf/);
    assert.match(dockerfile, /openresty -t/);
  });

  test("nginx.conf đủ socket cho 10.000 kết nối WebSocket, mỗi kết nối chiếm 2 socket", () => {
    assert.match(mainConf, /^\s*worker_processes auto;/m);
    const conns = Number(mainConf.match(/worker_connections\s+(\d+);/)?.[1]);
    assert.ok(conns >= 16384, `worker_connections phải >= 16384 (đang là ${conns})`);
    const files = Number(mainConf.match(/worker_rlimit_nofile\s+(\d+);/)?.[1]);
    assert.ok(files > conns, `worker_rlimit_nofile phải lớn hơn worker_connections (là ${files})`);
  });

  test("log không ghi query OAuth, Referer hoặc token trong đường dẫn mời", () => {
    const map = mainConf.match(/map \$uri \$log_uri \{([^}]*)\}/)?.[1] ?? "";
    assert.ok(map.includes("~*^/(?:api/v1/)?invitations/ /invitations/[redacted];"));
    assert.match(map, /^\s*default \$uri;/m);
    const format = mainConf.match(/^\s*log_format\s+staging\s+([^;]+);/m)?.[1] ?? "";
    assert.match(format, /\$request_method \$log_uri \$server_protocol/);
    const allowed = new Set([
      "$remote_addr",
      "$time_local",
      "$request_method",
      "$log_uri",
      "$server_protocol",
      "$status",
      "$body_bytes_sent",
      "$request_time",
      "$upstream_status",
    ]);
    for (const variable of format.match(/\$\w+|\$\{\w+\}/g) ?? []) {
      assert.ok(allowed.has(variable), `Không được ghi ${variable} vào access log`);
    }
    const logs = mainConf.match(/\baccess_log\s+[^;]+;/g) ?? [];
    assert.equal(logs.length, 1);
    assert.match(logs[0], /^access_log\s+\S+\s+staging;/);
    assert.doesNotMatch(publicServer, /\baccess_log\b/, "server công khai phải kế thừa định dạng staging");
    assert.match(publicServer, /^\s*error_log \/dev\/stderr crit;/m);
  });

  test("chuyển http:// sang https:// theo giao thức gốc, không đụng health check nội bộ (T-503)", () => {
    const redirect =
      /if \(\$http_x_forwarded_proto = http\) \{\s*return 308 https:\/\/\$host\$request_uri;\s*\}/;
    assert.match(publicServer, redirect);
    assert.doesNotMatch(healthServer, redirect);
    // Đặt trong location thì /socket.io/ hoặc trang web sẽ lọt.
    assert.doesNotMatch(socketBlock + webBlock, /return 308/);
  });

  test("cho tải lên 25 MB ở khối server, giữ X-Forwarded-Proto gốc và tách /nginx-health ra loopback", () => {
    assert.match(publicServer, /^\s*client_max_body_size 25m;/m);
    assert.match(conf, /map \$http_x_forwarded_proto \$forwarded_proto/);
    assert.match(healthServer, /location = \/nginx-health/);
    assert.doesNotMatch(publicServer, /\/nginx-health/, "/nginx-health không được phơi trên cổng 80 công khai");
  });

  test("/socket.io/ dùng ^~, tắt buffering, giới hạn 1m, nâng cấp WebSocket và giữ đủ header", () => {
    assert.match(socketBlock, /http:\/\/realtime:4001/);
    assert.match(socketBlock, /client_max_body_size 1m;/);
    assert.match(socketBlock, /proxy_buffering off;/);
    assert.match(socketBlock, /proxy_set_header Upgrade \$http_upgrade;/);
    assert.match(socketBlock, /proxy_set_header Connection \$connection_upgrade;/);
    assert.match(socketBlock, /proxy_set_header X-Forwarded-Host \$host;/);
    assert.match(socketBlock, /proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;/);
    assert.match(socketBlock, /proxy_set_header X-Forwarded-Proto \$forwarded_proto;/);
    assert.match(socketBlock, /proxy_connect_timeout 5s;/);
    const readTimeout = Number(socketBlock.match(/proxy_read_timeout (\d+)s;/)?.[1]);
    assert.ok(readTimeout >= 60, "proxy_read_timeout phải từ 60 giây (Socket.IO ping 25 giây)");
  });

  test("mọi đường còn lại vào web, giữ đủ header chuyển tiếp và đủ bộ đệm header phản hồi", () => {
    assert.match(webBlock, /http:\/\/web:3000/);
    assert.match(webBlock, /proxy_set_header X-Forwarded-Host \$host;/);
    assert.match(webBlock, /proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;/);
    assert.match(webBlock, /proxy_set_header X-Forwarded-Proto \$forwarded_proto;/);
    assert.match(webBlock, /proxy_connect_timeout 5s;/);
    assert.match(webBlock, /proxy_read_timeout 120s;/);
    assert.match(webBlock, /proxy_send_timeout 120s;/);
    assert.match(webBlock, /proxy_buffer_size 16k;/);
  });

  test("phân giải lại tên service qua DNS Docker để không giữ IP cũ sau mỗi lần triển khai", () => {
    assert.match(publicServer, /^\s*resolver 127\.0\.0\.11\b/m);
    assert.doesNotMatch(publicServer, /proxy_pass http:\/\//, "proxy_pass phải dùng biến để nginx phân giải lại");
  });
});

describe("production (T-114)", () => {
  const PRODUCTION_FILES = ["docker-compose.yml", "docker-compose.production.yml"];
  const PRODUCTION_VARS = {
    RELEASE_TAG: "v0.9.0",
    PROXY_BIND_IP: "10.0.0.5",
    TRUSTED_PROXY_IPS: "10.0.0.2",
    WEB_ORIGIN: "https://nexus.example.test",
    GOOGLE_CLIENT_ID: "production-client-id",
    GOOGLE_CLIENT_SECRET: "production-client-secret",
    OTP_HMAC_SECRET: "production-otp-hmac-secret",
    LOG_HMAC_KEY: "production-log-hmac-key",
    S3_ACCESS_KEY_ID: "app-key",
    S3_SECRET_ACCESS_KEY: "app-secret",
    SMTP_HOST: "smtp.example.test",
    SMTP_PORT: "465",
  };
  const APPS = ["web", "realtime", "worker"];

  function productionConfig(overrides = {}) {
    const compose = composeRunner({
      project: PROJECT,
      envFile: writeEnvFile({ ...PRODUCTION_VARS, ...overrides }),
      files: PRODUCTION_FILES,
    });
    return compose(["config", "--format", "json"]);
  }

  async function productionJson(overrides) {
    const { stdout } = await mustSucceed(productionConfig(overrides));
    return JSON.parse(stdout);
  }

  test("chỉ Web và Realtime publish cổng, và chỉ trên IP nội bộ mà proxy gọi tới", async () => {
    const { services } = await productionJson();
    const published = Object.entries(services).flatMap(([name, service]) =>
      publishedPorts(service).map((port) => `${name} ${port.hostIp}:${port.published}`),
    );
    assert.deepEqual(published.sort(), ["realtime 10.0.0.5:4001", "web 10.0.0.5:3000"]);
  });

  for (const name of Object.keys(PRODUCTION_VARS)) {
    test(`thiếu ${name} thì dừng và nêu tên biến`, async () => {
      const result = await productionConfig({ [name]: null });

      assert.notEqual(result.code, 0, `Compose phải dừng khi thiếu ${name}`);
      assert.match(result.stderr, new RegExp(`Thiếu ${name}\\b`));
    });
  }

  test("không có Mailpit; app chờ migrate và vẫn chờ hạ tầng", async () => {
    const { services } = await productionJson();
    assert.equal(services.mailpit, undefined);
    for (const name of APPS) {
      const dependsOn = services[name].depends_on;
      assert.equal(dependsOn.mailpit, undefined, name);
      assert.equal(dependsOn.migrate.condition, "service_completed_successfully", name);
      assert.equal(dependsOn["minio-init"].condition, "service_completed_successfully", name);
      assert.equal(dependsOn.postgres.condition, "service_healthy", name);
    }
    for (const name of ["web", "worker"]) {
      assert.equal(services[name].environment.SMTP_HOST, "smtp.example.test", name);
    }
  });

  test("tắt đăng nhập giả lập và dữ liệu mẫu kể cả khi môi trường bật nhầm", async () => {
    const { services } = await productionJson({
      DEV_LOGIN_ENABLED: "true",
      SEED_DEMO_ACCOUNTS: "true",
      CLIENT_IP_SOURCE: "direct",
    });
    assert.equal(services.web.environment.DEV_LOGIN_ENABLED, "false");
    assert.equal(services.web.environment.CLIENT_IP_SOURCE, "forwarded");
    assert.equal(services.web.environment.TRUSTED_PROXY_IPS, "10.0.0.2");
    assert.equal(services.migrate.environment.SEED_DEMO_ACCOUNTS, "false");
  });

  test("app dùng khóa S3 riêng; bí mật chỉ tới tiến trình cần dùng", async () => {
    const { services } = await productionJson({ OPS_ALERT_URL: "https://hooks.example.test/x" });
    for (const name of APPS) {
      assert.equal(services[name].environment.S3_ACCESS_KEY_ID, "app-key", name);
      assert.equal(services[name].environment.WEB_ORIGIN, PRODUCTION_VARS.WEB_ORIGIN, name);
    }
    assert.equal(services.worker.environment.OPS_ALERT_URL, "https://hooks.example.test/x");
    for (const name of ["web", "realtime"]) {
      assert.equal(services[name].environment.OPS_ALERT_URL, undefined, name);
    }
    assert.equal(services.worker.environment.GOOGLE_CLIENT_SECRET, undefined);
  });

  test("image gắn tag phát hành; log có trần và RAM nằm trong 8 GB", async () => {
    const { services } = await productionJson();
    for (const name of [...APPS, "migrate"]) {
      assert.equal(services[name].image, `ud-nexus/${name}:v0.9.0`);
    }
    let total = 0;
    for (const [name, service] of Object.entries(services)) {
      const limit = Number(service.mem_limit);
      assert.ok(limit > 0, `${name} cần mem_limit`);
      if (service.restart !== undefined) {
        assert.equal(service.logging?.options?.["max-size"], "20m", name);
        total += limit;
      }
    }
    assert.ok(total <= 7.5 * 1024 ** 3, `Tổng mem_limit: ${total} byte`);
  });
});
