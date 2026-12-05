import { test } from "node:test";
import assert from "node:assert/strict";
import { syncToGitHub } from "./sync.mjs";

function plan() {
  return {
    project: { name: "X", repo: "o/r", owner: "o", githubProjectTitle: "Kế hoạch X", maxTaskHours: 4, specFile: "spec.xlsx" },
    sprints: [
      { id: "W1", name: "Tuần 1", start: "2027-01-04", end: "2027-01-10", capacityHours: 10 },
      { id: "W2", name: "Tuần 2", start: "2027-01-11", end: "2027-01-31", capacityHours: 10 },
    ],
    roles: [{ id: "P1", name: "Dev", github: "dev1" }],
    areas: [{ id: "core", name: "Lõi", color: "ededed" }],
    milestones: [{ id: "M0", title: "M0 · A", sprints: ["W1", "W2"], goal: "Mục tiêu", exit: [] }],
    functionCatalog: { G01: "pilot" },
    tasks: [
      { id: "T-01", title: "Một", milestone: "M0", sprint: "W1", owner: "P1", area: "core", type: "feature", priority: "Cao", estimate: 1, functions: ["G01"], depends: [], done: ["xong"] },
      { id: "T-02", title: "Hai", milestone: "M0", sprint: "W2", owner: "P1", area: "core", type: "dev-task", priority: "Thấp", estimate: 2, functions: [], depends: ["T-01"], done: ["xong"] },
    ],
  };
}

/** gh giả: trả lời lệnh đọc theo trạng thái, ghi lại mọi lệnh. */
function fakeGh(state) {
  const calls = [];
  let nextIssue = state.nextIssue ?? 10;
  let nextItem = 1;
  const gh = (args) => {
    calls.push(args);
    const cmd = args.slice(0, 2).join(" ");
    if (cmd === "label list") return JSON.stringify(state.labels.map((name) => ({ name })));
    if (args[0] === "api" && !args.includes("POST")) return JSON.stringify(state.milestones.map((title) => ({ title })));
    if (args[0] === "api") return "{}";
    if (cmd === "issue list") return JSON.stringify(state.issues);
    if (cmd === "issue create") {
      const n = nextIssue++;
      return `https://github.com/o/r/issues/${n}\n`;
    }
    if (cmd === "label create") return "";
    if (cmd === "project list") {
      if (state.noProjectScope) throw new Error("gh project list thất bại: missing required scopes [read:project]");
      return JSON.stringify({ projects: state.project ? [{ number: 3, title: "Kế hoạch X" }] : [] });
    }
    if (cmd === "project create") return JSON.stringify({ number: 3, id: "PVT_new" });
    if (cmd === "project link") return "";
    if (cmd === "project view") return JSON.stringify({ id: "PVT_1" });
    if (cmd === "project field-list") return JSON.stringify({ fields: state.fields });
    if (cmd === "project field-create") {
      const name = args[args.indexOf("--name") + 1];
      const opts = args.includes("--single-select-options") ? args[args.indexOf("--single-select-options") + 1].split(",") : [];
      const field = { id: `F_${name}`, name, options: opts.map((o, i) => ({ id: `O_${name}_${i}`, name: o })) };
      state.fields.push(field);
      return JSON.stringify(field);
    }
    if (cmd === "project item-list") return JSON.stringify({ items: state.items ?? [] });
    if (cmd === "project item-add") return JSON.stringify({ id: `ITEM_${nextItem++}` });
    if (cmd === "project item-edit") {
      const id = args[args.indexOf("--id") + 1];
      if (state.failEdit?.has(id)) throw new Error("gh project item-edit thất bại: rate limit");
      if (state.failStatus && args.includes("F_Status")) throw new Error("gh project item-edit thất bại: Status");
      return "{}";
    }
    throw new Error(`lệnh chưa giả lập: ${args.join(" ")}`);
  };
  return { gh, calls };
}

const writes = (calls) =>
  calls.filter((a) => ["create", "item-add", "item-edit", "link", "field-create"].includes(a[1]) || (a[0] === "api" && a.includes("POST")));

test("dry-run reads state but writes nothing", async () => {
  const { gh, calls } = fakeGh({ labels: [], milestones: [], issues: [], fields: [] });
  const report = await syncToGitHub({ plan: plan(), gh, apply: false, withProject: true, log: () => {} });
  assert.deepEqual(writes(calls), []);
  assert.equal(report.issues.toCreate, 2);
  assert.ok(report.labels.toCreate > 0);
  assert.equal(report.milestones.toCreate, 1);
  assert.equal(report.project.itemsToAdd, 2, "Project chưa có thì mọi task đều sẽ được thêm");
});

