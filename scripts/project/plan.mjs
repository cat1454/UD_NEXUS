#!/usr/bin/env node
// CLI quản lý kế hoạch dự án.
//   node scripts/project/plan.mjs validate              Kiểm tra plan.json
//   node scripts/project/plan.mjs render [--check]      Sinh docs/project/02-tasks.md (--check: chỉ báo lệch, dùng trong CI)
//   node scripts/project/plan.mjs sync [--apply] [--no-project] [--refresh-fields[=T-01,T-02]]
//                                                        --refresh-fields: đặt lại trường Project cho item đã có trên bảng
//                                                        (không kèm mã = mọi item, sẽ ghi đè chỉnh tay).
//                                                        Đồng bộ lên GitHub. Mặc định CHẠY THỬ (chỉ đọc, in việc sẽ làm).

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validatePlan, renderTasksMarkdown } from "./lib.mjs";
import { syncToGitHub } from "./sync.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PLAN = `${ROOT}docs/project/plan.json`;
const TASKS_MD = `${ROOT}docs/project/02-tasks.md`;
const DESIGN_DATA = `${ROOT}docs/design/data`;

function loadPlan() {
  try {
    return JSON.parse(readFileSync(PLAN, "utf8"));
  } catch (err) {
    throw new Error(`Không đọc được ${PLAN}: ${err.message}`);
  }
}

function loadDesign() {
  const readOpt = (name) => {
    const p = `${DESIGN_DATA}/${name}.json`;
    return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
  };
  const analysis = readOpt("analysis");
  const api = readOpt("api");
  const ui = readOpt("ui");
  return analysis || api || ui ? { analysis, api, ui } : null;
}

function gh(args) {
  try {
    return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    const detail = (err.stderr || err.message || "").toString().trim();
    throw new Error(`gh ${args.slice(0, 2).join(" ")} thất bại: ${detail}`);
  }
}

function cmdValidate() {
  const { errors, warnings } = validatePlan(loadPlan());
  for (const w of warnings) console.warn(`cảnh báo: ${w}`);
  for (const e of errors) console.error(`lỗi: ${e}`);
  if (errors.length) return 1;
  console.log(`plan.json hợp lệ${warnings.length ? ` (${warnings.length} cảnh báo)` : ""}.`);
  return 0;
}

function cmdRender(check) {
  const plan = loadPlan();
  const { errors } = validatePlan(plan);
  if (errors.length) {
    console.error("plan.json chưa hợp lệ, chạy `validate` để xem lỗi.");
    return 1;
  }
  const md = renderTasksMarkdown(plan);
  const normalize = (s) => s.replace(/\r\n/g, "\n");
  if (check) {
    const current = existsSync(TASKS_MD) ? readFileSync(TASKS_MD, "utf8") : "";
    if (normalize(current) !== normalize(md)) {
      console.error("docs/project/02-tasks.md lệch với plan.json. Chạy: node scripts/project/plan.mjs render");
      return 1;
    }
    console.log("02-tasks.md khớp với plan.json.");
    return 0;
  }
  writeFileSync(TASKS_MD, md, "utf8");
  console.log("Đã ghi docs/project/02-tasks.md");
  return 0;
}

function parseRefresh(flags) {
  const flag = flags.find((f) => f === "--refresh-fields" || f.startsWith("--refresh-fields="));
  if (!flag) return false;
  if (flag === "--refresh-fields") return true;
  const ids = flag.slice("--refresh-fields=".length).split(",").map((s) => s.trim()).filter(Boolean);
  const bad = ids.find((id) => !/^T-\d{2,3}$/.test(id));
  if (bad || ids.length === 0) throw new Error(`Mã task không hợp lệ trong --refresh-fields: ${bad ?? "(trống)"}`);
  return ids;
}

async function cmdSync(apply, withProject, refreshFields) {
  const plan = loadPlan();
  const design = loadDesign();
  if (!apply) console.log("CHẠY THỬ: chỉ đọc GitHub và in việc sẽ làm. Thêm --apply để thực hiện.\n");
  const report = await syncToGitHub({ plan, design, gh, apply, withProject, refreshFields, log: (m) => console.log(m) });
  console.log("\nTóm tắt:");
  console.log(`  Nhãn:      ${apply ? `đã tạo ${report.labels.created}` : `sẽ tạo ${report.labels.toCreate}`}`);
  console.log(`  Milestone: ${apply ? `đã tạo ${report.milestones.created}` : `sẽ tạo ${report.milestones.toCreate}`}`);
  console.log(`  Issue:     ${apply ? `đã tạo ${report.issues.created}` : `sẽ tạo ${report.issues.toCreate}`}`);
  if (withProject) console.log(`  Project:   ${apply ? `đã thêm ${report.project.itemsAdded} item` : `sẽ thêm ${report.project.itemsToAdd} item`}`);
  if (report.project.failed.length) {
    console.log(`  Lỗi:       ${report.project.failed.join(", ")} (xem lệnh chạy lại ở trên)`);
    return 1;
  }
  return 0;
}

async function main(argv) {
  const [command, ...flags] = argv;
  switch (command) {
    case "validate":
      return cmdValidate();
    case "render":
      return cmdRender(flags.includes("--check"));
    case "sync":
      return cmdSync(flags.includes("--apply"), !flags.includes("--no-project"), parseRefresh(flags));
    default:
      console.log("Cách dùng: node scripts/project/plan.mjs <validate | render [--check] | sync [--apply] [--no-project] [--refresh-fields[=T-01,...]]>");
      return command ? 1 : 0;
  }
}

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
