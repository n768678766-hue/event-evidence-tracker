"""Verify the review workflow with the four official PDFs and retained model responses."""
import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import Error, expect, sync_playwright


CASES = (
    ("planning", "2024-09-06", "2024-09-13", "停牌", "https://static.cninfo.com.cn/finalpage/2024-09-13/1221216616.PDF"),
    ("proposal", "2024-10-09", "2024-10-10", "董事会", "https://static.cninfo.com.cn/finalpage/2024-10-10/1221356683.PDF"),
    ("approved", "2025-01-17", "2025-01-18", "出具", "https://static.cninfo.com.cn/finalpage/2025-01-18/1222366968.PDF"),
    ("implemented", "2025-03-14", "2025-03-17", "H股换股实施已完成", "https://static.cninfo.com.cn/finalpage/2025-03-17/1222816248.PDF"),
)
parser = argparse.ArgumentParser()
parser.add_argument("url")
parser.add_argument("files", nargs=4, type=Path)
parser.add_argument("--audit", type=Path, default=Path("temp/batch-real.json"))
parser.add_argument("--pending-state", type=Path, help="Resume a previously imported batch without reading the PDFs again.")
parser.add_argument("--stage-review", action="store_true", help="Verify AI stage suggestions returned with the initial analysis.")
parser.add_argument("--chromium", default=os.environ.get("DEMO_CHROMIUM"))
args = parser.parse_args()
saved = json.loads(args.audit.read_text(encoding="utf-8"))
responses = {entry["input"]: entry["response"] for entry in saved if entry["status"] == 200}
assert len(responses) == 4, "需要四份公告的成功分析流水。"


