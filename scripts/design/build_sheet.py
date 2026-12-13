# -*- coding: utf-8 -*-
"""Sinh tài liệu thiết kế UD_NEXUS (Milestone 1) dạng Excel và bản Markdown tương ứng.

Nguồn dữ liệu (sửa ở đây, rồi chạy lại script):
  docs/design/data/analysis.json   Tab 1 · Phân tích yêu cầu
  docs/design/data/api.json        Tab 2 · Tài liệu API
  docs/design/data/db.json         Tab 3 · Thiết kế CSDL
  docs/project/plan.json           Tab 4 · Break tasks (cũng là nguồn đồng bộ GitHub)
  docs/design/data/ui.json         Tab 5 · Thiết kế UI

Kết quả:
  docs/design/UD_NEXUS_Thiet-ke.xlsx   (không commit, nằm trong .gitignore; tải lên Google Sheets:
                                        File → Import → Replace spreadsheet. CI plan-check đính kèm
                                        bản mới nhất thành artifact)
  docs/design/01-...05-*.md            (đọc trực tiếp trên GitHub)

Cách chạy:  python scripts/design/build_sheet.py        (cần: pip install openpyxl)
            python scripts/design/build_sheet.py --check (chỉ kiểm tra chéo, không ghi file)
"""
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "docs" / "design" / "data"
OUT_DIR = ROOT / "docs" / "design"
XLSX = OUT_DIR / "UD_NEXUS_Thiet-ke.xlsx"

NAVY, GREY, SUB, ALT = "1F3864", "D9D9D9", "EAF1F8", "EDF5EC"
SPAN = object()  # ô gộp vào ô có nội dung đứng trước nó


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------- kiểm tra chéo

def extract_db_enums(db):
    """Trích xuất các cột có ràng buộc CHECK (... IN (...)) từ db.json."""
    enums = {}
    for t in db["tables"]:
        for c in t["columns"]:
            cons = c.get("constraints") or ""
            m = re.search(r"CHECK\s*(?:\([^)]*)?\bIN\s*\(([^)]+)\)", cons)
            if not m:
                continue
            raw = m.group(1)
            vals = re.findall(r"'([A-Z][A-Z0-9_]*)'", raw)
            if not vals:
                vals = re.findall(r"\b([A-Z][A-Z0-9_]{1,})\b", raw)
            if vals:
                enums[f"{t['name']}.{c['name']}"] = vals
    return enums


