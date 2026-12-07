# -*- coding: utf-8 -*-
"""Test cho build_sheet.py. Chạy: python -m pytest scripts/design"""
import copy
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_sheet as bs  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def load_all():
    data = {n: bs.load(bs.DATA / f"{n}.json") for n in ("analysis", "api", "db", "ui")}
    data["plan"] = bs.load(ROOT / "docs" / "project" / "plan.json")
    return data


def check(d):
    return bs.cross_check(d["analysis"], d["api"], d["db"], d["ui"], d["plan"])


def test_committed_design_is_consistent():
    assert check(load_all()) == []


def test_reports_function_without_endpoint_screen_or_task():
    d = load_all()
    d["plan"]["functionCatalog"]["Z99"] = "pilot"
    errors = "\n".join(check(d))
    assert "Tab 2: chức năng Z99 chưa có endpoint" in errors
    assert "Tab 5: chức năng Z99 chưa có màn hình" in errors
    assert "Tab 4: chức năng Z99 chưa có task" in errors


def test_reports_foreign_key_to_missing_table():
    d = load_all()
    d["db"]["tables"][1]["columns"][1]["fk"] = "ghost_table.id"
    assert any("ghost_table" in e for e in check(d))


def test_reports_ragged_analysis_rows():
    d = load_all()
    d["analysis"]["rules"][0] = d["analysis"]["rules"][0][:4]
    d["analysis"]["lifecycles"][0]["rows"][0].append("thừa")
    errors = "\n".join(check(d))
    assert "analysis.rules hàng 1 có 4 ô, cần 5" in errors
    assert "hàng 1 có 6 ô, cần 5" in errors


def test_reports_duplicate_milestone_titles():
    d = load_all()
    d["plan"]["milestones"][1]["title"] = d["plan"]["milestones"][0]["title"]
    assert any("trùng tiêu đề milestone" in e for e in check(d))


def test_milestone_due_follows_week_order_not_list_order():
    plan = load_all()["plan"]
    m = copy.deepcopy(next(m for m in plan["milestones"] if len(m["sprints"]) > 1))
    expected = bs.milestone_due(plan, m)
    m["sprints"] = list(reversed(m["sprints"]))
    assert bs.milestone_due(plan, m) == expected


def test_milestone_due_rejects_unknown_weeks():
    plan = load_all()["plan"]
    with pytest.raises(ValueError):
        bs.milestone_due(plan, {"id": "MX", "sprints": ["W99"]})


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("a|b", "a\\|b"), ("a\\|b", "a\\|b"), ("dòng 1\ndòng 2", "dòng 1<br>dòng 2"), (None, ""), (3.5, "3.5")],
)
def test_md_escape_keeps_tables_intact(raw, expected):
    assert bs.md_escape(raw) == expected


def test_formula_text_doubles_quotes():
    assert bs.formula_text('Milestone "A"') == 'Milestone ""A""'


def test_markdown_rows_have_constant_width():
    d = load_all()
    files = bs.build_markdown(d["analysis"], d["api"], d["db"], d["ui"], d["plan"])
    for name, text in files.items():
        header_width = None
        for line in text.splitlines():
            if not line.startswith("|"):
                header_width = None  # hết một bảng
                continue
            cells = len(line.replace("\\|", "").split("|")) - 2
            if header_width is None:
                header_width = cells
            assert cells == header_width, f"{name}: hàng có {cells} cột, tiêu đề có {header_width}: {line[:80]}"


def test_unknown_argument_is_rejected(capsys):
    assert bs.main(["--chek"]) == 2
    assert "Tham số không hợp lệ" in capsys.readouterr().out


def test_check_mode_passes_on_committed_files():
    assert bs.main(["--check"]) == 0


def test_spans_group_cells():
    s = bs.SPAN
    assert bs.SheetWriter._spans(["a", s, s, "b", "c", s]) == [(1, 3, "a"), (4, 4, "b"), (5, 6, "c")]


def test_json_sources_are_valid_utf8_json():
    for name in ("analysis", "api", "db", "ui"):
        json.loads((bs.DATA / f"{name}.json").read_text(encoding="utf-8"))