def check(browser):
    page = browser.new_page(viewport={"width": 1150, "height": 780})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    calls = []

    def replay(route):
        text = route.request.post_data_json["text"]
        calls.append(text)
        route.fulfill(json=responses[text])

    page.route("**/api/analyze", replay)
    if args.pending_state:
        snapshot = args.pending_state.read_text(encoding="utf-8")
        page.add_init_script("""if (!localStorage.getItem('ma-evidence-workspace-v1')) {
            localStorage.setItem('ma-evidence-workspace-v1', """ + json.dumps(snapshot) + "); }")

    def load_workspace():
        for attempt in range(3):
            try:
                page.goto(args.url, wait_until="domcontentloaded", timeout=15000)
                expect(page.locator("#events")).not_to_be_empty(timeout=12000)
                return
            except (Error, AssertionError):
                if attempt == 2:
                    raise

    load_workspace()
    if not args.pending_state:
        for _ in range(2):
            page.locator("#import").click()
            page.locator("#material-file").set_input_files(args.files)
            expect(page.locator("#batch-picker")).to_contain_text("4 份可分析", timeout=25000)
            page.get_by_role("button", name="运行批量分析", exact=True).click()
            expect(page.locator("#batch-status")).to_contain_text("已完成")
            expect(page.locator("#pending-count")).to_have_text("4")
            if args.stage_review:
                expect(page.locator(".batch-screen .tag")).to_have_text(
                    ["筹划中", "已披露预案", "已获监管批复", "换股实施完成"]
                )
                expect(page.locator("#event-count")).to_have_text("0")
            page.get_by_role("button", name="关闭", exact=True).click()
        pending = page.evaluate("localStorage.getItem('ma-evidence-workspace-v1')")
        Path("temp/review-pending.json").write_text(pending, encoding="utf-8")
    load_workspace()
    expect(page.locator(".batch-history button")).to_have_count(1)
    expect(page.locator(".material-row")).to_have_count(0)
    page.locator("#pending").click()
    expect(page.get_by_role("dialog").locator(".batch-history button")).to_have_count(1)
    expect(page.get_by_role("dialog").locator(".material-row")).to_have_count(0)
    page.get_by_role("dialog").locator(".batch-history button").click()

    for index, (stage, occurred, disclosed, hint, url) in enumerate(CASES):
        row = page.locator("[data-batch-file]").filter(has_text=args.files[index].name)
        row.get_by_role("button", name="查看证据").click()
        if args.stage_review:
            screening = page.locator(".model-trade .review-ai")
            expect(screening.get_by_role("heading", name="AI 初审")).to_be_visible()
            expect(screening.locator("blockquote small")).to_have_text("PDF 第 1 页")
        review = page.get_by_role("button", name="人工核验", exact=True)
        toolbar = page.locator(".review-toolbar")
        expect(toolbar).to_contain_text("实时模型")
        expect(toolbar).to_contain_text("待核验")
        assert review.bounding_box()["x"] < page.get_by_role("button", name="返回批次").bounding_box()["x"]
        top = toolbar.bounding_box()["y"]
        page.locator("dialog").evaluate("el => el.scrollTop = 280")
        assert page.locator("dialog").evaluate("el => el.scrollTop") > 0
        assert abs(toolbar.bounding_box()["y"] - top) < 2
        review.click()
        if args.stage_review:
            call_count = len(calls)
            expect(page.get_by_role("heading", name="人工复核")).to_be_visible()
            expect(page.locator('[name="stage"]')).to_have_value("")
            page.get_by_role("button", name="采用 AI 建议").click()
            expect(page.locator('[name="stage"]')).to_have_value(stage)
            expect(page.get_by_role("checkbox")).not_to_be_checked()
            page.locator('[name="stage"]').select_option("terminated" if stage == "planning" else "planning")
            assert len(calls) == call_count
        action = "新建事件" if index == 0 else "关联到已有事件"
        page.get_by_role("radio", name=action, exact=True).check()
        if index:
            page.locator('[name="eventKey"]').select_option(index=1)
        source_link = page.get_by_label("官方公告链接（选填）")
        expect(source_link).not_to_have_attribute("required", "")
        if index >= 2:
            source_link.fill(url)
        page.get_by_label("事件发生日期").fill(occurred if index else "2024-09-31")
        page.get_by_label("公告披露日期").fill(disclosed)
        page.locator('[name="stage"]').select_option(stage)
        if not args.stage_review:
            claim = page.locator('[name="claimIndex"] option').filter(has_text=hint).first
            page.locator('[name="claimIndex"]').select_option(claim.get_attribute("value"))
        if index >= 2:
            expect(page.get_by_role("link", name="打开公告原文")).to_have_attribute("href", url + "#page=1")
        else:
            expect(page.get_by_role("link", name="打开公告原文")).not_to_be_visible()
        page.get_by_role("checkbox").check()
        if index == 0:
            page.get_by_role("button", name="确认写入时间线").click()
            expect(page.locator("#review-error")).to_contain_text("日期")
            page.get_by_label("事件发生日期").fill(occurred)
        page.get_by_role("button", name="确认写入时间线").click()
        expect(page.locator("#batch-status")).to_contain_text(f"已核验 {index + 1} 份")
        expect(page.locator("#event-count")).to_have_text("1")
        expect(page.locator("#pending-count")).to_have_text(str(3 - index))

    page.get_by_role("button", name="关闭", exact=True).click()
    expect(page.locator(".headline")).to_contain_text("换股实施完成")
    for index, (_, occurred, _, _, url) in enumerate(CASES):
        item = page.locator(".version").filter(has_text=occurred)
        expect(item).to_have_count(1)
        item.click()
        expect(page.locator("#evidence")).to_contain_text("人工核验")
        if index >= 2:
            expect(page.locator("#evidence").get_by_role("link", name="打开原文")).to_have_attribute("href", url + "#page=1")
        else:
            expect(page.locator("#evidence")).to_contain_text("PDF 第 1 页")
            page.get_by_role("button", name="查看导入正文").click()
            expect(page.locator("dialog details[open] .pasted-text")).to_contain_text("国泰君安")
            page.get_by_role("button", name="查看时间线").click()
    page.locator("#demo").click()
    expect(page.locator(".headline")).to_contain_text("已披露预案")
    page.locator("#demo").click()
    expect(page.locator(".headline")).to_contain_text("换股实施完成")
    load_workspace()
    expect(page.locator(".version")).to_have_count(4)
    expect(page.locator("#pending-count")).to_have_text("0")
    expect(page.locator(".headline")).to_contain_text("换股实施完成")
    assert len(calls) == (0 if args.pending_state else 4)
    assert not errors, errors
    page.set_viewport_size({"width": 1440, "height": 1150})
    page.screenshot(path=Path("temp/review-completed.png"))
    page.close()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=args.chromium, headless=True)
    try:
        check(browser)
    finally:
        browser.close()
print("Review toolbar, one batch, one event, four evidence revisions, and reload verified.")
