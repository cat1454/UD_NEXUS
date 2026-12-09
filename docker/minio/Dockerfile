# syntax=docker/dockerfile:1
# MinIO và mc cho môi trường cục bộ và CI (#209, ADR-10). MinIO đã ngừng phát hành image, còn image
# Chainguard bản miễn phí không tải được nữa (registry trả 403), nên build từ mã nguồn chính chủ.
# Hai repo upstream đã lưu trữ (archived): ghim tag RELEASE cuối cùng kèm SHA commit, build dừng nếu
# tag bị trỏ sang commit khác. Upstream không còn bản vá bảo mật: xem rủi ro và hướng thay ở ADR-10.

ARG GO_VERSION=1.24.8
ARG ALPINE_VERSION=3.22.2

FROM golang:${GO_VERSION}-alpine3.22 AS build
RUN apk add --no-cache git
ENV CGO_ENABLED=0 \
    GOFLAGS=-trimpath
WORKDIR /src

ARG MINIO_TAG=RELEASE.2025-10-15T17-29-55Z
ARG MINIO_COMMIT=9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a
RUN git clone --quiet --depth 1 --branch "${MINIO_TAG}" https://github.com/minio/minio.git minio \
 && test "$(git -C minio rev-parse HEAD)" = "${MINIO_COMMIT}"
# MINIO_RELEASE=RELEASE để `minio --version` in đúng dạng RELEASE.<thời điểm commit> như bản chính thức.
RUN --mount=type=cache,target=/root/.cache/go-build --mount=type=cache,target=/go/pkg/mod \
    cd minio \
 && go build -tags kqueue -ldflags "$(MINIO_RELEASE=RELEASE go run buildscripts/gen-ldflags.go)" -o /out/minio

ARG MC_TAG=RELEASE.2025-08-13T08-35-41Z
ARG MC_COMMIT=7394ce0dd2a80935aded936b09fa12cbb3cb8096
RUN git clone --quiet --depth 1 --branch "${MC_TAG}" https://github.com/minio/mc.git mc \
 && test "$(git -C mc rev-parse HEAD)" = "${MC_COMMIT}"
RUN --mount=type=cache,target=/root/.cache/go-build --mount=type=cache,target=/go/pkg/mod \
    cd mc \
 && go build -tags kqueue -ldflags "$(MC_RELEASE=RELEASE go run buildscripts/gen-ldflags.go)" -o /out/mc

FROM alpine:${ALPINE_VERSION}
# uid 65532 trùng với image Chainguard trước đây, để volume minio-data đã tạo vẫn ghi được.
RUN apk add --no-cache ca-certificates \
 && addgroup -S -g 65532 nonroot \
 && adduser -S -D -u 65532 -G nonroot -h /home/nonroot nonroot \
 && mkdir /data \
 && chown nonroot:nonroot /data
COPY --from=build /out/minio /out/mc /usr/bin/
USER nonroot
EXPOSE 9000 9001
ENTRYPOINT ["minio"]