def test_nckh_coverage_across_all_five_tabs():
    d = load_all()
    r_codes = {f"R{i:02d}" for i in range(1, 11)}
    assert r_codes.issubset(set(d["plan"]["functionCatalog"]))
    assert {f"QT{i}" for i in range(13, 18)}.issubset({r[0] for r in d["analysis"]["rules"]})
    assert r_codes.issubset({f for e in d["api"]["endpoints"] for f in e["functions"]})
    assert r_codes.issubset({f for s in d["ui"]["screens"] for f in s["functions"]})
    assert not (r_codes & set(d["ui"].get("deferredFunctions", [])))
    assert r_codes.issubset({f for t in d["plan"]["tasks"] for f in t.get("functions", [])})
    tables = {t["name"] for t in d["db"]["tables"]}
    assert {
        "research_projects",
        "research_members",
        "research_decisions",
        "research_reports",
        "research_acceptances",
        "research_competition_links",
    }.issubset(tables)


def test_reports_http_status_mismatch_and_unknown_error_code():
    d = load_all()
    d["api"]["endpoints"][0]["responses"] += " / 418 TEAPOT_UNKNOWN"
    d["analysis"]["rules"][7][4] = d["analysis"]["rules"][7][4].replace("400 LINK_DOMAIN_NOT_ALLOWED", "409 LINK_DOMAIN_NOT_ALLOWED")
    errors = "\n".join(check(d))
    assert "mã lỗi TEAPOT_UNKNOWN" in errors
    assert "lệch HTTP status cho LINK_DOMAIN_NOT_ALLOWED" in errors


def test_reports_duplicate_endpoint_and_duplicate_ui_route():
    d = load_all()
    d["api"]["endpoints"].append(copy.deepcopy(d["api"]["endpoints"][0]))
    d["api"]["endpoints"][-1]["id"] = "API-999"
    d["ui"]["screens"][1]["route"] = d["ui"]["screens"][0]["route"]
    errors = "\n".join(check(d))
    assert "trùng cặp method/path" in errors
    assert "trùng route" in errors


def test_reports_lifecycle_state_not_in_db_enum():
    d = load_all()
    d["analysis"]["lifecycles"][-1]["rows"][0][1] = "IN_PROGRESS"
    errors = "\n".join(check(d))
    assert "trạng thái IN_PROGRESS" in errors


def test_reports_ws05_missing_drop_message_kind_enum():
    d = load_all()
    ws05 = next(e for e in d["api"]["socketEvents"] if e["id"] == "WS-05")
    ws05["payload"] = "{messageId, alias, kind (USER|SYSTEM), text, createdAt}"
    errors = "\n".join(check(d))
    assert "WS-05 payload thiếu giá trị enum drop_messages.kind = SYSTEM_PROMPT" in errors
    assert "WS-05 payload thiếu giá trị enum drop_messages.kind = SYSTEM_NOTICE" in errors


def test_reports_db_hygiene_violations():
    d = load_all()
    t = next(x for x in d["db"]["tables"] if x["name"] == "research_projects")
    t["columns"] = [c for c in t["columns"] if not c["name"].endswith("_at")]
    t["columns"][0]["type"] = "BIGSERIAL"
    t["columns"][1]["onDelete"] = "—"
    errors = "\n".join(check(d))
    assert "bảng research_projects thiếu cột thời gian" in errors
    assert "research_projects.id phải dùng UUID" in errors
    assert "thiếu hành vi onDelete" in errors


def test_reports_stale_qt12_in_t120():
    d = load_all()
    t120 = next(t for t in d["plan"]["tasks"] if t["id"] == "T-120")
    t120["title"] = "Ma trận kiểm thử QT1–QT12 và bổ sung ca còn thiếu"
    assert any("T-120 vẫn ghi QT1–QT12" in e for e in check(d))


def test_auxiliary_docs_pass_and_catch_stale_nckh_or_missing_enum(tmp_path):
    d = load_all()
    assert bs.check_auxiliary_docs(d["db"], d["ui"]) == []
    bad_contract = tmp_path / "CONTRACT.md"
    bad_contract.write_text("# Empty contract\n", encoding="utf-8")
    bad_tradeoff = tmp_path / "06-tradeoff.md"
    bad_tradeoff.write_text("AWAITING_UNIT → IN_PROGRESS → NOT_ACCEPTED\n", encoding="utf-8")
    errors = "\n".join(bs.check_auxiliary_docs(d["db"], d["ui"], bad_contract, bad_tradeoff))
    assert "CONTRACT.md: thiếu tên bảng" in errors
    assert "CONTRACT.md: thiếu danh mục enum" in errors
    assert "06-tradeoff.md: còn trạng thái NCKH cũ" in errors


