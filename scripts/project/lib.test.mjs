import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  validatePlan,
  sprintIds,
  milestoneDueDate,
  capacityMatrix,
  renderTasksMarkdown,
  issueTitle,
  issueBody,
  issueLabels,
  labelDefinitions,
  taskIdFromTitle,
  topologicalTasks,
  taskPhase,
} from "./lib.mjs";

const PLAN_PATH = fileURLToPath(new URL("../../docs/project/plan.json", import.meta.url));
const realPlan = () => JSON.parse(readFileSync(PLAN_PATH, "utf8"));

function tinyPlan() {
  return {
    project: { name: "X", repo: "o/r", owner: "o", githubProjectTitle: "X", maxTaskHours: 4, demoDate: "2027-01-09" },
    sprints: [
      { id: "W1", name: "Tuần 1", start: "2026-12-08", end: "2026-12-14", capacityHours: 6 },
      { id: "W2", name: "Tuần 2", start: "2026-12-15", end: "2026-12-21", capacityHours: 6 },
    ],
    roles: [{ id: "TV1", name: "Dev", github: "" }],
    areas: [{ id: "core", name: "Lõi", color: "ededed" }],
    milestones: [
      { id: "M2", title: "Milestone 2 · MVP", sprints: ["W1"], goal: "g", exit: [] },
      { id: "M3", title: "Milestone 3", sprints: ["W2"], goal: "g", exit: [] },
    ],
    functionCatalog: { G01: "pilot", G02: "v1" },
    tasks: [
      { id: "T-01", title: "Một", milestone: "M2", sprint: "W1", owner: "TV1", area: "core", type: "feature", priority: "Cao", estimate: 3, functions: ["G01"], depends: [], done: ["xong"] },
      { id: "T-02", title: "Hai", milestone: "M3", sprint: "W2", owner: "TV1", area: "core", type: "dev-task", priority: "Thấp", estimate: 2, functions: ["G02"], depends: ["T-01"], done: ["xong"] },
    ],
  };
}
const errorsOf = (plan) => validatePlan(plan).errors.join("\n");

