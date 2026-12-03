// Hàm thuần xử lý kế hoạch dự án (docs/project/plan.json): kiểm tra, lịch tuần, sinh Markdown và nội dung issue.
// Đơn vị ước lượng là GIỜ; mỗi task không vượt project.maxTaskHours (theo biểu mẫu Milestone 1 của học phần).

export const TASK_TYPES = ["feature", "dev-task"];
export const PRIORITIES = ["Cao", "Trung bình", "Thấp"];
export const PHASE_LABEL = { pilot: "Thí điểm", v1: "v1.0" };
const PRIORITY_SLUG = { Cao: "cao", "Trung bình": "trung-binh", Thấp: "thap" };
const TASK_ID = /^T-\d{2,3}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const GITHUB_HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const HEX_COLOR = /^[0-9a-fA-F]{6}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const byId = (items) => new Map(items.map((x) => [x.id, x]));
// Làm tròn 2 chữ số để ước lượng theo quý giờ (0,25; 1,75) không bị lệch.
const round2 = (n) => Math.round(n * 100) / 100;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const realDate = (s) => {
  if (!ISO_DATE.test(s ?? "")) return false;
  const ms = Date.parse(`${s}T00:00:00Z`);
  // So khớp lại để loại ngày không có thật như 2026-02-30 (Date.parse tự cuộn sang tháng sau).
  return !Number.isNaN(ms) && isoDay(ms) === s;
};

export const sprintIds = (plan) => plan.sprints.map((s) => s.id);
const sprintIndex = (plan) => new Map(plan.sprints.map((s, i) => [s.id, i]));

/** Giai đoạn của task suy từ chức năng liên quan: có chức năng Thí điểm → pilot; chỉ v1.0 → v1; không có → null. */
export function taskPhase(task, plan) {
  const phases = (task.functions ?? []).map((c) => plan.functionCatalog?.[c]).filter(Boolean);
  if (phases.length === 0) return null;
  return phases.includes("pilot") ? "pilot" : "v1";
}

// ---------- Kiểm tra ----------

function checkStructure(plan, errors) {
  if (!plan || typeof plan !== "object") {
    errors.push("plan.json phải là một object");
    return false;
  }
  if (!plan.project || typeof plan.project !== "object") errors.push("thiếu project (object)");
  for (const key of ["sprints", "roles", "areas", "milestones", "tasks"]) {
    if (!Array.isArray(plan[key])) errors.push(`thiếu ${key} (mảng)`);
  }
  if (plan.functionCatalog !== undefined && (typeof plan.functionCatalog !== "object" || Array.isArray(plan.functionCatalog))) {
    errors.push("functionCatalog phải là object mã → giai đoạn");
  }
  for (const m of Array.isArray(plan.milestones) ? plan.milestones : []) {
    if (!Array.isArray(m.sprints)) errors.push(`${m.id}: sprints phải là mảng`);
  }
  for (const t of Array.isArray(plan.tasks) ? plan.tasks : []) {
    for (const key of ["functions", "depends", "done"]) {
      if (t[key] !== undefined && !Array.isArray(t[key])) errors.push(`${t.id}: ${key} phải là mảng`);
    }
  }
  return errors.length === 0;
}

function checkProject(plan, errors) {
  const p = plan.project;
  for (const key of ["name", "repo", "owner", "githubProjectTitle"]) {
    if (!p[key]) errors.push(`project.${key} bị trống`);
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(p.repo ?? "")) errors.push("project.repo phải có dạng chủ-sở-hữu/tên-repo");
  if (!(Number(p.maxTaskHours) > 0)) errors.push("project.maxTaskHours phải là số dương");
  if (p.demoDate !== undefined && !realDate(p.demoDate)) errors.push("project.demoDate phải là ngày có thật dạng YYYY-MM-DD");
}