def test_reports_purge_after_blocked_by_restrict_fk():
    d = load_all()
    rooms = next(t for t in d["db"]["tables"] if t["name"] == "drop_rooms")
    rooms["columns"].append({
        "name": "purge_after",
        "type": "TIMESTAMPTZ",
        "constraints": "NOT NULL",
        "index": "—",
        "fk": "—",
        "onDelete": "—",
    })
    errors = "\n".join(check(d))
    assert "bảng dọn định kỳ drop_rooms (purge_after) sẽ lỗi khóa ngoại" in errors


def test_reports_missing_qt12_pii_anonymization_and_varchar_overflow():
    d = load_all()
    users = next(t for t in d["db"]["tables"] if t["name"] == "users")
    sc = next(c for c in users["columns"] if c["name"] == "student_code")
    sc["constraints"] = "NULL; UNIQUE (university_id, student_code)"
    st = next(c for c in users["columns"] if c["name"] == "verification_status")
    st["type"] = "VARCHAR(10)"
    errors = "\n".join(check(d))
    assert "users.student_code là trường định danh cá nhân nhưng thiếu quy tắc ẩn danh hóa (QT12)" in errors
    assert "users.verification_status (VARCHAR(10)) quá ngắn cho giá trị enum" in errors


def test_l01_reports_nonexistent_table_column_references():
    d = load_all()
    d["analysis"]["clarifications"][0][2] += " (xem competitions.missing_col)"
    d["analysis"]["rules"][6][2] += " (xem rounds.deadline_at)"
    d["api"]["endpoints"][0]["responses"] += " / cập nhật users.ghost_column và tải report.xlsx"
    d["api"]["socketEvents"][0]["notes"] += " / đọc drop_rooms.fake_col"
    errors = "\n".join(check(d))
    assert "Tab 1: tham chiếu cột không tồn tại competitions.missing_col (clarifications#1)" in errors
    assert "Tab 1: tham chiếu cột không tồn tại rounds.deadline_at (QT7)" in errors
    assert "Tab 2: tham chiếu cột không tồn tại users.ghost_column (API-01)" in errors
    assert "Tab 2: tham chiếu cột không tồn tại drop_rooms.fake_col (WS-01)" in errors
    assert "report.xlsx" not in errors


def test_l03_reports_bare_http_error_socket_unknown_error_and_orphan_qt_error():
    d = load_all()
    d["api"]["endpoints"][0]["responses"] += " / 404 ngoài phạm vi / 409 sai trạng thái (p95 < 500 ms)"
    d["api"]["socketEvents"][3]["notes"] = "Ack {messageId} hoặc lỗi WS_BAD_ERR"
    d["api"]["socketEvents"][9]["notes"] = "Ack hoặc {errorCode: 'WS_UNKNOWN_CODE'}"
    d["api"]["socketEvents"][13]["notes"] = "Ack {messageId} hoặc WS_BAD_ACK"
    d["analysis"]["rules"][0][4] += "; ca test mới → 409 SCORE_LOCKED"
    errors = "\n".join(check(d))
    assert "Tab 2: mã HTTP 404 ở API-01 thiếu mã lỗi chuẩn (ERROR_CODE)" in errors
    assert "Tab 2: mã HTTP 409 ở API-01 thiếu mã lỗi chuẩn (ERROR_CODE)" in errors
    assert "mã HTTP 500 ở API-01" not in errors
    assert "Tab 2: mã lỗi WS_BAD_ERR ở WS-04 chưa khai báo trong errorCodes" in errors
    assert "Tab 2: mã lỗi WS_UNKNOWN_CODE ở WS-10 chưa khai báo trong errorCodes" in errors
    assert "Tab 2: mã lỗi WS_BAD_ACK ở WS-14 chưa khai báo trong errorCodes" in errors
    assert "Tab 1/2: ca vi phạm 409 SCORE_LOCKED của QT1 chưa xuất hiện ở endpoint nào gắn QT1" in errors