test("apply creates only what is missing and links dependencies to issue numbers", async () => {
  const state = {
    labels: ["feature"],
    milestones: [],
    issues: [{ number: 5, title: "[T-01] Một (G01)", url: "https://github.com/o/r/issues/5" }],
    fields: [],
    project: true,
  };
  const { gh, calls } = fakeGh(state);
  const report = await syncToGitHub({ plan: plan(), gh, apply: true, withProject: false, log: () => {} });

  const created = calls.filter((a) => a[0] === "issue" && a[1] === "create");
  assert.equal(created.length, 1, "chỉ tạo T-02");
  const args = created[0];
  assert.equal(args[args.indexOf("--title") + 1], "[T-02] Hai");
  assert.match(args[args.indexOf("--body") + 1], /#5 \(T-01\)/);
  assert.equal(args[args.indexOf("--milestone") + 1], "M0 · A");
  assert.equal(args[args.indexOf("--assignee") + 1], "dev1");

  assert.ok(!calls.some((a) => a[1] === "create" && a[0] === "label" && a[2] === "feature"), "không tạo lại nhãn đã có");
  const msPost = calls.find((a) => a[0] === "api" && a.includes("POST"));
  assert.ok(msPost.includes("due_on=2027-01-31T23:59:59Z"));
  assert.equal(report.issues.created, 1);
});

test("project sync creates missing fields, adds items and sets field values", async () => {
  const state = { labels: [], milestones: ["M0 · A"], issues: [], fields: [{ id: "F_Status", name: "Status", options: [] }], project: true };
  const { gh, calls } = fakeGh(state);
  await syncToGitHub({ plan: plan(), gh, apply: true, withProject: true, log: () => {} });

  const fieldNames = calls.filter((a) => a[1] === "field-create").map((a) => a[a.indexOf("--name") + 1]);
  assert.deepEqual(fieldNames.sort(), ["Độ ưu tiên", "Mảng", "Phụ trách", "Target date", "Tuần", "Ước lượng (giờ)"].sort());
  assert.equal(calls.filter((a) => a[1] === "item-add").length, 2);
  const edits = calls.filter((a) => a[1] === "item-edit");
  assert.equal(edits.length, 2 * 6);
  const sprintEdit = edits.find((a) => a.includes("F_Tuần") && a.includes("ITEM_1"));
  assert.equal(sprintEdit[sprintEdit.indexOf("--single-select-option-id") + 1], "O_Tuần_0");
  const targetDateEdit = edits.find((a) => a.includes("F_Target date") && a.includes("ITEM_1"));
  assert.equal(targetDateEdit[targetDateEdit.indexOf("--date") + 1], "2027-01-10");
  const estimateEdit = edits.find((a) => a.includes("F_Ước lượng (giờ)") && a.includes("ITEM_2"));
  assert.equal(estimateEdit[estimateEdit.indexOf("--number") + 1], "2");
});

test("project sync skips field edits for items already on the board", async () => {
  const state = {
    labels: [],
    milestones: ["M0 · A"],
    issues: [
      { number: 5, title: "[T-01] Một (G01)", url: "https://github.com/o/r/issues/5" },
      { number: 6, title: "[T-02] Hai", url: "https://github.com/o/r/issues/6" },
    ],
    fields: [],
    project: true,
    items: [{ id: "ITEM_old", content: { url: "https://github.com/o/r/issues/5" } }],
  };
  const { gh, calls } = fakeGh(state);
  await syncToGitHub({ plan: plan(), gh, apply: true, withProject: true, log: () => {} });
  assert.equal(calls.filter((a) => a[1] === "item-add").length, 1, "chỉ thêm T-02");
  assert.ok(!calls.some((a) => a[1] === "item-edit" && a.includes("ITEM_old")));
});

test("a failed field edit is reported and does not stop other tasks", async () => {
  const state = { labels: [], milestones: ["M0 · A"], issues: [], fields: [], project: true, failEdit: new Set(["ITEM_1"]) };
  const { gh, calls } = fakeGh(state);
  const report = await syncToGitHub({ plan: plan(), gh, apply: true, withProject: true, log: () => {} });
  assert.deepEqual(report.project.failed, ["T-01"]);
  assert.ok(calls.some((a) => a[1] === "item-edit" && a.includes("ITEM_2")), "T-02 vẫn được đặt trường");
});

test("refreshFields re-sets fields for items already on the board", async () => {
  const state = {
    labels: [],
    milestones: ["M0 · A"],
    issues: [{ number: 5, title: "[T-01] Một (G01)", url: "https://github.com/o/r/issues/5" }],
    fields: [],
    project: true,
    items: [{ id: "ITEM_old", content: { repository: "o/r", number: 5 } }],
  };
  const plain = fakeGh(structuredClone(state));
  await syncToGitHub({ plan: plan(), gh: plain.gh, apply: true, withProject: true, log: () => {} });
  assert.equal(plain.calls.filter((a) => a[1] === "item-add").length, 1, "khớp item theo repository + number khi thiếu url");
  assert.ok(!plain.calls.some((a) => a[1] === "item-edit" && a.includes("ITEM_old")));

  const refresh = fakeGh(structuredClone(state));
  await syncToGitHub({ plan: plan(), gh: refresh.gh, apply: true, withProject: true, refreshFields: true, log: () => {} });
  assert.equal(refresh.calls.filter((a) => a[1] === "item-edit" && a.includes("ITEM_old")).length, 6);
});

test("stops instead of duplicating when the issue list may be truncated", async () => {
  const many = Array.from({ length: 1000 }, (_, i) => ({ number: i + 1, title: `Issue ${i}`, url: `u${i}` }));
  const { gh, calls } = fakeGh({ labels: [], milestones: [], issues: many, fields: [] });
  await assert.rejects(syncToGitHub({ plan: plan(), gh, apply: true, withProject: false, log: () => {} }), /1000 issue/);
  assert.ok(!calls.some((a) => a[0] === "issue" && a[1] === "create"));
});

test("explains the missing project scope", async () => {
  const { gh } = fakeGh({ labels: [], milestones: ["M0 · A"], issues: [], fields: [], noProjectScope: true });
  await assert.rejects(syncToGitHub({ plan: plan(), gh, apply: false, withProject: true, log: () => {} }), /gh auth refresh -s project.*--no-project/s);
});

test("new items land in the Backlog column when the board has one", async () => {
  const state = {
    labels: [], milestones: ["M0 · A"], issues: [], project: true,
    fields: [{ id: "F_Status", name: "Status", options: [{ id: "O_todo", name: "Todo" }, { id: "O_backlog", name: "BACKLOGS" }] }],
  };
  const { gh, calls } = fakeGh(state);
  await syncToGitHub({ plan: plan(), gh, apply: true, withProject: true, log: () => {} });
  const statusEdits = calls.filter((a) => a[1] === "item-edit" && a.includes("F_Status"));
  assert.equal(statusEdits.length, 2);
  assert.ok(statusEdits.every((a) => a.includes("O_backlog")));
});

test("warns once when the board has no Backlog column", async () => {
  const state = { labels: [], milestones: ["M0 · A"], issues: [], project: true, fields: [{ id: "F_Status", name: "Status", options: [{ id: "O_todo", name: "Todo" }] }] };
  const { gh } = fakeGh(state);
  const logs = [];
  await syncToGitHub({ plan: plan(), gh, apply: true, withProject: true, log: (m) => logs.push(m) });
  assert.equal(logs.filter((m) => /Backlog/.test(m) && /Cảnh báo/.test(m)).length, 1);
});

test("a failed Status edit does not block the other fields", async () => {
  const state = {
    labels: [], milestones: ["M0 · A"], issues: [], project: true, failStatus: true,
    fields: [{ id: "F_Status", name: "Status", options: [{ id: "O_backlog", name: "Backlog" }] }],
  };
  const { gh, calls } = fakeGh(state);
  const report = await syncToGitHub({ plan: plan(), gh, apply: true, withProject: true, log: () => {} });
  const fieldEdits = calls.filter((a) => a[1] === "item-edit" && !a.includes("F_Status"));
  assert.equal(fieldEdits.length, 2 * 6);
  assert.deepEqual(report.project.failed, ["T-01", "T-02"], "lỗi Status vẫn được báo để chạy lại");
});

test("items the token cannot read are skipped instead of aborting", async () => {
  const state = {
    labels: [], milestones: ["M0 · A"], fields: [], project: true,
    issues: [{ number: 5, title: "[T-01] Một (G01)", url: "https://github.com/o/r/issues/5" }],
    items: [{ id: "ITEM_hidden" }, { id: "ITEM_old", content: { url: "https://github.com/o/r/issues/5" } }],
  };
  const { gh } = fakeGh(state);
  const logs = [];
  await syncToGitHub({ plan: plan(), gh, apply: true, withProject: true, log: (m) => logs.push(m) });
  assert.ok(logs.some((m) => m.includes("ITEM_hidden")));
});

test("refuses to sync an invalid plan", async () => {
  const bad = plan();
  bad.tasks[1].depends = ["T-99"];
  const { gh } = fakeGh({ labels: [], milestones: [], issues: [], fields: [] });
  await assert.rejects(syncToGitHub({ plan: bad, gh, apply: true, withProject: false, log: () => {} }), /T-99/);
});
