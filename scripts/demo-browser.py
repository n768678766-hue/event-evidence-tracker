"""Run anonymous Chromium QA. Pass --record for the timed demonstration."""
import argparse
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("url")
parser.add_argument("--record", action="store_true")
parser.add_argument("--chromium", default=os.environ.get("DEMO_CHROMIUM"))
parser.add_argument("--pdf", type=Path)
parser.add_argument("--docx", type=Path)
args = parser.parse_args()


def play(browser):
    demo_folder = ROOT / "outputs"
    demo_folder.mkdir(exist_ok=True)
    size = {"width": 1366, "height": 850}
    context = browser.new_context(
        viewport=size,
        locale="zh-CN",
        record_video_dir=demo_folder if args.record else None,
        record_video_size=size if args.record else None,
    )
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    response = page.goto(args.url, wait_until="networkidle")
    assert response and response.status == 200
    status = page.locator(".headline")
    expect(page.locator("#event-count")).to_have_text("0")
    expect(page.locator("#pending-count")).to_have_text("0")
    expect(page.get_by_role("heading", name="从一份公告开始")).to_be_visible()
    expect(page.get_by_text("海光信息", exact=False)).to_have_count(0)

    def caption(text, seconds=0):
        if not args.record:
            return
        page.evaluate("""text => {
            let tray = document.getElementById('recording-caption');
            if (!tray) {
                tray = document.createElement('div');
                tray.id = 'recording-caption';
                Object.assign(tray.style, {
                    position: 'fixed', bottom: '18px', left: '50%', transform: 'translateX(-50%)',
                    borderRadius: '9px', padding: '9px 17px', color: '#fff',
                    backgroundColor: '#173d38', fontSize: '17px', boxShadow: '0 4px 22px #0003',
                    zIndex: '100', pointerEvents: 'none', whiteSpace: 'nowrap'
                });
                document.body.append(tray);
                const dot = document.createElement('div');
                Object.assign(dot.style, {
                    position: 'fixed', width: '15px', height: '15px', zIndex: '110',
                    border: '2px solid white', borderRadius: '50%', background: '#187b68',
                    boxShadow: '0 1px 4px #0005', pointerEvents: 'none',
                    transform: 'translate(-50%,-50%)'
                });
                document.body.append(dot);
                addEventListener('mousemove', e => {
                    dot.style.left = e.clientX + 'px';
                    dot.style.top = e.clientY + 'px';
                });
            }
            tray.textContent = text;
        }""", text)
        page.wait_for_timeout(seconds * 1000)

    def click(locator):
        if args.record:
            box = locator.bounding_box()
            if box:
                page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=12)
                page.wait_for_timeout(200)
        locator.click()

    def open_material(target):
        click(target.get_by_role("button", name="导入公告", exact=True))
        entry = target.get_by_role("dialog").get_by_role("button", name="导入新公告或材料", exact=True)
        if entry.is_visible():
            click(entry)
        expect(target.locator("#material-file")).to_be_visible()

    def analyze(expected_count, sample):
        material = page.locator("#input-text").input_value()
        attempted_at = datetime.now(timezone.utc).isoformat()
        with page.expect_response(lambda res: res.url.endswith("/api/analyze"), timeout=35000) as waiting:
            click(page.get_by_role("button", name="运行实时分析"))
        response = waiting.value
        result = response.json()
        audit = {
            "attemptedAt": attempted_at,
            "environment": args.url,
            "inputType": "虚构测试材料，" + sample,
            "input": material,
            ("result" if response.ok else "failure"): result,
        }
        if response.ok:
            expect(page.locator("#pending-count")).to_have_text(str(expected_count))
            audit["quoteChecks"] = page.evaluate(
                """() => JSON.parse(localStorage.getItem('ma-evidence-workspace-v1')).pending[0].trades"""
            )
        with (ROOT / "docs" / "ai-run-log.jsonl").open("a", encoding="utf-8") as log:
            log.write(json.dumps(audit, ensure_ascii=False) + "\n")
        assert response.ok, response.text()
        assert result["source"] == "live" and result["provider"] == "deepseek" and result["trades"]
        return result

    caption("首次访问为空白工作台，可以导入自己的材料", 5)
    click(page.get_by_role("button", name="加载演示", exact=True))
    expect(status).to_contain_text("已披露预案")
    caption("加载演示，回看海光信息与中科曙光的并购证据", 4)
    click(page.get_by_role("button", name="2025-05-25", exact=False))
    expect(status).to_contain_text("筹划中")
    expect(page.locator("#evidence")).to_contain_text("PDF 第 3 页")
    caption("点击 5 月记录，回看签署意向协议时的筹划结论", 6)

    click(page.locator('[data-import="terminate"]'))
    expect(status).to_contain_text("已终止")
    expect(page.locator(".status-change")).to_contain_text("已披露预案")
    expect(page.locator("#alert-count")).to_have_text("1")
    caption("导入终止公告｜归为同一笔换股合并，产生一条提醒", 8)
    click(status)
    expect(page.locator("#evidence blockquote")).to_contain_text("终止重大资产重组")
    expect(page.get_by_role("link", name="打开原文")).to_have_attribute(
        "href", "https://static.cninfo.com.cn/finalpage/2025-12-10/1224863798.PDF#page=3"
    )
    caption("核对依据｜董事会通过终止议案，PDF 第 3 页可回查", 7)
    click(page.get_by_role("button", name="公司判断", exact=True))
    expect(page.locator("#evidence blockquote")).to_contain_text("重大不利影响")
    caption("同一页的经营影响预计单列为公司判断", 7)

    click(page.locator('[data-import="cancel"]'))
    expect(status).to_contain_text("已取消")
    expect(page.locator("#event-count")).to_have_text("2")
    expect(page.locator("#alert-count")).to_have_text("2")
    caption("导入曙光数创公告｜标的与交易方式不同，独立建档", 7)
    click(page.get_by_role("button", name="核对依赖原句"))
    expect(page.locator("#evidence blockquote")).to_contain_text("完成为前提")
    expect(page.get_by_role("link", name="打开原文")).to_have_attribute(
        "href", "https://static.cninfo.com.cn/finalpage/2025-12-09/1224863829.PDF#page=2"
    )
    caption("打开依赖证据｜要约收购以原换股吸收合并完成为前提", 6)
    click(page.locator('[data-import="cancel"]'))
    expect(page.locator("#alert-count")).to_have_text("2")
    expect(page.get_by_role("status")).to_contain_text("提醒数量保持不变")
    click(page.locator("#alerts"))
    expect(page.locator("dialog .alert-row")).to_have_count(2)
    caption("再次导入同一份公告，站内仍只有两条提醒", 6)
    click(page.get_by_role("button", name="关闭", exact=True))

    open_material(page)
    expect(page.locator("#model-status")).to_contain_text("deepseek-flash", timeout=12000)
    if args.pdf:
        page.locator("#material-file").set_input_files(args.pdf)
        expect(page.locator("#file-status")).to_contain_text(args.pdf.name, timeout=20000)
        page.locator("#material-start").fill("2")
        click(page.get_by_role("button", name="读取片段", exact=True))
        expect(page.locator("#file-status")).to_contain_text("第 2 页，共 2 页", timeout=20000)
        expect(page.locator("#input-text")).to_have_value(re.compile(r"乙\s*川\s*软\s*件"))
    else:
        click(page.get_by_role("button", name="填入虚构测试材料"))
    caption("文件先在浏览器读取，提交正文后调用 DeepSeek", 5)
    result = analyze(1, "PDF" if args.pdf else "粘贴正文")
    expect(page.locator("dialog")).to_contain_text("虚构测试材料")
    expect(page.locator("dialog")).to_contain_text("待核验")
    expect(page.locator("dialog")).to_contain_text("披露事实")
    expect(page.locator("dialog")).to_contain_text("公司判断")
    expect(page.locator("dialog")).to_contain_text("传闻")
    if args.pdf:
        expect(page.locator("dialog")).to_contain_text(args.pdf.name)
        expect(page.locator("dialog")).to_contain_text("PDF 第 2 页")
    expect(page.locator("#pending-count")).to_have_text("1")
    expect(page.locator("#alert-count")).to_have_text("2")
    caption("实时模型逐条给出说法和引句；整份材料进入待核验", 12)
    click(page.get_by_role("button", name="关闭", exact=True))
    peer = None
    pending_count = 1
    if not args.record:
        page.reload(wait_until="networkidle")
        expect(page.locator("#event-count")).to_have_text("2")
        expect(page.locator("#pending-count")).to_have_text(str(pending_count))
        expect(page.locator("#alert-count")).to_have_text("2")
        click(page.get_by_role("button", name="退出演示", exact=True))
        expect(page.locator("#event-count")).to_have_text("0")
        expect(page.get_by_role("region", name="研究材料").locator(".material-row")).to_have_count(pending_count)
    if args.docx:
        open_material(page)
        page.locator("#material-file").set_input_files(args.docx)
        expect(page.locator("#file-status")).to_contain_text(args.docx.name)
        expect(page.locator("#input-text")).to_have_value(re.compile("改善客户覆盖率"))
        analyze(2, "DOCX")
        expect(page.locator("dialog")).to_contain_text(args.docx.name)
        expect(page.locator("dialog")).to_contain_text("丰林软件")
        click(page.get_by_role("button", name="关闭", exact=True))
        pending_count = 2

    if not args.record:
        expect(page.get_by_role("region", name="研究材料").locator(".material-row")).to_have_count(pending_count)
        if args.pdf:
            open_material(page)
            page.locator("#material-file").set_input_files({
                "name": "damaged.pdf", "mimeType": "application/pdf", "buffer": b"broken fixture",
            })
            expect(page.locator("#file-status")).to_contain_text("无法读取文件")
            click(page.get_by_role("button", name="关闭", exact=True))
        peer = context.new_page()
        peer.goto(args.url, wait_until="networkidle")
        open_material(peer)
        draft = "【虚构测试材料】东河科技拟以现金收购丰林软件，本段用于验证重置。"
        peer.locator("#input-text").fill(draft)
        click(peer.get_by_role("button", name="关闭", exact=True))
        open_material(peer)
        expect(peer.locator("#input-text")).to_have_value(draft)
        held_routes = []
        peer.route("**/api/analyze", lambda route: held_routes.append(route))
        with peer.expect_request("**/api/analyze"):
            click(peer.get_by_role("button", name="运行实时分析"))
    click(page.get_by_role("button", name="重置工作台", exact=True))
    confirm = page.get_by_role("button", name="确认重置", exact=True)
    if peer:
        with peer.expect_event("requestfailed", predicate=lambda req: req.url.endswith("/api/analyze")):
            click(confirm)
        held_routes[0].abort()
        expect(peer.locator("#event-count")).to_have_text("0")
        expect(peer.locator("#pending-count")).to_have_text("0")
        expect(peer.locator("dialog")).not_to_be_visible()
        open_material(peer)
        expect(peer.locator("#input-text")).to_have_value("")
        peer.close()
        page.reload(wait_until="networkidle")
    else:
        click(confirm)
    expect(status).to_have_count(0)
    expect(page.locator("#event-count")).to_have_text("0")
    expect(page.locator("#alert-count")).to_have_text("0")
    expect(page.locator("#pending-count")).to_have_text("0")
    caption("重置清空材料、提醒和演示，恢复空白工作台", 8)
    assert not errors, errors

    if args.record:
        video = page.video
        context.close()
        video.save_as(demo_folder / "event-evidence-tracker-workspace-demo.webm")
        video.delete()
    else:
        page.screenshot(path=ROOT / "temp" / "desktop-qa.png")
        context.close()
        mobile = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True)
        mobile.goto(args.url, wait_until="networkidle")
        expect(mobile.get_by_role("heading", name="从一份公告开始")).to_be_visible()
        assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth")
        mobile.screenshot(path=ROOT / "temp" / "mobile-qa.png", full_page=True)
        mobile.close()
    print(json.dumps({"browser": "Chromium", "anonymous": True, "live": result["model"], "recorded": args.record}))


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=args.chromium, headless=True)
    try:
        play(browser)
    finally:
        browser.close()