function checkSprints(plan, errors) {
  let prevEnd = null;
  for (const s of plan.sprints) {
    if (!s.id) errors.push("có tuần thiếu id");
    if (String(s.id).includes(",")) errors.push(`tuần ${s.id}: mã không được chứa dấu phẩy (dùng làm lựa chọn trên GitHub Project)`);
    if (!(Number(s.capacityHours) > 0)) errors.push(`${s.id}: capacityHours phải là số dương`);
    if (!realDate(s.start) || !realDate(s.end)) {
      errors.push(`${s.id}: start/end phải là ngày có thật dạng YYYY-MM-DD`);
      continue;
    }
    if (s.start > s.end) errors.push(`${s.id}: start sau end`);
    if (prevEnd && s.start <= prevEnd) errors.push(`${s.id}: bắt đầu trước khi tuần trước kết thúc`);
    prevEnd = s.end;
  }
}

function checkRolesAndAreas(plan, errors) {
  // Tên vai trò, tên mảng và mã tuần trở thành lựa chọn của trường GitHub Project; GitHub CLI tách lựa chọn bằng dấu phẩy.
  for (const r of plan.roles) {
    if (!r.name) errors.push(`vai trò ${r.id} thiếu tên`);
    if (`${r.id}${r.name}`.includes(",")) errors.push(`vai trò ${r.id}: tên không được chứa dấu phẩy`);
    if (r.github && !GITHUB_HANDLE.test(r.github)) errors.push(`vai trò ${r.id}: tài khoản GitHub "${r.github}" không hợp lệ`);
  }
  const areaNames = new Set();
  for (const a of plan.areas) {
    if (!a.name) errors.push(`mảng ${a.id} thiếu tên`);
    if (String(a.name).includes(",")) errors.push(`mảng ${a.id}: tên không được chứa dấu phẩy`);
    if (areaNames.has(a.name)) errors.push(`trùng tên mảng "${a.name}"`);
    areaNames.add(a.name);
    if (!HEX_COLOR.test(a.color ?? "")) errors.push(`mảng ${a.id}: màu phải là 6 ký tự hex, ví dụ 1d76db`);
  }
  for (const [code, phase] of Object.entries(plan.functionCatalog ?? {})) {
    if (!["pilot", "v1"].includes(phase)) errors.push(`functionCatalog ${code}: giai đoạn phải là pilot hoặc v1`);
  }
}

function checkUnique(items, label, errors) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.id)) errors.push(`trùng mã ${label} ${item.id}`);
    seen.add(item.id);
  }
}

function checkTask(plan, task, sets, errors) {
  const { milestones, sprints, roles, areas, catalog } = sets;
  if (!TASK_ID.test(task.id)) errors.push(`mã task không hợp lệ: ${task.id}`);
  if (!task.title) errors.push(`${task.id} thiếu tiêu đề`);
  if (!milestones.has(task.milestone)) errors.push(`${task.id}: không có milestone ${task.milestone}`);
  if (!sprints.has(task.sprint)) errors.push(`${task.id}: không có tuần ${task.sprint}`);
  if (!roles.has(task.owner)) errors.push(`${task.id}: không có vai trò ${task.owner}`);
  if (!areas.has(task.area)) errors.push(`${task.id}: không có mảng ${task.area}`);
  if (!TASK_TYPES.includes(task.type)) errors.push(`${task.id}: không có loại ${task.type} (feature hoặc dev-task)`);
  if (!PRIORITIES.includes(task.priority)) errors.push(`${task.id}: độ ưu tiên phải là Cao, Trung bình hoặc Thấp`);
  const est = Number(task.estimate);
  if (!(est > 0)) errors.push(`${task.id}: ước lượng phải là số giờ dương`);
  else if (est > plan.project.maxTaskHours) errors.push(`${task.id}: ${est} giờ vượt giới hạn ${plan.project.maxTaskHours} giờ, hãy tách nhỏ`);
  if (!(task.done ?? []).length) errors.push(`${task.id}: thiếu tiêu chí hoàn thành`);
  for (const code of task.functions ?? []) {
    if (!(code in catalog)) errors.push(`${task.id}: mã chức năng ${code} không có trong functionCatalog`);
  }
  const ms = milestones.get(task.milestone);
  if (ms && sprints.has(task.sprint) && !ms.sprints.includes(task.sprint)) {
    errors.push(`${task.id} ở ${task.sprint} nằm ngoài các tuần của ${task.milestone}`);
  }
}

