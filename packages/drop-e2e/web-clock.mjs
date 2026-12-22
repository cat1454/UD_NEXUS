// Nạp riêng trong tiến trình Next standalone của test. Timer mạng vẫn chạy theo thời gian thật.
import { mock } from "node:test";

mock.timers.enable({ apis: ["Date"] });
process.on("message", (time) => {
  mock.timers.setTime(time);
  process.send(Date.now());
});
process.on("disconnect", () => process.exit(0));
