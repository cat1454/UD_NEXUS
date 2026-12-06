// Đồng bộ kế hoạch (plan.json) lên GitHub: nhãn, milestone, issue và GitHub Project.
// Mọi lệnh đi qua hàm `gh(args)` (gọi GitHub CLI) để có thể kiểm thử bằng bản giả.
// Chỉ TẠO cái còn thiếu, không sửa hay xóa issue đã có (tránh ghi đè thảo luận của nhóm).

import {
  validatePlan,
  sprintIds,
  milestoneDueDate,
  issueTitle,
  issueBody,
  issueLabels,
  labelDefinitions,
  taskIdFromTitle,
  topologicalTasks,
  PRIORITIES,
} from "./lib.mjs";

const MILESTONE_PAGE = 100;
const ISSUE_LIMIT = 1000;
const ITEM_LIMIT = 1000;

const parseJson = (text, what) => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Không đọc được JSON từ GitHub CLI (${what}): ${String(text).slice(0, 200)}`);
  }
};

export function projectFields(plan) {
  const roleLabel = (id) => {
    const r = plan.roles.find((x) => x.id === id);
    return r.member ? `${r.id} · ${r.member}` : `${r.id} · ${r.name}`;
  };
  const areaName = (id) => plan.areas.find((a) => a.id === id).name;
  const sprintEnd = (id) => plan.sprints.find((s) => s.id === id)?.end ?? "";
  // Tên "Tuần" (không dùng "Sprint") để không đụng trường Sprint có sẵn trên board cũ.
  return [
    { name: "Tuần", type: "SINGLE_SELECT", options: sprintIds(plan), value: (t) => t.sprint },
    { name: "Target date", type: "DATE", value: (t) => sprintEnd(t.sprint) },
    { name: "Độ ưu tiên", type: "SINGLE_SELECT", options: PRIORITIES, value: (t) => t.priority },
    { name: "Mảng", type: "SINGLE_SELECT", options: plan.areas.map((a) => a.name), value: (t) => areaName(t.area) },
    { name: "Phụ trách", type: "SINGLE_SELECT", options: plan.roles.map((r) => roleLabel(r.id)), value: (t) => roleLabel(t.owner) },
    { name: "Ước lượng (giờ)", type: "NUMBER", value: (t) => Number(t.estimate) },
  ];
}

/** Item mới thêm vào board được đặt Status = cột Backlog (nếu board có cột tên chứa "backlog"). */
function setBacklogStatus(ctx, projectId, itemId, fields) {
  const status = fields.find((f) => f.name === "Status");
  const backlog = (status?.options ?? []).find((o) => /backlog/i.test(o.name));
  if (!backlog) {
    if (status && !ctx.warned.has("no-backlog")) {
      ctx.log('Cảnh báo: cột Status của board chưa có lựa chọn "Backlog"; item mới để Status trống. Thêm cột Backlog theo docs/project/07-github.md.');
      ctx.warned.add("no-backlog");
    }
    return;
  }
  ctx.write(
    ["project", "item-edit", "--id", itemId, "--project-id", projectId, "--field-id", status.id, "--single-select-option-id", backlog.id],
    `Status = ${backlog.name}`,
  );
}

function syncLabels(ctx) {
  const { plan, gh, write, report } = ctx;
  const have = new Set(parseJson(gh(["label", "list", "--repo", plan.project.repo, "--json", "name", "--limit", "500"]), "label list").map((l) => l.name.toLowerCase()));
  const missing = labelDefinitions(plan).filter((l) => !have.has(l.name.toLowerCase()));
  report.labels.toCreate = missing.length;
  for (const l of missing) {
    write(["label", "create", l.name, "--repo", plan.project.repo, "--color", l.color, "--description", l.description], `tạo nhãn ${l.name}`);
    if (ctx.apply) report.labels.created++;
  }
}

function syncMilestones(ctx) {
  const { plan, gh, write, report } = ctx;
  const repo = plan.project.repo;
  const listed = parseJson(gh(["api", `repos/${repo}/milestones?state=all&per_page=${MILESTONE_PAGE}`]), "milestones");
  if (listed.length >= MILESTONE_PAGE) {
    throw new Error(`Repo có từ ${MILESTONE_PAGE} milestone trở lên, script chưa phân trang nên dừng để tránh tạo trùng.`);
  }
  const have = new Set(listed.map((m) => m.title));
  const missing = plan.milestones.filter((m) => !have.has(m.title));
  report.milestones.toCreate = missing.length;
  for (const m of missing) {
    const args = ["api", `repos/${repo}/milestones`, "-X", "POST", "-f", `title=${m.title}`, "-f", `description=${m.goal}`];
    const due = milestoneDueDate(plan, m);
    if (due) args.push("-f", `due_on=${due}T23:59:59Z`);
    write(args, `tạo milestone ${m.title}${due ? ` (hạn ${due})` : ""}`);
    if (ctx.apply) report.milestones.created++;
  }
}

function syncIssues(ctx) {
  const { plan, gh, write, report } = ctx;
  const repo = plan.project.repo;
  const listed = parseJson(gh(["issue", "list", "--repo", repo, "--state", "all", "--limit", String(ISSUE_LIMIT), "--json", "number,title,url"]), "issue list");
  if (listed.length >= ISSUE_LIMIT) {
    // Danh sách có thể bị cắt (cũ nhất bị bỏ) → issue [T-xx] cũ sẽ bị tạo trùng. Dừng thay vì đoán.
    throw new Error(`Repo có từ ${ISSUE_LIMIT} issue trở lên, không chắc đọc đủ issue [T-xx] nên dừng để tránh tạo trùng.`);
  }
  const byTask = new Map();
  for (const issue of listed) {
    const id = taskIdFromTitle(issue.title);
    if (id && !byTask.has(id)) byTask.set(id, { number: issue.number, url: issue.url, isNew: false });
  }
  const numberById = Object.fromEntries([...byTask].map(([id, v]) => [id, v.number]));
  const roles = new Map(plan.roles.map((r) => [r.id, r]));
  const msTitle = new Map(plan.milestones.map((m) => [m.id, m.title]));
  report.issues.toCreate = plan.tasks.filter((t) => !byTask.has(t.id)).length;

  // Tạo theo thứ tự phụ thuộc để phần "Phụ thuộc" trong issue luôn trỏ được tới số issue.
  for (const task of topologicalTasks(plan)) {
    if (byTask.has(task.id)) continue;
    const args = ["issue", "create", "--repo", repo, "--title", issueTitle(task), "--body", issueBody(task, plan, numberById, ctx.design), "--milestone", msTitle.get(task.milestone)];
    for (const label of issueLabels(task, plan)) args.push("--label", label);
    const assignee = roles.get(task.owner)?.github;
    if (assignee) args.push("--assignee", assignee);
    const out = write(args, `tạo issue ${issueTitle(task)}`);
    if (!ctx.apply) continue;
    const url = String(out).trim().split(/\s+/).pop();
    const number = Number(/\/issues\/(\d+)$/.exec(url)?.[1]);
    if (!number) throw new Error(`Không đọc được số issue vừa tạo cho ${task.id}: ${out}`);
    byTask.set(task.id, { number, url, isNew: true });
    numberById[task.id] = number;
    report.issues.created++;
  }
  return byTask;
}

function ensureProject(ctx) {
  const { plan, gh, write, log } = ctx;
  const { owner, repo, githubProjectTitle: title } = plan.project;
  if (plan.project.githubProjectNumber) return plan.project.githubProjectNumber;
  let listed;
  try {
    listed = parseJson(gh(["project", "list", "--owner", owner, "--format", "json", "--limit", "100"]), "project list");
  } catch (err) {
    throw new Error(`Không đọc được GitHub Project (${err.message}). Cấp quyền bằng "gh auth refresh -s project", hoặc chạy với --no-project.`);
  }
  const found = (listed.projects ?? []).find((p) => p.title === title);
  if (found) return found.number;
  const out = write(["project", "create", "--owner", owner, "--title", title, "--format", "json"], `tạo GitHub Project "${title}"`);
  if (!ctx.apply) {
    log("[chạy thử] Project chưa tồn tại nên bỏ qua bước thêm item và đặt trường.");
    return null;
  }
  const number = parseJson(out, "project create").number;
  write(["project", "link", String(number), "--owner", owner, "--repo", repo], `liên kết Project #${number} với ${repo}`);
  return number;
}