def cross_check(analysis, api, db, ui, plan):
    """Trả danh sách lỗi nhất quán giữa các tab. Rỗng = khớp."""
    errors = []
    arity = (("info", analysis["info"], 2), ("clarifications", analysis["clarifications"], 5), ("rules", analysis["rules"], 5))
    for name, rows, n in arity:
        for i, r in enumerate(rows, 1):
            if len(r) != n:
                errors.append(f"Tab 1: analysis.{name} hàng {i} có {len(r)} ô, cần {n}")
    for lc in analysis["lifecycles"]:
        for i, r in enumerate(lc["rows"], 1):
            if len(r) != 5:
                errors.append(f"Tab 1: {lc['title']} hàng {i} có {len(r)} ô, cần 5")
    titles = [m["title"] for m in plan["milestones"]]
    if len(titles) != len(set(titles)):
        errors.append("Tab 4: trùng tiêu đề milestone (công thức COUNTIF/SUMIF sẽ đếm gộp)")
    tables = {t["name"] for t in db["tables"]}
    catalog = set(plan.get("functionCatalog", {}))
    no_endpoint_ok = {"N14", "N16"}          # bộ bảo vệ dùng chung và bộ kiểm thử: không có endpoint riêng
    no_screen_ok = {"N13", "N14", "N15", "N16"}  # chạy phía máy chủ
    api_fn = {f for e in api["endpoints"] for f in e["functions"]}
    ui_fn = {f for s in ui["screens"] for f in s["functions"]}
    task_fn = {f for t in plan["tasks"] for f in t.get("functions", [])}
    for code in sorted(catalog - api_fn - no_endpoint_ok):
        errors.append(f"Tab 2: chức năng {code} chưa có endpoint")
    deferred_ui = set(ui.get("deferredFunctions", []))
    if (deferred_ui - catalog) or (deferred_ui & ui_fn):
        errors.append("Tab 5: mã hoãn thiết kế UI phải thuộc đặc tả và chưa gắn màn hình")
    for code in sorted(catalog - ui_fn - no_screen_ok - deferred_ui):
        errors.append(f"Tab 5: chức năng {code} chưa có màn hình")
    for code in sorted(catalog - task_fn):
        errors.append(f"Tab 4: chức năng {code} chưa có task")
    for label, used in (("Tab 2", api_fn), ("Tab 5", ui_fn), ("Tab 4", task_fn)):
        for code in sorted(used - catalog):
            errors.append(f"{label}: mã chức năng lạ {code}")
    ids = [e["id"] for e in api["endpoints"]]
    if len(ids) != len(set(ids)):
        errors.append("Tab 2: trùng mã endpoint")
    api_ids = set(ids)
    ws_ids = {w["id"] for w in api.get("socketEvents", [])}
    valid_qts = {r[0] for r in analysis["rules"] if len(r) >= 1 and re.fullmatch(r"QT\d+", r[0])}
    seen_ep = set()
    for e in api["endpoints"]:
        path = e["path"]
        if not path.startswith("/api/v1/"):
            errors.append(f"Tab 2: {e['id']} sai tiền tố đường dẫn {path} (bắt buộc /api/v1/)")
        for qt in e.get("rules", []):
            if qt not in valid_qts:
                errors.append(f"Tab 2: {e['id']} gắn mã quy tắc lạ {qt}")
        if "[" not in path:
            for m_part in (p.strip() for p in e["method"].split("|")):
                key = (m_part, path)
                if key in seen_ep:
                    errors.append(f"Tab 2: trùng cặp method/path {m_part} {path}")
                seen_ep.add(key)
        else:
            key = (e["method"], path)
            if key in seen_ep:
                errors.append(f"Tab 2: trùng cặp method/path {e['method']} {path}")
            seen_ep.add(key)

    # Kiểm tra mã lỗi & HTTP status nhất quán giữa Tab 1 (QT), Tab 2 endpoints, socketEvents và errorCodes (L-03)
    defined_errors = {e["code"]: int(e["status"]) for e in api.get("errorCodes", [])}
    qt_ep_responses = {}
    for e in api["endpoints"]:
        resp = e.get("responses") or ""
        for qt in e.get("rules", []):
            qt_ep_responses[qt] = qt_ep_responses.get(qt, "") + " " + resp
        for m in re.finditer(
            r"(?<![A-Za-z0-9_./:-])\b(4\d\d|5\d\d)\b(?!\s+(?:[A-Z][A-Z0-9_]{2,}|ms\b|px\b|MB\b|KB\b|ký\s+tự|giây|phút|giờ|ngày|bản\s+ghi|phòng|đội))",
            resp,
        ):
            errors.append(f"Tab 2: mã HTTP {m.group(1)} ở {e['id']} thiếu mã lỗi chuẩn (ERROR_CODE)")
    err_sources = [(e["id"], e.get("responses") or "") for e in api["endpoints"]]
    err_sources += [(r[0], r[4]) for r in analysis["rules"] if len(r) >= 5]
    for src, text in err_sources:
        for m in re.finditer(r"\b(4\d\d|5\d\d)\s+([A-Z][A-Z0-9_]{2,})\b", text):
            st, code = int(m.group(1)), m.group(2)
            if code not in defined_errors:
                errors.append(f"Tab 2: mã lỗi {code} ở {src} chưa khai báo trong errorCodes")
            elif defined_errors[code] != st:
                errors.append(f"Tab 1/2: lệch HTTP status cho {code} — {src} dùng {st}, errorCodes khai báo {defined_errors[code]}")
    for r in analysis["rules"]:
        if len(r) < 5:
            continue
        qt = r[0]
        ep_blob = qt_ep_responses.get(qt, "")
        for m in re.finditer(r"\b(4\d\d|5\d\d)\s+([A-Z][A-Z0-9_]{2,})\b", r[4]):
            st, code = m.group(1), m.group(2)
            if not re.search(rf"\b{code}\b", ep_blob):
                errors.append(f"Tab 1/2: ca vi phạm {st} {code} của {qt} chưa xuất hiện ở endpoint nào gắn {qt}")
    for w in api.get("socketEvents", []):
        ws_txt = f"{w.get('payload', '')} {w.get('notes', '')}"
        ws_codes = set()
        for m in re.finditer(r"errorCode:\s*([A-Z0-9_'|\s]+)", ws_txt):
            ws_codes.update(re.findall(r"[A-Z][A-Z0-9_]{2,}", m.group(1)))
        for m in re.finditer(r"(?:lỗi|Ack\s*\{[^}]*\}\s*hoặc)\s+([A-Z][A-Z0-9_]{2,}(?:\s*/\s*[A-Z][A-Z0-9_]{2,})*)", ws_txt):
            ws_codes.update(re.findall(r"[A-Z][A-Z0-9_]{2,}", m.group(1)))
        for code in sorted(ws_codes):
            if code not in defined_errors:
                errors.append(f"Tab 2: mã lỗi {code} ở {w['id']} chưa khai báo trong errorCodes")

    # Kiểm tra tham chiếu table.column trong Tab 1 và Tab 2 khớp Tab 3 (L-01)
    table_cols = {t["name"]: {c["name"] for c in t["columns"]} for t in db["tables"]}
    col_ref_sources = []
    for i, r in enumerate(analysis["clarifications"], 1):
        col_ref_sources.append(("1", f"clarifications#{i}", " ".join(str(x) for x in r)))
    for r in analysis["rules"]:
        col_ref_sources.append(("1", r[0], " ".join(str(x) for x in r)))
    for lc in analysis["lifecycles"]:
        col_ref_sources.append(("1", lc["title"], lc["title"]))
    for e in api["endpoints"]:
        col_ref_sources.append(("2", e["id"], f"{e.get('input', '')} {e.get('responses', '')}"))
    for w in api.get("socketEvents", []):
        col_ref_sources.append(("2", w["id"], f"{w.get('payload', '')} {w.get('notes', '')}"))
    for tab, src, text in col_ref_sources:
        for m in re.finditer(r"\b([a-z][a-z0-9_]+)\.([a-z][a-z0-9_]+)\b", text):
            tbl, col = m.group(1), m.group(2)
            if tbl in table_cols and col not in table_cols[tbl]:
                errors.append(f"Tab {tab}: tham chiếu cột không tồn tại {tbl}.{col} ({src})")

    # Kiểm tra tham chiếu chéo API-xxx / WS-xxx trong Tab 2 và Tab 5 (L-06)
    xref_sources = [(f"Tab 2 ({c['item']})", c.get("rule", "")) for c in api.get("conventions", [])]
    xref_sources += [(f"Tab 2 ({e['id']})", f"{e.get('input', '')} {e.get('responses', '')}") for e in api["endpoints"]]
    xref_sources += [(f"Tab 2 ({w['id']})", f"{w.get('payload', '')} {w.get('notes', '')}") for w in api.get("socketEvents", [])]
    xref_sources += [(f"Tab 5 ({s['id']})", f"{s.get('components', '')} {s.get('states', '')} {s.get('notes', '')}") for s in ui["screens"]]
    for src, text in xref_sources:
        for ref in sorted(set(re.findall(r"\b(API-\d+|WS-\d+)\b", text))):
            if ref.startswith("API-") and ref not in api_ids:
                errors.append(f"{src}: tham chiếu mã endpoint không tồn tại {ref}")
            elif ref.startswith("WS-") and ref not in ws_ids:
                errors.append(f"{src}: tham chiếu mã sự kiện không tồn tại {ref}")

    # Kiểm tra vệ sinh CSDL (khóa chính UUID, FK có onDelete, bảng nghiệp vụ có cột mốc thời gian, VARCHAR đủ chứa enum, QT12 ẩn danh hóa PII, và chống nổ FK khi xóa theo purge_after)
    no_ts_ok = {"universities", "rubric_criteria", "score_items", "feed_reactions"}
    db_enums = extract_db_enums(db)
    fk_children = {}
    purge_tables = set()
    user_pii_cols = {"email", "school_email", "full_name", "provider_subject", "student_code", "bio"}
    for t in db["tables"]:
        has_ts = any(c["name"].endswith("_at") or "TIMESTAMPTZ" in (c.get("type") or "").upper() for c in t["columns"])
        if not has_ts and t["name"] not in no_ts_ok:
            errors.append(f"Tab 3: bảng {t['name']} thiếu cột thời gian (*_at / TIMESTAMPTZ)")
        if any(c["name"] == "purge_after" for c in t["columns"]):
            purge_tables.add(t["name"])
        for c in t["columns"]:
            if c["name"] == "id" and t["name"] != "audit_logs" and "UUID" not in (c.get("type") or "").upper():
                errors.append(f"Tab 3: {t['name']}.id phải dùng UUID (ADR-14), hiện là {c.get('type')}")
            if t["name"] == "users" and c["name"] in user_pii_cols and "ẩn danh hóa" not in (c.get("constraints") or "").lower():
                errors.append(f"Tab 3: users.{c['name']} là trường định danh cá nhân nhưng thiếu quy tắc ẩn danh hóa (QT12)")
            m_len = re.match(r"VARCHAR\((\d+)\)", c.get("type") or "", re.I)
            enum_vals = db_enums.get(f"{t['name']}.{c['name']}", [])
            if m_len and enum_vals:
                max_len = int(m_len.group(1))
                overflow = [v for v in enum_vals if len(v) > max_len]
                if overflow:
                    errors.append(f"Tab 3: {t['name']}.{c['name']} ({c['type']}) quá ngắn cho giá trị enum {', '.join(overflow)}")
            fk = c.get("fk", "—")
            if fk not in ("—", "", None):
                parent = fk.split(".")[0]
                if parent not in tables:
                    errors.append(f"Tab 3: {t['name']}.{c['name']} trỏ tới bảng không tồn tại {fk}")
                od = (c.get("onDelete") or "").strip()
                if od in ("", "—", "-"):
                    errors.append(f"Tab 3: {t['name']}.{c['name']} thiếu hành vi onDelete cho khóa ngoại {fk}")
                else:
                    act = "CASCADE" if "CASCADE" in od.upper() else ("SET NULL" if "SET NULL" in od.upper() else "RESTRICT")
                    fk_children.setdefault(parent, []).append((t["name"], c["name"], act))

    # Bảng có purge_after (tác vụ dọn 90 ngày T-086) không được bị khóa bởi ON DELETE RESTRICT trực tiếp hoặc qua nhánh CASCADE
    for pt in sorted(purge_tables):
        cascaded = {pt}
        stack = [pt]
        while stack:
            cur = stack.pop()
            for ch, col, act in fk_children.get(cur, []):
                if act == "CASCADE" and ch not in cascaded:
                    cascaded.add(ch)
                    stack.append(ch)
        for mid in sorted(cascaded):
            for ch, col, act in fk_children.get(mid, []):
                if act == "RESTRICT" and ch not in cascaded:
                    errors.append(f"Tab 3: bảng dọn định kỳ {pt} (purge_after) sẽ lỗi khóa ngoại do {ch}.{col} đặt ON DELETE RESTRICT trên {mid}")

    # Kiểm tra vòng đời trạng thái ở Tab 1 khớp với enum CHECK IN của Tab 3
    for lc in analysis["lifecycles"]:
        refs = re.findall(r"([a-z_]+\.[a-z_]+)", lc["title"])
        allowed = set()
        for ref in refs:
            allowed.update(db_enums.get(ref, []))
        if not allowed:
            continue
        for i, r in enumerate(lc["rows"], 1):
            if len(r) < 2:
                continue
            for cell in (r[0], r[1]):
                cleaned = re.sub(r"\([^)]*\)", "", str(cell))
                for part in cleaned.split("/"):
                    tok = part.strip()
                    if re.fullmatch(r"[A-Z][A-Z0-9_]+", tok) and tok not in allowed:
                        errors.append(f"Tab 1/3: trạng thái {tok} trong {lc['title']} hàng {i} không có trong enum DB {sorted(allowed)}")

    # Kiểm tra enum Socket.IO WS-05 khớp drop_messages.kind
    ws05 = next((e for e in api.get("socketEvents", []) if e["id"] == "WS-05"), None)
    if ws05 and "drop_messages.kind" in db_enums:
        payload = ws05.get("payload", "")
        for val in db_enums["drop_messages.kind"]:
            if val not in payload:
                errors.append(f"Tab 2/3: WS-05 payload thiếu giá trị enum drop_messages.kind = {val}")

    # Kiểm tra trùng route UI và tồn tại wireframe
    seen_routes = set()
    for s in ui["screens"]:
        route = s.get("route", "").strip()
        if route in seen_routes:
            errors.append(f"Tab 5: trùng route {route} ({s['id']})")
        seen_routes.add(route)
        wf = s.get("wireframe")
        if wf and not (OUT_DIR / wf).exists():
            errors.append(f"Tab 5: {s['id']} trỏ tới wireframe không tồn tại {wf}")

    # Kiểm tra task tổng hợp ma trận kiểm thử QT (T-120) theo kịp số QT hiện hành
    qt_nums = [int(r[0][2:]) for r in analysis["rules"] if len(r) >= 1 and re.fullmatch(r"QT\d+", r[0])]
    if qt_nums and max(qt_nums) > 12:
        for t in plan["tasks"]:
            if t["id"] == "T-120" and ("QT1–QT12" in t["title"] or "QT1-QT12" in t["title"]):
                errors.append(f"Tab 4: {t['id']} vẫn ghi QT1–QT12 trong khi đặc tả đã có tới QT{max(qt_nums)}")
    return errors