function checkDependencies(plan, tasks, errors) {
  const order = sprintIndex(plan);
  for (const task of plan.tasks) {
    for (const dep of task.depends ?? []) {
      const target = tasks.get(dep);
      if (!target) errors.push(`${task.id} phụ thuộc ${dep} không tồn tại`);
      else if (dep === task.id) errors.push(`${task.id} phụ thuộc chính nó`);
      else if (order.get(target.sprint) > order.get(task.sprint)) {
        errors.push(`${task.id} phụ thuộc ${dep} nhưng ${dep} ở tuần sau (${target.sprint} > ${task.sprint})`);
      }
    }
  }
  const state = new Map(); // 1 = đang duyệt, 2 = xong
  const visit = (id, path) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      errors.push(`vòng lặp phụ thuộc: ${[...path, id].join(" → ")}`);
      return;
    }
    state.set(id, 1);
    // Phụ thuộc chính nó đã báo lỗi riêng ở trên, không báo thêm lần nữa thành vòng lặp.
    for (const dep of tasks.get(id)?.depends ?? []) if (tasks.has(dep) && dep !== id) visit(dep, [...path, id]);
    state.set(id, 2);
  };
  for (const id of tasks.keys()) visit(id, []);
}

function checkCoverage(plan, errors) {
  for (const code of Object.keys(plan.functionCatalog ?? {})) {
    if (!plan.tasks.some((t) => (t.functions ?? []).includes(code))) errors.push(`chức năng ${code} chưa có task nào`);
  }
}

/** Kiểm tra toàn bộ kế hoạch. Lỗi chặn đồng bộ; cảnh báo chỉ để nhóm cân nhắc. */
export function validatePlan(plan) {
  const errors = [];
  const warnings = [];
  if (!checkStructure(plan, errors)) return { errors, warnings };
  checkProject(plan, errors);
  checkSprints(plan, errors);
  checkRolesAndAreas(plan, errors);
  for (const [items, label] of [[plan.sprints, "tuần"], [plan.roles, "vai trò"], [plan.areas, "mảng"], [plan.milestones, "milestone"], [plan.tasks, "task"]]) {
    checkUnique(items, label, errors);
  }
  const sprints = new Set(sprintIds(plan));
  const titles = new Set();
  for (const m of plan.milestones) {
    for (const s of m.sprints) if (!sprints.has(s)) errors.push(`${m.id}: không có tuần ${s}`);
    if (!m.title) errors.push(`${m.id} thiếu tiêu đề`);
    else if (titles.has(m.title)) errors.push(`trùng tiêu đề milestone "${m.title}"`);
    titles.add(m.title);
  }
  const sets = { milestones: byId(plan.milestones), sprints, roles: byId(plan.roles), areas: byId(plan.areas), catalog: plan.functionCatalog ?? {} };
  for (const task of plan.tasks) checkTask(plan, task, sets, errors);
  checkDependencies(plan, byId(plan.tasks), errors);
  checkCoverage(plan, errors);

  const cap = new Map(plan.sprints.map((s) => [s.id, Number(s.capacityHours)]));
  for (const [owner, perSprint] of Object.entries(capacityMatrix(plan))) {
    for (const [sprint, hours] of Object.entries(perSprint)) {
      if (cap.has(sprint) && hours > cap.get(sprint)) warnings.push(`${owner} ở ${sprint}: ${hours} giờ > ${cap.get(sprint)} (quá tải)`);
    }
  }
  return { errors, warnings };
}

/**
 * Thứ tự task sao cho task được phụ thuộc đứng trước (Kahn, giữ nguyên thứ tự trong plan khi có thể).
 * Dùng khi tạo issue để phần "Phụ thuộc" luôn trỏ được tới số issue.
 */