function ensureFields(ctx, number) {
  const { plan, gh, write, log } = ctx;
  const owner = plan.project.owner;
  const read = () => parseJson(gh(["project", "field-list", String(number), "--owner", owner, "--format", "json", "--limit", "100"]), "field-list").fields ?? [];
  let fields = read();
  let created = false;
  const unusable = new Set();
  const expectedType = { SINGLE_SELECT: "ProjectV2SingleSelectField", NUMBER: "ProjectV2Field", DATE: "ProjectV2Field" };
  for (const def of projectFields(plan)) {
    const existing = fields.find((f) => f.name === def.name);
    if (existing && existing.type && existing.type !== expectedType[def.type]) {
      log(`Cảnh báo: trường "${def.name}" đã có nhưng khác kiểu (${existing.type}), bỏ qua trường này. Đổi tên trường cũ hoặc xóa nó rồi chạy lại.`);
      unusable.add(def.name);
      continue;
    }
    if (existing) {
      const names = new Set((existing.options ?? []).map((o) => o.name));
      const lacking = (def.options ?? []).filter((o) => !names.has(o));
      if (lacking.length) log(`Cảnh báo: trường "${def.name}" thiếu lựa chọn ${lacking.join(", ")} — thêm tay trên GitHub (CLI không sửa được lựa chọn).`);
      continue;
    }
    const args = ["project", "field-create", String(number), "--owner", owner, "--name", def.name, "--data-type", def.type, "--format", "json"];
    if (def.options) {
      const bad = def.options.find((o) => o.includes(","));
      if (bad) throw new Error(`Lựa chọn "${bad}" của trường ${def.name} chứa dấu phẩy, GitHub CLI không nhận.`);
      args.push("--single-select-options", def.options.join(","));
    }
    write(args, `tạo trường Project "${def.name}"`);
    created = true;
  }
  if (created && ctx.apply) fields = read();
  return fields.filter((f) => !unusable.has(f.name));
}