test("the committed plan.json has no validation errors and no overloaded week", () => {
  const { errors, warnings } = validatePlan(realPlan());
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

test("a minimal valid plan passes", () => {
  assert.deepEqual(validatePlan(tinyPlan()), { errors: [], warnings: [] });
});

test("rejects tasks above the hour limit", () => {
  const plan = tinyPlan();
  plan.tasks[0].estimate = 4.5;
  assert.match(errorsOf(plan), /T-01: 4.5 giờ vượt giới hạn 4 giờ/);
});

test("rejects unknown type, priority and missing acceptance criteria", () => {
  const plan = tinyPlan();
  Object.assign(plan.tasks[0], { type: "chore", priority: "Gấp", done: [] });
  const msg = errorsOf(plan);
  assert.match(msg, /loại chore/);
  assert.match(msg, /độ ưu tiên/);
  assert.match(msg, /thiếu tiêu chí hoàn thành/);
});

test("rejects duplicate task ids", () => {
  const plan = tinyPlan();
  plan.tasks[1].id = "T-01";
  plan.tasks[1].depends = [];
  assert.match(errorsOf(plan), /trùng mã task T-01/);
});

test("rejects unknown references", () => {
  const plan = tinyPlan();
  Object.assign(plan.tasks[0], { milestone: "M9", sprint: "W9", owner: "TV9", area: "nope" });
  const msg = errorsOf(plan);
  for (const part of ["milestone M9", "tuần W9", "vai trò TV9", "mảng nope"]) assert.match(msg, new RegExp(part));
});

test("rejects a dependency scheduled in a later week", () => {
  const plan = tinyPlan();
  plan.tasks[0].depends = ["T-02"];
  plan.tasks[1].depends = [];
  assert.match(errorsOf(plan), /T-01 phụ thuộc T-02 nhưng T-02 ở tuần sau/);
});

test("rejects dependency cycles and reports a self-dependency once", () => {
  const cyc = tinyPlan();
  Object.assign(cyc.tasks[1], { sprint: "W1", milestone: "M2" });
  cyc.tasks[0].depends = ["T-02"];
  assert.match(errorsOf(cyc), /vòng lặp phụ thuộc/);
  const self = tinyPlan();
  self.tasks[0].depends = ["T-01"];
  assert.equal(validatePlan(self).errors.filter((e) => e.includes("T-01")).length, 1);
});

test("rejects a catalog function that no task covers", () => {
  const plan = tinyPlan();
  plan.functionCatalog.G03 = "pilot";
  assert.match(errorsOf(plan), /G03 chưa có task/);
});

test("rejects a task week outside its milestone weeks", () => {
  const plan = tinyPlan();
  plan.tasks[0].sprint = "W2";
  assert.match(errorsOf(plan), /T-01 ở W2 nằm ngoài các tuần của M2/);
});

test("validates week dates, order and capacity", () => {
  const bad = tinyPlan();
  bad.sprints[0].end = "2026-02-30";
  assert.match(errorsOf(bad), /W1: start\/end/);
  const overlap = tinyPlan();
  overlap.sprints[1].start = "2026-12-14";
  assert.match(errorsOf(overlap), /W2: bắt đầu trước khi tuần trước kết thúc/);
  const cap = tinyPlan();
  cap.sprints[0].capacityHours = 0;
  assert.match(errorsOf(cap), /capacityHours/);
});

test("warns when an owner exceeds week capacity", () => {
  const plan = tinyPlan();
  plan.tasks.push({ ...plan.tasks[0], id: "T-03", estimate: 4, functions: [] });
  const { errors, warnings } = validatePlan(plan);
  assert.deepEqual(errors, []);
  assert.match(warnings.join("\n"), /TV1 ở W1: 7 giờ > 6/);
});

test("supports uneven role shares and validates that shares sum to 1", () => {
  const plan = tinyPlan();
  plan.roles = [
    { id: "TV1", name: "Lead", github: "", share: 0.75 },
    { id: "TV2", name: "Support", github: "", share: 0.25 },
  ];
  // Tổng sức chứa W1 = 6 * 2 = 12h → TV1 ≤ 9h, TV2 ≤ 3h
  plan.tasks.push({ ...plan.tasks[0], id: "T-03", owner: "TV1", estimate: 4, functions: [] }); // TV1 = 7h ≤ 9h (ok)
  plan.tasks.push({ ...plan.tasks[0], id: "T-04", owner: "TV2", estimate: 4, functions: [] }); // TV2 = 4h > 3h (warn)
  const { errors, warnings } = validatePlan(plan);
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /TV2 ở W1: 4 giờ > 3/);

  plan.roles[1].share = 0.1;
  assert.match(errorsOf(plan), /tổng roles\[\]\.share phải bằng 1/);
});

test("reports structural problems instead of throwing", () => {
  for (const key of ["sprints", "milestones", "roles", "areas", "tasks", "project"]) {
    const plan = tinyPlan();
    delete plan[key];
    let result;
    assert.doesNotThrow(() => (result = validatePlan(plan)), `thiếu ${key}`);
    assert.match(result.errors.join("\n"), new RegExp(key));
  }
});

test("validates label colors, GitHub handles and catalog phases", () => {
  const plan = tinyPlan();
  plan.areas[0].color = "red";
  plan.roles[0].github = "not a handle!";
  plan.functionCatalog.G02 = "later";
  const msg = errorsOf(plan);
  assert.match(msg, /màu/);
  assert.match(msg, /tài khoản GitHub/);
  assert.match(msg, /G02: giai đoạn/);
});

test("rejects values that cannot become GitHub Project options", () => {
  const plan = tinyPlan();
  plan.roles[0].name = "Nguyễn A, Trưởng nhóm";
  plan.roles[0].member = "Nguyễn A, B";
  plan.areas.push({ id: "core2", name: "Lõi", color: "ededed" });
  plan.sprints[0].id = "W,1";
  const msg = errorsOf(plan);
  assert.match(msg, /vai trò TV1: tên không được chứa dấu phẩy/);
  assert.match(msg, /vai trò TV1: tên thành viên không được chứa dấu phẩy/);
  assert.match(msg, /trùng tên mảng "Lõi"/);
  assert.match(msg, /tuần W,1: mã không được chứa dấu phẩy/);
});

test("requires unique milestone titles", () => {
  const plan = tinyPlan();
  plan.milestones[1].title = plan.milestones[0].title;
  assert.match(errorsOf(plan), /trùng tiêu đề milestone/);
  const missing = tinyPlan();
  delete missing.milestones[0].title;
  assert.match(errorsOf(missing), /M2 thiếu tiêu đề/);
});

test("validates capacity even when a week has bad dates", () => {
  const plan = tinyPlan();
  Object.assign(plan.sprints[0], { start: "bad", capacityHours: -1 });
  const msg = errorsOf(plan);
  assert.match(msg, /W1: start\/end/);
  assert.match(msg, /W1: capacityHours/);
});

test("markdown cells keep tables intact when text contains pipes or newlines", () => {
  const plan = tinyPlan();
  plan.tasks[0].title = "Dòng 1\nDòng 2 | cột";
  const md = renderTasksMarkdown(plan);
  const row = md.split("\n").find((l) => l.startsWith("| T-01 |"));
  assert.ok(row.includes("Dòng 1<br>Dòng 2 \\| cột"), row);
});

test("phase is derived from the functions a task covers", () => {
  const plan = tinyPlan();
  assert.equal(taskPhase(plan.tasks[0], plan), "pilot");
  assert.equal(taskPhase(plan.tasks[1], plan), "v1");
  assert.equal(taskPhase({ functions: [] }, plan), null);
  assert.equal(taskPhase({ functions: ["G01", "G02"] }, plan), "pilot");
});

test("week ids, due dates and capacity matrix", () => {
  const plan = tinyPlan();
  assert.deepEqual(sprintIds(plan), ["W1", "W2"]);
  assert.equal(milestoneDueDate(plan, plan.milestones[1]), "2026-12-21");
  assert.deepEqual(capacityMatrix(plan), { TV1: { W1: 3, W2: 2 } });
});

test("topological order puts dependencies first and keeps plan order otherwise", () => {
  const plan = tinyPlan();
  Object.assign(plan.tasks[1], { sprint: "W1", milestone: "M2", depends: [] });
  plan.tasks[0].depends = ["T-02"];
  assert.deepEqual(topologicalTasks(plan).map((t) => t.id), ["T-02", "T-01"]);
  assert.deepEqual(topologicalTasks(tinyPlan()).map((t) => t.id), ["T-01", "T-02"]);
});

test("rendered markdown lists every task and is marked as generated", () => {
  const plan = realPlan();
  const md = renderTasksMarkdown(plan);
  assert.match(md, /TỰ SINH/);
  for (const t of plan.tasks) {
    const label = t.issue ? `[${t.id}](https://github.com/${plan.project.repo}/issues/${t.issue})` : t.id;
    assert.ok(md.includes(`| ${label} |`), `thiếu ${t.id}`);
  }
});

test("issue title carries the task id and function codes, and round-trips", () => {
  const title = issueTitle(tinyPlan().tasks[0]);
  assert.equal(title, "[T-01] Một (G01)");
  assert.equal(taskIdFromTitle(title), "T-01");
  assert.equal(taskIdFromTitle("Không có mã"), null);
});

test("issue body links dependencies, shows hours, priority and optional design context", () => {
  const plan = tinyPlan();
  const body = issueBody(plan.tasks[1], plan, { "T-01": 7 });
  assert.match(body, /#7 \(T-01\)/);
  assert.match(body, /2 giờ/);
  assert.match(body, /Ưu tiên:\*\* Thấp/);
  assert.match(body, /- \[ \] xong/);

  const design = {
    analysis: { rules: [["QT3", "G01", "cách làm", "bước", "ca lỗi"]] },
    api: { endpoints: [{ id: "API-01", functions: ["G01"], rules: ["QT1"], method: "GET", path: "/api/v1/competitions", title: "Danh sách cuộc thi" }] },
    ui: { screens: [{ id: "SC-01", functions: ["G01"], route: "/competitions", name: "Cổng cuộc thi", layout: "Mobile-first", wireframe: "wireframes/01-cong-cuoc-thi.html" }] },
  };
  const feTask = { ...plan.tasks[0], scope: "fe" };
  const richBody = issueBody(feTask, plan, {}, design);
  assert.match(richBody, /QT1, QT3/);
  assert.match(richBody, /`API-01` `GET \/api\/v1\/competitions`/);
  assert.match(richBody, /`SC-01` `\/competitions`.*wireframes\/01-cong-cuoc-thi\.html/);
});

test("issue labels follow standard 6-label taxonomy (feature/bug/chore + fe/be or docs)", () => {
  const plan = tinyPlan();
  assert.deepEqual(issueLabels(plan.tasks[0], plan), ["feature", "be"]);
  assert.deepEqual(issueLabels(plan.tasks[1], plan), ["chore", "be"]);
  assert.deepEqual(issueLabels({ ...plan.tasks[0], scope: "fe" }, plan), ["feature", "fe"]);
  assert.deepEqual(issueLabels({ ...plan.tasks[0], scope: "fullstack" }, plan), ["feature", "be", "fe"]);
  assert.deepEqual(issueLabels({ ...plan.tasks[1], scope: "docs" }, plan), ["docs"]);
  const names = labelDefinitions(plan).map((l) => l.name);
  assert.deepEqual(names, ["feature", "bug", "chore", "fe", "be", "docs"]);
});