export function topologicalTasks(plan) {
  const ids = new Set(plan.tasks.map((t) => t.id));
  const remaining = new Map(plan.tasks.map((t) => [t.id, new Set((t.depends ?? []).filter((d) => ids.has(d) && d !== t.id))]));
  const ordered = [];
  while (ordered.length < plan.tasks.length) {
    const next = plan.tasks.find((t) => remaining.has(t.id) && remaining.get(t.id).size === 0);
    if (!next) throw new Error("plan.json có vòng lặp phụ thuộc, chạy `validate` để xem chi tiết");
    ordered.push(next);
    remaining.delete(next.id);
    for (const deps of remaining.values()) deps.delete(next.id);
  }
  return ordered;
}

export function capacityMatrix(plan) {
  const matrix = {};
  for (const t of plan.tasks) {
    matrix[t.owner] ??= {};
    matrix[t.owner][t.sprint] = round2((matrix[t.owner][t.sprint] ?? 0) + Number(t.estimate));
  }
  return matrix;
}

export function milestoneDueDate(plan, milestone) {
  const order = sprintIndex(plan);
  const last = [...milestone.sprints].sort((a, b) => order.get(a) - order.get(b)).at(-1);
  return plan.sprints.find((s) => s.id === last)?.end ?? null;
}

// ---------- Markdown ----------

const esc = (s) => String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
const hours = (n) => `${round2(n)}`.replace(".", ",");

function renderCapacity(plan) {
  const ids = sprintIds(plan);
  const matrix = capacityMatrix(plan);
  const cap = new Map(plan.sprints.map((s) => [s.id, s.capacityHours]));
  const head = `| Thành viên | ${ids.map((s) => `${s} (≤ ${cap.get(s)})`).join(" | ")} | Tổng |\n|---|${ids.map(() => "---:").join("|")}|---:|`;
  const rows = plan.roles.map((r) => {
    const cells = ids.map((s) => {
      const h = matrix[r.id]?.[s] ?? 0;
      return h > cap.get(s) ? `**${hours(h)}** ⚠` : hours(h);
    });
    const total = ids.reduce((a, s) => a + (matrix[r.id]?.[s] ?? 0), 0);
    return `| ${r.id} · ${esc(r.name)} | ${cells.join(" | ")} | ${hours(total)} |`;
  });
  return [head, ...rows].join("\n");
}

function renderMilestone(plan, m) {
  const tasks = plan.tasks.filter((t) => t.milestone === m.id);
  const total = tasks.reduce((a, t) => a + Number(t.estimate), 0);
  const lines = [
    `## ${m.title}`,
    "",
    `**Tuần:** ${m.sprints.join(", ")} · **Hạn:** ${milestoneDueDate(plan, m)} · **Tổng:** ${tasks.length} task, ${hours(total)} giờ`,
    "",
    `**Mục tiêu:** ${m.goal}`,
    "",
  ];
  if (m.exit?.length) lines.push("**Điều kiện hoàn thành milestone:**", "", ...m.exit.map((e) => `- ${e}`), "");
  lines.push("| Mã | Công việc | Loại | Chức năng | Ưu tiên | Phụ trách | Tuần | Giờ | Phụ thuộc |", "|---|---|---|---|---|---|---|---:|---|");
  for (const t of tasks) {
    lines.push(
      `| ${t.id} | ${esc(t.title)} | ${t.type} | ${(t.functions ?? []).join(", ") || "—"} | ${t.priority} | ${t.owner} | ${t.sprint} | ${hours(t.estimate)} | ${(t.depends ?? []).join(", ") || "—"} |`,
    );
  }
  return lines.join("\n");
}