function setItemFields(ctx, projectId, itemId, task, fields) {
  for (const def of projectFields(ctx.plan)) {
    const field = fields.find((f) => f.name === def.name);
    if (!field) continue;
    const value = def.value(task);
    const args = ["project", "item-edit", "--id", itemId, "--project-id", projectId, "--field-id", field.id];
    if (def.type === "NUMBER") {
      args.push("--number", String(value));
    } else if (def.type === "DATE") {
      args.push("--date", String(value));
    } else {
      const option = (field.options ?? []).find((o) => o.name === value);
      if (!option) {
        const key = `${def.name}=${value}`;
        if (!ctx.warned.has(key)) ctx.log(`Cảnh báo: trường ${def.name} không có lựa chọn "${value}", bỏ qua giá trị này.`);
        ctx.warned.add(key);
        continue;
      }
      args.push("--single-select-option-id", option.id);
    }
    ctx.write(args, `${task.id}: ${def.name} = ${value}`);
  }
}

/** Khóa nhận diện item trên Project: url, hoặc "owner/repo#số" khi gh không trả url. */
function itemKeys(content) {
  const keys = [];
  if (content?.url) keys.push(content.url);
  if (content?.repository && content?.number) keys.push(`${content.repository}#${content.number}`);
  return keys;
}

