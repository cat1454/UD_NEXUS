import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  platform: "node",
  target: "node22",
  format: "esm",
  // Gói nội bộ xuất mã nguồn TS nên phải gộp vào bản build; thư viện ngoài giữ trong node_modules.
  deps: { alwaysBundle: [/^@ud-nexus\//] },
  sourcemap: true,
});