export function renderTasksMarkdown(plan) {
  const total = plan.tasks.reduce((a, t) => a + Number(t.estimate), 0);
  const parts = [
    "<!-- TỰ SINH từ docs/project/plan.json bằng `node scripts/project/plan.mjs render`. Đừng sửa tay: sửa plan.json rồi chạy lại lệnh. -->",
    "",
    "# 02 · Danh sách task",
    "",
    `Tổng: **${plan.tasks.length} task**, **${hours(total)} giờ**. Mỗi task ≤ ${plan.project.maxTaskHours} giờ.${plan.project.demoDate ? ` Demo: **${plan.project.demoDate}**.` : ""}`,
    "",
    "## Lịch tuần",
    "",
    "| Tuần | Tên | Từ | Đến | Sức chứa mỗi người |",
    "|---|---|---|---|---:|",
    ...plan.sprints.map((s) => `| ${s.id} | ${esc(s.name)} | ${s.start} | ${s.end} | ${s.capacityHours} giờ |`),
    "",
    "## Tải công việc theo người và tuần (giờ)",
    "",
    renderCapacity(plan),
    "",
    ...plan.milestones.flatMap((m) => [renderMilestone(plan, m), ""]),
  ];
  return parts.join("\n").replace(/\n{3,}/g, "\n\n");
}

// ---------- Issue GitHub ----------

export function issueTitle(task) {
  const codes = (task.functions ?? []).length ? ` (${task.functions.join(", ")})` : "";
  return `[${task.id}] ${task.title}${codes}`;
}

export function taskIdFromTitle(title) {
  const m = /^\[(T-\d{2,3})\]/.exec(title ?? "");
  return m ? m[1] : null;
}

export function issueLabels(task, plan) {
  const labels = [`type:${task.type}`, `area:${task.area}`, `priority:${PRIORITY_SLUG[task.priority]}`];
  const phase = taskPhase(task, plan);
  if (phase) labels.push(`phase:${phase}`);
  return labels;
}

export function issueBody(task, plan, numberById = {}) {
  const role = byId(plan.roles).get(task.owner);
  const ms = byId(plan.milestones).get(task.milestone);
  const sprint = byId(plan.sprints).get(task.sprint);
  const deps = (task.depends ?? []).map((d) => (numberById[d] ? `#${numberById[d]} (${d})` : d));
  return [
    `**Task:** ${task.id} · **Milestone:** ${ms?.title ?? task.milestone} · **Tuần:** ${task.sprint}${sprint ? ` (${sprint.start} → ${sprint.end})` : ""}`,
    `**Phụ trách:** ${task.owner} · ${role?.name ?? ""} · **Ước lượng:** ${task.estimate} giờ · **Ưu tiên:** ${task.priority}`,
    `**Chức năng trong đặc tả:** ${(task.functions ?? []).join(", ") || "—"} (xem \`${plan.project.specFile ?? "đặc tả"}\` và \`${plan.project.designFile ?? "sheet thiết kế"}\`)`,
    `**Phụ thuộc:** ${deps.join(", ") || "—"}`,
    "",
    "### Tiêu chí hoàn thành",
    "",
    ...task.done.map((d) => `- [ ] ${d}`),
    "- [ ] Đạt Definition of Done trong `docs/project/04-phuong-phap.md`",
    "",
    "---",
    "_Issue được tạo từ `docs/project/plan.json`. Muốn đổi phạm vi, ước lượng hay tuần thì sửa plan.json qua PR._",
  ].join("\n");
}

export function labelDefinitions(plan) {
  return [
    { name: "type:feature", color: "0e8a16", description: "Chức năng nghiệp vụ" },
    { name: "type:dev-task", color: "cfd3d7", description: "Việc kỹ thuật: hạ tầng, schema, kiểm thử, tài liệu" },
    { name: "type:bug", color: "d73a4a", description: "Lỗi" },
    ...plan.areas.map((a) => ({ name: `area:${a.id}`, color: a.color, description: a.name })),
    { name: "priority:cao", color: "b60205", description: "Ưu tiên cao" },
    { name: "priority:trung-binh", color: "fbca04", description: "Ưu tiên trung bình" },
    { name: "priority:thap", color: "c2e0c6", description: "Ưu tiên thấp" },
    { name: "phase:pilot", color: "fef2c0", description: "Chức năng giai đoạn Thí điểm trong đặc tả" },
    { name: "phase:v1", color: "bfd4f2", description: "Chức năng giai đoạn v1.0 trong đặc tả" },
  ];
}
