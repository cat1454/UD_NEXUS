# syntax=docker/dockerfile:1
# Image cho 3 tiến trình của UD_NEXUS (T-009). Docker Compose chọn target:
#   web       Next.js chạy bản standalone
#   node-app  Realtime hoặc Worker, chọn bằng build arg APP=realtime|worker
#   migrate   chạy một lần trước khi app khởi động trên staging: áp migration, seed danh mục (T-048)
# Cách đóng gói theo ADR-19: tsdown gộp gói nội bộ vào dist/, còn thư viện ngoài cài bằng
# `pnpm deploy --prod` nên image chỉ chứa phụ thuộc production của đúng app đó.

ARG NODE_VERSION=22.20.0

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV CI=true \
    NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
# Cài đúng bản pnpm ghi trong "packageManager" của package.json để không phải sửa hai nơi.
COPY package.json ./
RUN npm install --global --no-fund --no-audit "$(node -p "require('./package.json').packageManager")"

# Cài phụ thuộc theo lockfile. Tách bước fetch để Docker giữ cache khi chỉ mã nguồn thay đổi.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm fetch --frozen-lockfile --store-dir /pnpm-store
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --offline --store-dir /pnpm-store

# ---------- Web ----------
FROM deps AS web-build
ARG NEXT_PUBLIC_REALTIME_URL
RUN pnpm turbo run build --filter=@ud-nexus/web

FROM node:${NODE_VERSION}-bookworm-slim AS web
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
# Bản standalone giữ cấu trúc monorepo (apps/web/server.js); tệp tĩnh phải chép thêm.
COPY --from=web-build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=node:node /repo/apps/web/public ./apps/web/public
COPY --chown=node:node apps/web/cluster.mjs ./apps/web/cluster.mjs
USER node
EXPOSE 3000
# Mặc định một tiến trình, đặt WEB_PROCESSES để chạy nhiều tiến trình trên cùng cổng.
CMD ["node", "apps/web/cluster.mjs"]

# ---------- Realtime / Worker ----------
FROM deps AS node-app-build
ARG APP
RUN test -n "$APP" || (echo "Thiếu build arg APP (realtime hoặc worker)" >&2 && exit 1)
RUN pnpm turbo run build --filter="@ud-nexus/${APP}"
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm --filter "@ud-nexus/${APP}" deploy --prod --legacy --store-dir /pnpm-store /out

FROM node:${NODE_VERSION}-bookworm-slim AS node-app
ENV NODE_ENV=production
WORKDIR /app
COPY --from=node-app-build --chown=node:node /out/package.json ./package.json
COPY --from=node-app-build --chown=node:node /out/node_modules ./node_modules
COPY --from=node-app-build --chown=node:node /out/dist ./dist
USER node
CMD ["node", "dist/index.mjs"]

# ---------- Migration (staging) ----------
# Cần Prisma CLI và tsx (phụ thuộc dev) nên dựng từ deps thay vì image production gọn.
# Seed chạy lại an toàn: danh mục trường được upsert, tài khoản mẫu chỉ tạo khi SEED_DEMO_ACCOUNTS=true.
FROM deps AS migrate
# Schema engine của Prisma cần OpenSSL; image slim không có sẵn.
RUN apt-get update     && apt-get install --yes --no-install-recommends openssl     && rm -rf /var/lib/apt/lists/*
RUN pnpm --filter @ud-nexus/db db:generate
USER node
CMD ["sh", "-c", "pnpm --filter @ud-nexus/db db:migrate:deploy && pnpm --filter @ud-nexus/db db:seed"]