def check_auxiliary_docs(db, ui, contract_path=None, tradeoff_path=None, api=None, nckh_path=None,
                         nckh_contract_path=None):
    """Kiểm tra nhất quán giữa JSON nguồn với CONTRACT.md, 06-tradeoff.md, bo-sung-nckh.md
    và hợp đồng phân quyền NCKH 07-hop-dong-phan-quyen-nckh.md."""
    errors = []
    cpath = Path(contract_path) if contract_path else (DATA / "CONTRACT.md")
    tpath = Path(tradeoff_path) if tradeoff_path else (ROOT / "docs" / "project" / "06-tradeoff.md")
    npath = Path(nckh_path) if nckh_path else (OUT_DIR / "bo-sung-nckh.md")
    if cpath.exists():
        contract = cpath.read_text(encoding="utf-8")
        for t in db["tables"]:
            if t["name"] not in contract:
                errors.append(f"CONTRACT.md: thiếu tên bảng {t['name']}")
        for col_ref, vals in sorted(extract_db_enums(db).items()):
            if col_ref not in contract:
                errors.append(f"CONTRACT.md: thiếu danh mục enum {col_ref}")
            else:
                missing = [v for v in vals if v not in contract]
                if missing:
                    errors.append(f"CONTRACT.md: {col_ref} thiếu giá trị enum {', '.join(missing)}")
        # Kiểm tra nhóm đường dẫn của api.json khớp CONTRACT.md (L-04)
        if api is not None:
            prefix_line = next((l for l in contract.splitlines() if l.strip().startswith("- Nhóm đường dẫn:")), "")
            declared_prefixes = {
                "/" + p.strip("/").split("/")[0]
                for p in re.findall(r"`(/[^`]+)`", prefix_line)
            }
            for e in api.get("endpoints", []):
                path = e["path"]
                if path == "/api/v1/openapi.json" or not path.startswith("/api/v1/"):
                    continue
                seg = "/" + path[len("/api/v1/"):].split("/")[0].split("[")[0]
                if seg not in declared_prefixes:
                    errors.append(f"CONTRACT.md: thiếu nhóm đường dẫn {seg} (dùng ở {e['id']})")
    if tpath.exists():
        tradeoff = tpath.read_text(encoding="utf-8")
        if "NOT_ACCEPTED" in tradeoff or "AWAITING_UNIT → IN_PROGRESS" in tradeoff:
            errors.append("06-tradeoff.md: còn trạng thái NCKH cũ (IN_PROGRESS / NOT_ACCEPTED), cần đồng bộ sang ACTIVE / CLOSED (PASS/FAIL)")
    if api is not None and npath.exists():
        errors += dangling_api_refs("bo-sung-nckh.md", npath.read_text(encoding="utf-8"), api)
    kpath = Path(nckh_contract_path) if nckh_contract_path else (OUT_DIR / "07-hop-dong-phan-quyen-nckh.md")
    if api is not None and kpath.exists():
        doc = kpath.read_text(encoding="utf-8")
        errors += dangling_api_refs(kpath.name, doc, api)
        errors += missing_research_endpoints(kpath.name, doc, api)
    return errors


def dangling_api_refs(doc_name, text, api):
    """Mã API-/WS- được nhắc trong tài liệu phụ nhưng không có trong api.json."""
    api_ids = {e["id"] for e in api.get("endpoints", [])}
    ws_ids = {w["id"] for w in api.get("socketEvents", [])}
    errors = []
    for ref in sorted(set(re.findall(r"\b(API-\d+|WS-\d+)\b", text))):
        if ref.startswith("API-") and ref not in api_ids:
            errors.append(f"{doc_name}: tham chiếu mã endpoint không tồn tại {ref}")
        elif ref.startswith("WS-") and ref not in ws_ids:
            errors.append(f"{doc_name}: tham chiếu mã sự kiện không tồn tại {ref}")
    return errors


def missing_research_endpoints(doc_name, text, api):
    """Ma trận phân quyền NCKH (T-151) phải có một dòng cho mỗi endpoint gắn chức năng R01–R10."""
    listed = set(re.findall(r"^\|\s*`(API-\d+)`", text, flags=re.MULTILINE))
    research = sorted(
        (e["id"] for e in api.get("endpoints", []) if any(f.startswith("R") for f in e["functions"])),
        key=lambda x: int(x.split("-")[1]),
    )
    return [f"{doc_name}: ma trận phân quyền thiếu endpoint NCKH {eid}" for eid in research if eid not in listed]


