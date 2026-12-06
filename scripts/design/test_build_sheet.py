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
