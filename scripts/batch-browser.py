"""Check the multi-file workflow with real PDFs or a simulated API failure."""
import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


parser = argparse.ArgumentParser()
parser.add_argument("url")
parser.add_argument("files", nargs="+", type=Path)
parser.add_argument("--chromium", default=os.environ.get("DEMO_CHROMIUM"))
parser.add_argument("--simulate-failure", action="store_true")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
temp = root / "temp"
temp.mkdir(exist_ok=True)
files = [file.resolve(strict=True) for file in args.files]
assert len(files) == 4, "请使用四份国泰君安换股吸收合并海通证券的 PDF 原件。"


def check(browser):
    page = browser.new_page(viewport={"width": 1100, "height": 850})
    responses = []
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda response: responses.append(response) if response.url.endswith("/api/analyze") else None)
    page.goto(args.url, wait_until="networkidle")
    expect(page.locator("#event-count")).to_have_text("0")
    expect(page.locator("#pending-count")).to_have_text("0")

    if args.simulate_failure:
        broken = temp / "batch-damaged.pdf"
        broken.write_bytes(b"broken PDF fixture")
        selected = files + [broken]

        def simulate(route):
            text = route.request.post_data_json["text"]
            if "2024-065" in "".join(text.split()):
                route.fulfill(status=502, json={"error": "模拟模型接口失败"})
                return
            quote = next(line.strip() for line in text.splitlines() if len(line.strip()) >= 12)
            route.fulfill(json={
                "source": "simulated", "model": "模拟响应", "trades": [{
                    "buyer": "国泰君安", "target": "海通证券", "method": "swap",
                    "claims": [{"kind": "fact", "summary": "模拟分析", "quote": quote}],
                }],
            })

        page.route("**/api/analyze", simulate)
        expected = 3
    else:
        selected = files
        expected = 4

    def choose():
        page.locator("#import").click()
        upload = page.locator("#material-file")
        expect(upload).to_have_attribute("multiple", "")
        upload.set_input_files(selected)
        expect(page.locator("#batch-picker")).to_contain_text("4 份可分析")
        expect(page.locator(".batch-pick")).to_have_count(len(selected))
        page.locator(".batch-pick").nth(1).click()
        expect(page.locator("#file-status")).to_contain_text(files[1].name)

    choose()
    page.get_by_role("button", name="运行批量分析", exact=True).click()
    batch_status = page.locator("#batch-status")
    expect(batch_status).to_be_visible()
    expect(batch_status).not_to_contain_text("分析中", timeout=20000 if args.simulate_failure else 120000)
    report = [{"status": r.status, "input": r.request.post_data_json["text"], "response": r.json()} for r in responses]
    audit_file = temp / ("batch-simulated.json" if args.simulate_failure else "batch-real.json")
    audit_file.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    expect(batch_status).to_contain_text(f"已取得结果 {expected} / {len(selected)} 份")
    expect(batch_status).to_contain_text("有文件待处理" if args.simulate_failure else "已完成")
    expect(page.locator("[data-batch-file]")).to_have_count(len(selected))
    expect(page.locator("#pending-count")).to_have_text(str(expected))
    expect(page.locator("#alert-count")).to_have_text("0")
    expect(page.locator("#event-count")).to_have_text("0")
    assert len(responses) == 4

    if args.simulate_failure:
        expect(page.locator(".batch-results")).to_contain_text("模拟模型接口失败")
        expect(page.locator(".batch-results")).to_contain_text("无法读取文件")
    else:
        assert all(entry["response"]["source"] == "live" and entry["response"]["trades"] for entry in report)
        expect(page.locator(".batch-results")).to_contain_text("中国证监会")
        page.screenshot(path=temp / "batch-real.png")

    page.get_by_role("button", name="查看证据", exact=True).first.click()
    expect(page.get_by_role("dialog")).to_contain_text("PDF 第 1 页")
    page.get_by_role("button", name="返回批次", exact=True).click()
    expect(batch_status).to_be_visible()
    page.get_by_role("button", name="关闭", exact=True).click()
    page.reload(wait_until="networkidle")
    page.locator(".batch-history button").first.click()
    expect(batch_status).to_contain_text(f"已取得结果 {expected} / {len(selected)} 份")
    page.get_by_role("button", name="关闭", exact=True).click()

    if not args.simulate_failure:
        choose()
        page.get_by_role("button", name="运行批量分析", exact=True).click()
        expect(batch_status).to_contain_text("已完成")
        expect(page.locator("[data-batch-file]")).to_have_count(4)
        assert len(responses) == 4
        expect(page.locator("#pending-count")).to_have_text("4")
        page.get_by_role("button", name="关闭", exact=True).click()
        expect(page.locator(".batch-history button")).to_have_count(1)
        expect(page.locator(".material-row")).to_have_count(0)

    page.locator("#reset").click()
    page.get_by_role("button", name="确认重置", exact=True).click()
    expect(page.locator("#pending-count")).to_have_text("0")
    expect(page.locator(".batch-history")).to_have_count(0)
    assert not errors, errors
    page.close()
    print(json.dumps({"files": len(selected), "results": expected, "simulated": args.simulate_failure, "reset": "passed"}))


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=args.chromium, headless=True)
    try:
        check(browser)
    finally:
        browser.close()