def apis_by_function(api):
    out = {}
    for e in api["endpoints"]:
        for f in e["functions"]:
            out.setdefault(f, []).append(e["id"])
    return out


def task_api_ids(task, apimap):
    ids = [api for code in task.get("functions", []) for api in apimap.get(code, [])]
    if any(code.startswith("R") for code in task.get("functions", [])):
        return compact_ids(ids, limit=len(ids))
    return compact_ids(ids, limit=4) if task["type"] == "feature" else ""


def milestone_due(plan, milestone):
    """Ngày kết thúc của tuần muộn nhất trong milestone, theo thứ tự tuần trong plan (giống lib.mjs)."""
    order = {s["id"]: i for i, s in enumerate(plan["sprints"])}
    known = [w for w in milestone["sprints"] if w in order]
    if not known:
        raise ValueError(f"{milestone['id']}: không có tuần hợp lệ, chạy `node scripts/project/plan.mjs validate`")
    last = max(known, key=order.get)
    return plan["sprints"][order[last]]["end"]


def formula_text(value):
    """Chuỗi dùng làm điều kiện trong SUMIF/COUNTIF: nhân đôi dấu nháy kép."""
    return str(value).replace('"', '""')


def compact_ids(ids, limit=6):
    ids = sorted(set(ids), key=lambda x: int(x.split("-")[1]))
    return ", ".join(ids[:limit]) + (f" … (+{len(ids) - limit})" if len(ids) > limit else "")


# ---------------------------------------------------------------- nội dung chung

def guide_rows(plan):
    return {
        "purpose": [
            "•  Đây là tài liệu thiết kế kỹ thuật (Milestone 1) của dự án thực tế UD_NEXUS, tổng hợp 5 tab thiết kế (Phân tích yêu cầu, API, CSDL, Break tasks, Thiết kế UI) làm chuẩn triển khai cho cả nhóm.",
            "•  Nguồn yêu cầu: đặc tả UD_NEXUS_Dac-ta-de-tai.xlsx (v1.1). Mã chức năng G01–N16 và R01–R10 và mã quy tắc QT1–QT17 lấy nguyên từ đặc tả, không đặt lại.",
            "•  Sheet được sinh tự động từ các tệp JSON trong repository (docs/design/data/*.json và docs/project/plan.json) bằng scripts/design/build_sheet.py; bản Markdown cùng nội dung nằm trong docs/design/. Sửa JSON qua Pull Request rồi chạy lại script, không sửa tay trên sheet.",
            f"•  Mốc bàn giao & demo v1.0: {plan['project'].get('demoDate', '')}. Mỗi task ≤ {plan['project']['maxTaskHours']} giờ; code có thể sinh bằng AI nhưng bắt buộc người phụ trách đọc hiểu, viết/duyệt test và có 1 thành viên khác review (human in the loop).",
            "•  Chi tiết từng trường dữ liệu và từng cột sẽ do lược đồ Zod, OpenAPI và migration Prisma thể hiện ở Milestone 2; sheet chỉ ghi phần cần thống nhất trước khi code.",
        ],
        "tabs": [
            ["1. Phân tích yêu cầu", "Thông tin chung, phạm vi đã chốt và điểm chờ xác nhận, cách hiện thực QT1–QT17, vòng đời trạng thái", "Phạm vi & nghiệp vụ"],
            ["2. Tài liệu API", "Quy ước chung, mã lỗi nghiệp vụ, danh sách endpoint REST, sự kiện Socket.IO", "Hợp đồng BE / FE"],
            ["3. Thiết kế CSDL", "Bảng dữ liệu kèm kiểu, ràng buộc, chỉ mục, khóa ngoại, hành vi khi xóa; quyết định thiết kế", "Lược đồ dữ liệu"],
            ["4. Break tasks", "Ngân sách giờ theo tuần, danh sách task ≤ 4 giờ kèm tiêu chí hoàn thành, ưu tiên, người phụ trách; mỗi task là 1 issue GitHub", "Kế hoạch & tiến độ"],
            ["5. Thiết kế UI", "Quy ước giao diện, danh sách màn hình (route, vai trò, chức năng, API, trạng thái), luồng người dùng, wireframe và design system", "Giao diện & UX"],
        ],
        "rules": [
            ["Không lặp lại đặc tả", "Tác nhân, mô tả chức năng và nội dung QT đã có trong đặc tả. Sheet này chỉ ghi phần nhóm thiết kế và quyết định: cách hiện thực, cách kiểm, mô hình dữ liệu, kế hoạch."],
            ["Kích thước task", f"Mỗi task ước lượng không quá {plan['project']['maxTaskHours']} giờ. Task lớn hơn phải tách nhỏ (script kiểm tra tự động)."],
            ["Tiêu chí hoàn thành", "Mọi task có tiêu chí kiểm chứng được (mã lỗi, test, số liệu), không viết chung chung."],
            ["Ngân sách giờ", "Tab 4 mục 4.1 tự tính tổng ước lượng theo tuần và theo milestone, so với sức chứa của nhóm."],
            ["Ticket trên GitHub Project", "Mỗi dòng ở Tab 4 là một issue, tạo bằng `node scripts/project/plan.mjs sync --apply`, đặt ở cột Backlog. Cột Link issue điền sau khi đồng bộ."],
            ["Tính nhất quán", "Script dừng nếu: một chức năng thiếu endpoint ở Tab 2 (trừ N14, N16), thiếu màn hình ở Tab 5 (trừ chức năng chạy phía máy chủ) hoặc thiếu task ở Tab 4; khóa ngoại ở Tab 3 trỏ tới bảng không tồn tại; wireframe bị thiếu; hàng ở Tab 1 sai số cột. Tên bảng và enum dùng ở Tab 2 phải khớp Tab 3 (rà soát khi review)."],
            ["Điểm chưa rõ", "Không tự suy diễn khi đặc tả chưa rõ hoặc phụ thuộc thông tin thực tế từ ĐHĐN: ghi vào Tab 1 mục 1.2 với trạng thái 'Chờ xác nhận' kèm đầu mối chốt (nội bộ nhóm hoặc đơn vị ĐHĐN / BTC thí điểm)."],
        ],
        "checklist": [
            "☑  Đã điền họ tên 5 thành viên ở Tab 1 mục 1.1 và tài khoản GitHub trong docs/project/plan.json.",
            "☐  Các mục 'Chờ xác nhận' ở Tab 1 mục 1.2 đã được chốt nội bộ hoặc gắn đầu mối xác nhận (đơn vị ĐHĐN / BTC thí điểm) và hạn chốt.",
            "☐  Đủ QT1–QT17 ở Tab 1 mục 1.3, mỗi quy tắc có cách hiện thực và ca vi phạm cần test.",
            "☐  Tab 2 có danh mục mã lỗi nghiệp vụ; Tab 3 mỗi khóa ngoại có hành vi khi xóa và có ≥ 3 quyết định thiết kế.",
            "☐  Tổng ước lượng ở Tab 4 không vượt sức chứa từng tuần; không task nào vượt 4 giờ.",
            f"{'☑' if all(t.get('issue') for t in plan.get('tasks', [])) else '☐'}  Toàn bộ issue đã tạo trên GitHub Project, cột Link issue ở Tab 4 đã điền.",
            "☐  Wireframe và design system đã được cả nhóm duyệt (Tab 5).",
            "☐  Link sheet này đã ghi vào docs/design/README.md trong repository.",
        ],
    }


