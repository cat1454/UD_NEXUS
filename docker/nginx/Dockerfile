# syntax=docker/dockerfile:1
# Reverse proxy OpenResty cho Staging (T-277).
# Đóng gói cấu hình vào image thay vì bind-mount tệp đơn để `docker compose up -d --build`
# tự thay container khi cấu hình đổi, tránh stale inode sau `actions/checkout`, và kiểm cú pháp
# ngay lúc build bằng `openresty -t`.

FROM openresty/openresty:1.27.1.2-alpine

COPY nginx.conf /usr/local/openresty/nginx/conf/nginx.conf
COPY staging.conf /etc/nginx/conf.d/default.conf

RUN /usr/local/openresty/bin/openresty -t