function syncProject(ctx, issues) {
  const { plan, gh, write, report, log } = ctx;
  const { owner, repo } = plan.project;
  const number = ensureProject(ctx);
  if (number === null) {
    report.project.itemsToAdd = plan.tasks.length;
    return;
  }
  const projectId = parseJson(gh(["project", "view", String(number), "--owner", owner, "--format", "json"]), "project view").id;
  // ensureFields trả mọi trường của board (kể cả Status có sẵn), trừ trường trùng tên nhưng khác kiểu.
  const fields = ensureFields(ctx, number);
  const items = parseJson(gh(["project", "item-list", String(number), "--owner", owner, "--format", "json", "--limit", String(ITEM_LIMIT)]), "item-list").items ?? [];
  if (items.length >= ITEM_LIMIT) throw new Error(`Project có từ ${ITEM_LIMIT} item trở lên, dừng để tránh thêm trùng.`);

  const onBoard = new Map();
  for (const item of items) {
    if (item.content?.type === "DraftIssue") continue;
    const keys = itemKeys(item.content);
    if (keys.length === 0) {
      // Item không đọc được (bị ẩn với token hiện tại, hoặc gh cũ không trả url): bỏ qua, không chặn cả lượt.
      log(`Bỏ qua item ${item.id} trên Project: không đọc được url hay số issue (token thiếu quyền hoặc GitHub CLI cũ).`);
      continue;
    }
    for (const k of keys) onBoard.set(k, item.id);
  }
  const itemIdOf = (issue) => onBoard.get(issue.url) ?? onBoard.get(`${repo}#${issue.number}`);
  const refresh = (id) => ctx.refreshFields === true || (Array.isArray(ctx.refreshFields) && ctx.refreshFields.includes(id));
  report.project.itemsToAdd = plan.tasks.filter((t) => !issues.has(t.id) || !itemIdOf(issues.get(t.id))).length;
  const markFailed = (id, message) => {
    if (!report.project.failed.includes(id)) report.project.failed.push(id);
    log(`Lỗi ở ${id}: ${message}`);
  };

  for (const task of plan.tasks) {
    const issue = issues.get(task.id);
    if (!issue) continue;
    let itemId = itemIdOf(issue);
    if (itemId && !refresh(task.id)) continue;
    try {
      if (!itemId) {
        const out = write(["project", "item-add", String(number), "--owner", owner, "--url", issue.url, "--format", "json"], `thêm ${task.id} vào Project`);
        if (!ctx.apply) continue;
        itemId = parseJson(out, "item-add").id;
        report.project.itemsAdded++;
        try {
          // Tách riêng: lỗi đặt Status không được chặn các trường còn lại của task.
          setBacklogStatus(ctx, projectId, itemId, fields);
        } catch (err) {
          markFailed(task.id, `Status: ${err.message}`);
        }
      }
      setItemFields(ctx, projectId, itemId, task, fields);
    } catch (err) {
      // Không dừng cả lượt: ghi lại để chạy lại riêng các task lỗi bằng --refresh-fields.
      markFailed(task.id, err.message);
    }
  }
  if (report.project.failed.length) {
    log(`\n${report.project.failed.length} task chưa đặt đủ trường. Chạy lại: node scripts/project/plan.mjs sync --apply --refresh-fields=${report.project.failed.join(",")}`);
  }
}

/**
 * @param {{plan: object, gh: (args: string[]) => string, apply: boolean, withProject: boolean,
 *          refreshFields?: boolean | string[], log: (msg: string) => void}} opts
 *   refreshFields: true = đặt lại trường cho mọi item đã có trên Project (ghi đè chỉnh tay);
 *                  mảng mã task = chỉ đặt lại cho các task đó (dùng sau khi một lượt bị lỗi giữa chừng).
 */
export async function syncToGitHub({ plan, design = null, gh, apply, withProject, refreshFields = false, log }) {
  const { errors } = validatePlan(plan);
  if (errors.length) throw new Error(`plan.json chưa hợp lệ:\n- ${errors.join("\n- ")}`);

  const report = {
    labels: { toCreate: 0, created: 0 },
    milestones: { toCreate: 0, created: 0 },
    issues: { toCreate: 0, created: 0 },
    project: { itemsToAdd: 0, itemsAdded: 0, failed: [] },
  };
  const write = (args, description) => {
    if (!apply) {
      log(`[chạy thử] ${description}`);
      return null;
    }
    log(description);
    return gh(args);
  };
  // Các mã NCKH tạm chỉ dùng để tính tải; cấp mã T-xxx trước khi đưa lên board.
  const publishedPlan = { ...plan, tasks: plan.tasks.filter((task) => !task.id.startsWith("NCKH-")) };
  const ctx = { plan: publishedPlan, design, gh, write, log, apply, report, refreshFields, warned: new Set() };

  syncLabels(ctx);
  syncMilestones(ctx);
  const issues = syncIssues(ctx);
  if (withProject) syncProject(ctx, issues);
  return report;
}