# ---------------------------------------------------------------- xuất Excel

class SheetWriter:
    """Ghi một tab với định dạng thống nhất (Arial, tiêu đề xanh đậm, header xám, viền mảnh)."""

    def __init__(self, ws, widths):
        from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
        from openpyxl.utils import get_column_letter

        self.A, self.Bd, self.F, self.P, self.S = Alignment, Border, Font, PatternFill, Side
        self.ws, self.widths, self.r = ws, widths, 1
        for i, w in enumerate(widths, 1):
            ws.column_dimensions[get_column_letter(i)].width = w
        ws.sheet_view.showGridLines = False
        # In ngang khổ A4, co vừa chiều rộng trang (không cắt cột sang trang khác).
        ws.page_setup.orientation = "landscape"
        ws.page_setup.paperSize = 9
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        side = Side(style="thin", color="BFBFBF")
        self.border = Border(left=side, right=side, top=side, bottom=side)

    def _lines(self, text, width):
        cpl = max(6.0, width * 0.9)
        return sum(max(1, math.ceil(len(p) / cpl)) for p in str(text).split("\n"))

    def _cell(self, col, value, bold=False, color="000000", fill=None, border=False, size=10, wrap=True, valign="top", halign="left"):
        c = self.ws.cell(self.r, col, value)
        c.font = self.F(name="Arial", size=size, bold=bold, color=color)
        c.alignment = self.A(wrap_text=wrap, vertical=valign, horizontal=halign)
        if fill:
            c.fill = self.P("solid", fgColor=fill)
        if border:
            c.border = self.border
        return c

    def _merge(self, span):
        if span > 1:
            self.ws.merge_cells(start_row=self.r, start_column=1, end_row=self.r, end_column=span)

    def title(self, text, subtitle=None):
        self._cell(1, text, bold=True, color=NAVY, size=14, wrap=False)
        self.ws.row_dimensions[self.r].height = 24
        self.r += 1
        if subtitle:
            span = len(self.widths)
            self._merge(span)
            for c in range(1, span + 1):
                self._cell(c, None, fill=SUB)
            self._cell(1, subtitle, color="333333", fill=SUB)
            self.ws.row_dimensions[self.r].height = max(18, self._lines(subtitle, sum(self.widths)) * 13 + 6)
            self.r += 1
        self.r += 1

    def section(self, text):
        span = len(self.widths)
        self._merge(span)
        for c in range(1, span + 1):
            self._cell(c, None, fill=NAVY)
        self._cell(1, text, bold=True, color="FFFFFF", fill=NAVY, size=11, valign="center", wrap=False)
        self.ws.row_dimensions[self.r].height = 20
        self.r += 1

    def para(self, text, bold=False):
        span = len(self.widths)
        self._merge(span)
        self._cell(1, text, bold=bold)
        self.ws.row_dimensions[self.r].height = max(15, self._lines(text, sum(self.widths)) * 13 + 4)
        self.r += 1

    @staticmethod
    def _spans(values):
        """Nhóm các ô: ô SPAN nối vào ô có nội dung đứng trước nó. Trả [(cột đầu, cột cuối, giá trị)]."""
        spans = []
        for i, v in enumerate(values, 1):
            if v is SPAN and spans:
                start, _, value = spans[-1]
                spans[-1] = (start, i, value)
            else:
                spans.append((i, i, None if v is SPAN else v))
        return spans

    def _merge_range(self, start, end):
        if end > start:
            self.ws.merge_cells(start_row=self.r, start_column=start, end_row=self.r, end_column=end)

    def header(self, labels):
        for start, end, label in self._spans(labels):
            for c in range(start, end + 1):
                self._cell(c, label if c == start else None, bold=True, fill=GREY, border=True, valign="center", halign="center")
            self._merge_range(start, end)
        lines = max(self._lines(label or "", sum(self.widths[start - 1:end])) for start, end, label in self._spans(labels))
        self.ws.row_dimensions[self.r].height = min(409, max(22, lines * 13 + 6))
        self.r += 1

    def row(self, values, first_bold=True, fill=None, number_cols=()):
        n = 1
        for start, end, v in self._spans(values):
            is_num = start in number_cols
            first = first_bold and start == 1
            for col in range(start, end + 1):
                c = self._cell(col, v if col == start else None, bold=first, color=NAVY if first else "000000",
                               fill=fill, border=True, halign="right" if is_num else "left")
                if col == start and is_num and isinstance(v, (int, float)):
                    c.number_format = "0.0"
            self._merge_range(start, end)
            if not (isinstance(v, str) and v.startswith("=")):
                n = max(n, self._lines(v if v is not None else "", sum(self.widths[start - 1:end])))
        self.ws.row_dimensions[self.r].height = min(409, n * 13 + 5)
        self.r += 1

    def blank(self):
        self.r += 1


def task_labels(t):
    scope = t.get("scope") or ("docs" if t.get("area") == "design" else ("fe" if t.get("area") == "ux" else "be"))
    if scope == "docs":
        return "docs"
    kind = "feature" if t["type"] == "feature" else "chore"
    return f"{kind}, be, fe" if scope == "fullstack" else f"{kind}, {scope}"