def test_l04_and_l06_auxiliary_docs_catch_missing_prefix_and_dangling_nckh_ref(tmp_path):
    d = load_all()
    assert bs.check_auxiliary_docs(d["db"], d["ui"], api=d["api"]) == []
    contract = (bs.DATA / "CONTRACT.md").read_text(encoding="utf-8")
    bad_contract = tmp_path / "CONTRACT.md"
    bad_contract.write_text(contract.replace("`/invitations`, ", ""), encoding="utf-8")
    bad_nckh = tmp_path / "bo-sung-nckh.md"
    bad_nckh.write_text("Tham chiếu API-999 và WS-99\n", encoding="utf-8")
    d_extra = copy.deepcopy(d)
    d_extra["api"]["endpoints"].append({
        "id": "API-997",
        "functions": ["U01"],
        "rules": [],
        "title": "Prefix chưa khai báo",
        "method": "GET",
        "path": "/api/v1/undeclared-group/items",
        "roles": "Sinh viên",
        "input": "—",
        "responses": "200",
    })
    errors = "\n".join(bs.check_auxiliary_docs(d_extra["db"], d_extra["ui"], bad_contract, api=d_extra["api"], nckh_path=bad_nckh))
    assert "CONTRACT.md: thiếu nhóm đường dẫn /invitations" in errors
    assert "CONTRACT.md: thiếu nhóm đường dẫn /undeclared-group (dùng ở API-997)" in errors
    assert "bo-sung-nckh.md: tham chiếu mã endpoint không tồn tại API-999" in errors
    assert "bo-sung-nckh.md: tham chiếu mã sự kiện không tồn tại WS-99" in errors


def test_l07_nckh_contract_doc_covers_every_research_endpoint(tmp_path):
    d = load_all()
    real = (bs.OUT_DIR / "07-hop-dong-phan-quyen-nckh.md").read_text(encoding="utf-8")
    bad_doc = tmp_path / "07-hop-dong-phan-quyen-nckh.md"
    bad_doc.write_text(real.replace("`API-157`", "`API-998`"), encoding="utf-8")
    errors = "\n".join(bs.check_auxiliary_docs(d["db"], d["ui"], api=d["api"], nckh_contract_path=bad_doc))
    assert "07-hop-dong-phan-quyen-nckh.md: tham chiếu mã endpoint không tồn tại API-998" in errors
    assert "07-hop-dong-phan-quyen-nckh.md: ma trận phân quyền thiếu endpoint NCKH API-157" in errors


def test_l05_reports_bad_prefix_unknown_qt_and_unpacked_method_duplicate():
    d = load_all()
    d["api"]["endpoints"].append({
        "id": "API-998",
        "functions": ["U03"],
        "rules": ["QT99"],
        "title": "Test sai prefix và QT",
        "method": "DELETE",
        "path": "/v1/me/pbl-projects/{projectId}",
        "roles": "Sinh viên",
        "input": "—",
        "responses": "204",
    })
    d["api"]["endpoints"].append({
        "id": "API-999",
        "functions": ["U03"],
        "rules": [],
        "title": "Trùng method tách từ API-10",
        "method": "DELETE",
        "path": "/api/v1/me/pbl-projects/{projectId}",
        "roles": "Sinh viên",
        "input": "—",
        "responses": "204",
    })
    d["api"]["endpoints"].append(copy.deepcopy(next(e for e in d["api"]["endpoints"] if e["id"] == "API-43")))
    d["api"]["endpoints"][-1]["id"] = "API-996"
    errors = "\n".join(check(d))
    assert "API-998 sai tiền tố đường dẫn /v1/me/pbl-projects/{projectId}" in errors
    assert "API-998 gắn mã quy tắc lạ QT99" in errors
    assert "trùng cặp method/path DELETE /api/v1/me/pbl-projects/{projectId}" in errors
    assert "trùng cặp method/path POST | DELETE /api/v1/teams/{teamId}/mentor-bookings[/{bookingId}]" in errors


def test_l06_reports_dangling_api_and_ws_cross_references():
    d = load_all()
    d["api"]["conventions"][0]["rule"] += " (xem API-997)"
    d["api"]["endpoints"][0]["responses"] += " (xem API-999 và WS-99)"
    d["api"]["socketEvents"][0]["notes"] += " (xem API-996 và WS-98)"
    d["ui"]["screens"][0]["notes"] = "Gọi API-998"
    errors = "\n".join(check(d))
    assert "Tab 2 (Tiền tố đường dẫn): tham chiếu mã endpoint không tồn tại API-997" in errors
    assert "Tab 2 (API-01): tham chiếu mã endpoint không tồn tại API-999" in errors
    assert "Tab 2 (API-01): tham chiếu mã sự kiện không tồn tại WS-99" in errors
    assert "Tab 2 (WS-01): tham chiếu mã endpoint không tồn tại API-996" in errors
    assert "Tab 2 (WS-01): tham chiếu mã sự kiện không tồn tại WS-98" in errors
    assert "Tab 5 (SC-01): tham chiếu mã endpoint không tồn tại API-998" in errors