def build_xlsx(analysis, api, db, ui, plan, guide):
    from openpyxl import Workbook

    apimap = apis_by_function(api)
    wb = Workbook()

    # ---- 0. Hướng dẫn
    ws = wb.active
    ws.title = "0. Hướng dẫn"
    w = SheetWriter(ws, [30, 86, 24])
    w.title("TÀI LIỆU THIẾT KẾ — UD_NEXUS (MILESTONE 1)",
            "Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Liên trường ĐHĐN · 64 chức năng · QT1–QT17 · Nhóm 5 thành viên")
    w.section("1. Mục đích và cách dùng")
    for p in guide["purpose"]:
        w.para(p)
    w.blank()
    w.section("2. Các tab")
    w.header(["Tab", "Nội dung", "Mục đích"])
    for r in guide["tabs"]:
        w.row(r)
    w.blank()
    w.section("3. Quy ước bắt buộc")
    w.header(["Nội dung", "Quy ước", SPAN])
    for r in guide["rules"]:
        w.row(r + [SPAN])
    w.blank()
    w.section("4. Checklist trước khi khóa Milestone 1")
    for p in guide["checklist"]:
        w.para(p)

    # ---- 1. Phân tích yêu cầu
    ws = wb.create_sheet("1. Phân tích yêu cầu")
    w = SheetWriter(ws, [16, 34, 62, 26, 48])
    w.title("TAB 1 — PHÂN TÍCH YÊU CẦU", "UD_NEXUS — Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Liên trường ĐHĐN (64 chức năng · QT1–QT17 · Nhóm 5 thành viên)")
    w.section("1.1. Thông tin chung")
    w.header(["Mục", "Nội dung", SPAN, SPAN, SPAN])
    for k, v in analysis["info"]:
        w.row([k, v, SPAN, SPAN, SPAN])
    w.blank()
    w.section("1.2. Làm rõ phạm vi và điểm cần xác nhận")
    w.header(["STT", "Hạng mục hoặc điểm cần làm rõ", "Kết luận / phương án đề xuất", "Trạng thái / đầu mối chốt", "Ảnh hưởng tới thiết kế"])
    for r in analysis["clarifications"]:
        w.row(r)
    w.blank()
    w.section("1.3. Quy tắc nghiệp vụ và cách hiện thực (QT1 – QT17)")
    w.para("Không lặp lại nội dung đặc tả; chỉ ghi mã, chức năng liên quan, cách hiện thực dự kiến (khớp Tab 2 và Tab 3), thời điểm kiểm và trường hợp vi phạm cần test. Chức năng N16 bao phủ test cho toàn bộ nhánh vi phạm.")
    w.header(["Mã", "Chức năng liên quan", "Cách hiện thực dự kiến", "Kiểm ở bước nào", "Trường hợp vi phạm cần test"])
    for r in analysis["rules"]:
        w.row(r)
    w.blank()
    w.section("1.4. Vòng đời trạng thái của các thực thể giao dịch")
    for lc in analysis["lifecycles"]:
        w.para(lc["title"], bold=True)
        w.header(["Trạng thái hiện tại", "Trạng thái tiếp theo", "Điều kiện chuyển", "Ai thực hiện", "QT liên quan"])
        for r in lc["rows"]:
            w.row(r)
        w.blank()

    # ---- 2. Tài liệu API
    ws = wb.create_sheet("2. Tài liệu API")
    w = SheetWriter(ws, [11, 34, 9, 44, 22, 46, 60])
    w.title("TAB 2 — TÀI LIỆU API", "UD_NEXUS · REST API (/api/v1) và Socket.IO. Đường dẫn, tên trường và mã lỗi là hợp đồng thiết kế để đối chiếu với OpenAPI và kiểm thử.")
    w.section("2.1. Quy ước chung")
    w.header(["Mục", "Quy ước", SPAN, SPAN, SPAN, SPAN, "Nguồn"])
    for c in api["conventions"]:
        w.row([c["item"], c["rule"], SPAN, SPAN, SPAN, SPAN, c.get("source", "")], fill=ALT)
    w.blank()
    w.para("Danh mục mã lỗi nghiệp vụ", bold=True)
    w.header(["HTTP", "Mã lỗi", SPAN, "Thông điệp và hướng dẫn khắc phục", SPAN, SPAN, SPAN])
    for e in sorted(api["errorCodes"], key=lambda e: (e["status"], e["code"])):
        w.row([e["status"], e["code"], SPAN, e["message"], SPAN, SPAN, SPAN])
    w.blank()
    w.section("2.2. Danh sách endpoint REST")
    w.header(["Mã API", "Chức năng (mã đặc tả)", "Method", "Đường dẫn", "Vai trò gọi được", "Dữ liệu vào", "Mã trả về chính"])
    for e in api["endpoints"]:
        fn = ", ".join(e["functions"]) + (f" ({', '.join(e['rules'])})" if e.get("rules") else "")
        w.row([e["id"], f"{fn} — {e['title']}", e["method"], e["path"], e["roles"], e["input"], e["responses"]])
    w.blank()
    w.section("2.3. Sự kiện Socket.IO")
    w.header(["Mã", "Namespace", "Chiều", "Sự kiện", "Vai trò", "Payload", "Ghi chú"])
    for e in api["socketEvents"]:
        w.row([e["id"], e.get("namespace", ""), e["direction"], e["event"], e["roles"], e["payload"], e.get("notes", "")])

    # ---- 3. Thiết kế CSDL
    ws = wb.create_sheet("3. Thiết kế CSDL")
    w = SheetWriter(ws, [22, 24, 16, 46, 34, 22, 30])
    w.title("TAB 3 — THIẾT KẾ CƠ SỞ DỮ LIỆU", "PostgreSQL · Prisma ORM. Mỗi dòng là một cột của một bảng; khóa chính dùng UUID (UUIDv7, riêng audit_logs dùng BIGSERIAL cho chuỗi băm); thời gian lưu UTC (TIMESTAMPTZ); trạng thái dùng VARCHAR + CHECK.")
    w.section("3.1. Bảng dữ liệu")
    w.header(["Bảng", "Cột", "Kiểu dữ liệu", "Ràng buộc", "Chỉ mục", "Khóa ngoại tới", "Hành vi khi xóa"])
    for i, t in enumerate(db["tables"]):
        fill = None if i % 2 == 0 else "F7F9FC"
        for c in t["columns"]:
            w.row([t["name"], c["name"], c["type"], c["constraints"], c["index"], c["fk"], c["onDelete"]], fill=fill)
    w.blank()
    w.para("Vai trò của từng bảng", bold=True)
    w.header(["Bảng", "Vai trò trong nghiệp vụ", SPAN, SPAN, SPAN, SPAN, SPAN])
    for t in db["tables"]:
        w.row([t["name"], t["purpose"], SPAN, SPAN, SPAN, SPAN, SPAN])
    w.blank()
    w.section("3.2. Quyết định thiết kế")
    w.header(["STT", "Vấn đề cần quyết", SPAN, "Phương án đã chọn", "Phương án đã cân nhắc nhưng bỏ", SPAN, "Lý do chọn"])
    for d in db["decisions"]:
        w.row([d["id"], d["issue"], SPAN, d["chosen"], d["rejected"], SPAN, d["reason"]])

    # ---- 4. Break tasks
    ws = wb.create_sheet("4. Break tasks")
    w = SheetWriter(ws, [18, 13, 7, 10, 46, 14, 16, 46, 11, 9, 16, 18, 9])
    w.title("TAB 4 — BREAK TASKS",
            "Mỗi dòng tương ứng một issue trên GitHub Project, tạo từ docs/project/plan.json và đặt ở cột Backlog. Mô tả chi tiết nằm trong issue; bảng này dùng để theo dõi tiến độ và đối chiếu ngân sách giờ.")
    tasks = plan["tasks"]
    n_members = len(plan["roles"])
    # Dòng đầu của bảng 4.2, tính trước để viết công thức ở 4.1:
    # section + header + các tuần + trống + header + các milestone + tổng + trống + header + các thành viên + trống + section + header.
    first = w.r + 10 + len(plan["sprints"]) + len(plan["milestones"]) + len(plan["roles"])
    last = first + len(tasks) - 1
    rng = lambda col: f"${col}${first}:${col}${last}"
    total_team_cap = sum(float(s["capacityHours"]) * n_members for s in plan["sprints"])
    w.section("4.1. Đối chiếu ngân sách giờ")
    w.header(["Tuần", "Tên", SPAN, "Từ", "Đến", "Sức chứa nhóm (giờ)", "Tổng ước lượng (giờ)", "Còn trống (giờ)", SPAN, SPAN, SPAN, SPAN, SPAN])
    for s in plan["sprints"]:
        r = w.r
        w.row([s["id"], s["name"], SPAN, s["start"], s["end"], float(s["capacityHours"]) * n_members,
               f'=SUMIF({rng("C")},"{formula_text(s["id"])}",{rng("I")})', f"=F{r}-G{r}", SPAN, SPAN, SPAN, SPAN, SPAN], number_cols=(6, 7, 8))
    w.blank()
    w.header(["Milestone", "Tên", SPAN, "Hạn", SPAN, "Số task", "Tổng ước lượng (giờ)", SPAN, SPAN, SPAN, SPAN, SPAN, SPAN])
    for m in plan["milestones"]:
        title = formula_text(m["title"])
        w.row([m["id"], m["title"], SPAN, milestone_due(plan, m), SPAN, f'=COUNTIF({rng("B")},"{title}")',
               f'=SUMIF({rng("B")},"{title}",{rng("I")})', SPAN, SPAN, SPAN, SPAN, SPAN, SPAN], number_cols=(6, 7))
    w.row(["Tổng", SPAN, SPAN, SPAN, SPAN, f"=COUNTA({rng('A')})", f"=SUM({rng('I')})", SPAN, SPAN, SPAN, SPAN, SPAN, SPAN], number_cols=(6, 7))
    w.blank()
    w.header(["Thành viên", "Vai trò", SPAN, SPAN, "Mục tiêu", "Sức chứa (giờ)", "Số task", "Ước lượng (giờ)", "Tỷ lệ thực (%)", SPAN, SPAN, SPAN, SPAN])
    for ro in plan["roles"]:
        r = w.r
        share = float(ro.get("share", 1.0 / n_members))
        rid = formula_text(ro["id"])
        member_label = f"{ro['id']} · {ro['member']}" if ro.get("member") else ro["id"]
        role_label = f"{ro['name']} (@{ro['github']})" if ro.get("github") else ro["name"]
        w.row([member_label, role_label, SPAN, SPAN, f"{int(round(share * 100))}%", round(total_team_cap * share, 1),
               f'=COUNTIF({rng("M")},"{rid}")', f'=SUMIF({rng("M")},"{rid}",{rng("I")})',
               f'=IF(SUM({rng("I")})>0,ROUND(H{r}/SUM({rng("I")})*100,1),0)', SPAN, SPAN, SPAN, SPAN], number_cols=(6, 7, 8, 9))
    w.blank()
    w.section("4.2. Danh sách task")
    w.header(["Mã", "Milestone", "Tuần", "Label", "Tiêu đề ticket", "Chức năng liên quan", "API liên quan",
              "Tiêu chí hoàn thành", "Ước lượng (giờ)", "Độ ưu tiên", "Phụ thuộc", "Link issue", "Phụ trách"])
    if w.r != first:
        raise RuntimeError(f"Bố cục Tab 4 thay đổi: bảng 4.2 bắt đầu ở dòng {w.r}, công thức đang trỏ dòng {first}")
    ms_title = {m["id"]: m["title"] for m in plan["milestones"]}
    repo = plan["project"]["repo"]
    for t in tasks:
        funcs = t.get("functions", [])
        apis = task_api_ids(t, apimap)
        issue_url = f"https://github.com/{repo}/issues/{t['issue']}" if t.get("issue") else ""
        w.row([t["id"], ms_title[t["milestone"]], t["sprint"], task_labels(t), t["title"],
               ", ".join(funcs) or "Yêu cầu chung", apis, "; ".join(t.get("done", [])), float(t["estimate"]), t["priority"],
               ", ".join(t.get("depends", [])) or "—", issue_url, t["owner"]], number_cols=(9,))

        if issue_url:
            ws.cell(w.r - 1, 12).hyperlink = issue_url

    # ---- 5. Thiết kế UI
    ws = wb.create_sheet("5. Thiết kế UI")
    w = SheetWriter(ws, [9, 26, 26, 18, 13, 16, 38, 40, 30])
    w.title("TAB 5 — THIẾT KẾ UI",
            "Next.js App Router · mobile-first cho sinh viên, desktop-first cho BTC/Giám khảo/Admin · WCAG 2.2 AA. Wireframe: docs/design/wireframes/index.html · Design system: docs/design/design-system.md, tokens.css")
    w.section("5.1. Quy ước giao diện")
    w.header(["Mục", "Quy ước", SPAN, SPAN, SPAN, SPAN, SPAN, SPAN, "Nguồn"])
    for c in ui["conventions"]:
        w.row([c["item"], c["rule"], SPAN, SPAN, SPAN, SPAN, SPAN, SPAN, c.get("source", "")], fill=ALT)
    w.blank()
    w.section("5.2. Danh sách màn hình")
    w.header(["Mã", "Màn hình", "Route", "Vai trò", "Bố cục", "Chức năng", "Thành phần chính", "Trạng thái (tải / trống / lỗi)", "Wireframe · API"])
    for s in ui["screens"]:
        apis = compact_ids([a for f in s["functions"] for a in apimap.get(f, [])], limit=5)
        wf = s.get("wireframe") or "—"
        w.row([s["id"], s["name"], s["route"], s["roles"], s["layout"], ", ".join(s["functions"]),
               s.get("components", "") + (f" · {s['notes']}" if s.get("notes") else ""), s.get("states", ""), f"{wf}\n{apis}"])
    w.blank()
    w.section("5.3. Luồng người dùng")
    w.header(["Mã", "Luồng", SPAN, "Vai trò", SPAN, "Chức năng", "Các bước (mã màn hình)", SPAN, SPAN])
    for f in ui["flows"]:
        w.row([f["id"], f["name"], SPAN, f["roles"], SPAN, ", ".join(f["functions"]), f["steps"], SPAN, SPAN])

    index = wb.create_sheet("Phụ lục NCKH")
    writer = SheetWriter(index, [34, 38])
    writer.header(["Nội dung", "Vị trí trong tài liệu"])
    for tab, key, label in [
        ("1. Phân tích yêu cầu", "QT13", "Quy tắc nghiệp vụ"),
        ("2. Tài liệu API", "API-135", "API nghiên cứu"),
        ("3. Thiết kế CSDL", "research_projects", "Cột dữ liệu nghiên cứu"),
        ("4. Break tasks", "T-151", "Task và tải giờ"),
        ("5. Thiết kế UI", "SC-42", "Màn hình NCKH & Lab-to-Market"),
    ]:
        anchor = next(cell.coordinate for cell in wb[tab]["A"] if cell.value == key)
        writer.row([label, tab])
        index.cell(writer.r - 1, 2).hyperlink = f"#'{tab}'!{anchor}"

    wb.properties.title = "Sheet thiết kế UD_NEXUS"
    wb.save(XLSX)


# ---------------------------------------------------------------- xuất Markdown

def md_escape(v):
    text = str(v if v is not None else "")
    return re.sub(r"(?<!\\)\|", r"\\|", text).replace("\r\n", "\n").replace("\n", "<br>")


def md_table(headers, rows):
    out = ["| " + " | ".join(headers) + " |", "|" + "|".join("---" for _ in headers) + "|"]
    out += ["| " + " | ".join(md_escape(c) for c in r) + " |" for r in rows]
    return "\n".join(out)


GEN = "<!-- TỰ SINH bằng `python scripts/design/build_sheet.py` từ docs/design/data/*.json và docs/project/plan.json. Đừng sửa tay. -->"


def build_markdown(analysis, api, db, ui, plan):
    apimap = apis_by_function(api)
    files = {}

    parts = [GEN, "", "# Tab 1 · Phân tích yêu cầu", "", "## 1.1. Thông tin chung", "", md_table(["Mục", "Nội dung"], analysis["info"]), "",
             "## 1.2. Làm rõ phạm vi và điểm cần xác nhận", "",
             md_table(["STT", "Hạng mục", "Kết luận / phương án đề xuất", "Trạng thái / đầu mối chốt", "Ảnh hưởng tới thiết kế"], analysis["clarifications"]), "",
             "## 1.3. Quy tắc nghiệp vụ và cách hiện thực", "",
             md_table(["Mã", "Chức năng", "Cách hiện thực", "Kiểm ở bước nào", "Ca vi phạm cần test"], analysis["rules"]), "",
             "## 1.4. Vòng đời trạng thái", ""]
    for lc in analysis["lifecycles"]:
        parts += [f"### {lc['title']}", "", md_table(["Hiện tại", "Tiếp theo", "Điều kiện", "Ai thực hiện", "QT"], lc["rows"]), ""]
    files["01-phan-tich-yeu-cau.md"] = "\n".join(parts)

    parts = [GEN, "", "# Tab 2 · Tài liệu API", "", "## 2.1. Quy ước chung", "",
             md_table(["Mục", "Quy ước", "Nguồn"], [[c["item"], c["rule"], c.get("source", "")] for c in api["conventions"]]), "",
             "### Mã lỗi nghiệp vụ", "",
             md_table(["HTTP", "Mã lỗi", "Thông điệp"], [[e["status"], e["code"], e["message"]] for e in sorted(api["errorCodes"], key=lambda e: (e["status"], e["code"]))]), "",
             "## 2.2. Endpoint REST", "",
             md_table(["Mã", "Chức năng", "QT", "Tên", "Method", "Đường dẫn", "Vai trò", "Dữ liệu vào", "Trả về"],
                      [[e["id"], ", ".join(e["functions"]), ", ".join(e.get("rules", [])), e["title"], e["method"], f"`{e['path']}`", e["roles"], e["input"], e["responses"]] for e in api["endpoints"]]), "",
             "## 2.3. Sự kiện Socket.IO", "",
             md_table(["Mã", "Namespace", "Chiều", "Sự kiện", "Vai trò", "Payload", "Ghi chú"],
                      [[e["id"], e.get("namespace", ""), e["direction"], f"`{e['event']}`", e["roles"], e["payload"], e.get("notes", "")] for e in api["socketEvents"]])]
    files["02-tai-lieu-api.md"] = "\n".join(parts)

    parts = [GEN, "", "# Tab 3 · Thiết kế CSDL", "", f"{len(db['tables'])} bảng PostgreSQL. Khóa chính dùng `UUID` (UUIDv7; riêng `audit_logs` dùng `BIGSERIAL` cho chuỗi băm); thời gian lưu UTC; trạng thái dùng `VARCHAR` + `CHECK`.", "", "## 3.1. Bảng dữ liệu", ""]
    for t in db["tables"]:
        parts += [f"### `{t['name']}`", "", t["purpose"], "",
                  md_table(["Cột", "Kiểu", "Ràng buộc", "Chỉ mục", "Khóa ngoại", "Khi xóa"],
                           [[f"`{c['name']}`", c["type"], c["constraints"], c["index"], c["fk"], c["onDelete"]] for c in t["columns"]]), ""]
    parts += ["## 3.2. Quyết định thiết kế", "",
              md_table(["STT", "Vấn đề", "Đã chọn", "Đã bỏ", "Lý do"], [[d["id"], d["issue"], d["chosen"], d["rejected"], d["reason"]] for d in db["decisions"]])]
    files["03-thiet-ke-csdl.md"] = "\n".join(parts)

    ms_title = {m["id"]: m["title"] for m in plan["milestones"]}
    total = sum(float(t["estimate"]) for t in plan["tasks"])
    parts = [GEN, "", "# Tab 4 · Break tasks", "",
             f"{len(plan['tasks'])} task, tổng {total:g} giờ. Lịch tuần, tải công việc theo người và nhóm theo milestone: xem [docs/project/02-tasks.md](../project/02-tasks.md).", "",
             md_table(["Mã", "Milestone", "Tuần", "Label", "Tiêu đề", "Chức năng", "API", "Tiêu chí hoàn thành", "Giờ", "Ưu tiên", "Phụ thuộc", "Phụ trách"],
                      [[f"[{t['id']}](https://github.com/{plan['project']['repo']}/issues/{t['issue']})" if t.get("issue") else t["id"], ms_title[t["milestone"]], t["sprint"], task_labels(t), t["title"], ", ".join(t.get("functions", [])) or "Yêu cầu chung",
                        task_api_ids(t, apimap),
                        "; ".join(t.get("done", [])), f"{float(t['estimate']):g}", t["priority"], ", ".join(t.get("depends", [])) or "—", t["owner"]]
                       for t in plan["tasks"]])]
    files["04-break-tasks.md"] = "\n".join(parts)

    parts = [GEN, "", "# Tab 5 · Thiết kế UI", "",
             "Wireframe: [wireframes/index.html](wireframes/index.html) · Design system: [design-system.md](design-system.md), [tokens.css](tokens.css)", "",
             "## 5.1. Quy ước giao diện", "", md_table(["Mục", "Quy ước", "Nguồn"], [[c["item"], c["rule"], c.get("source", "")] for c in ui["conventions"]]), "",
             "## 5.2. Màn hình", "",
             md_table(["Mã", "Màn hình", "Route", "Vai trò", "Bố cục", "Chức năng", "API", "Thành phần", "Trạng thái", "Wireframe"],
                      [[s["id"], s["name"], f"`{s['route']}`", s["roles"], s["layout"], ", ".join(s["functions"]),
                        compact_ids([a for f in s["functions"] for a in apimap.get(f, [])], limit=5),
                        s.get("components", ""), s.get("states", ""), f"[{s['wireframe']}]({s['wireframe']})" if s.get("wireframe") else "—"] for s in ui["screens"]]), "",
             "## 5.3. Luồng người dùng", "",
             md_table(["Mã", "Luồng", "Vai trò", "Chức năng", "Các bước"], [[f["id"], f["name"], f["roles"], ", ".join(f["functions"]), f["steps"]] for f in ui["flows"]])]
    files["05-thiet-ke-ui.md"] = "\n".join(parts)
    return files


def main(argv):
    unknown = [a for a in argv if a != "--check"]
    if unknown:
        print(f"Tham số không hợp lệ: {' '.join(unknown)}. Dùng: build_sheet.py [--check]")
        return 2
    analysis, api, db, ui = (load(DATA / f"{n}.json") for n in ("analysis", "api", "db", "ui"))
    plan = load(ROOT / "docs" / "project" / "plan.json")
    errors = cross_check(analysis, api, db, ui, plan) + check_auxiliary_docs(db, ui, api=api)
    if errors:
        print("Các tab chưa nhất quán:\n- " + "\n- ".join(errors))
        return 1
    files = build_markdown(analysis, api, db, ui, plan)
    if "--check" in argv:
        stale = [name for name, text in files.items()
                 if not (OUT_DIR / name).exists() or (OUT_DIR / name).read_text(encoding="utf-8").replace("\r\n", "\n") != text + "\n"]
        if stale:
            print("Markdown lệch với dữ liệu, chạy lại build_sheet.py: " + ", ".join(stale))
            return 1
        print("Các tab nhất quán; Markdown khớp dữ liệu.")
        return 0
    try:
        import openpyxl  # noqa: F401  (nạp trước để không ghi dở Markdown khi thiếu thư viện)
    except ImportError:
        print("Thiếu openpyxl: chạy `pip install openpyxl` rồi thử lại.")
        return 1
    for name, text in files.items():
        (OUT_DIR / name).write_text(text + "\n", encoding="utf-8", newline="\n")
    build_xlsx(analysis, api, db, ui, plan, guide_rows(plan))
    print(f"Đã ghi {XLSX.relative_to(ROOT)} và {len(files)} tệp Markdown trong docs/design/.")
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main(sys.argv[1:]))
