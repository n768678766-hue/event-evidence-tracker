"""Generate fictional Chinese announcements for the browser import checks."""
from pathlib import Path

from docx import Document
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfgen import canvas


folder = Path(__file__).resolve().parents[1] / "temp" / "import-fixtures"
folder.mkdir(parents=True, exist_ok=True)
pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
pdf = canvas.Canvas(str(folder / "fictional-acquisition.pdf"))
pdf.setFont("STSong-Light", 13)
pdf.drawString(72, 740, "材料索引（第 1 页）")
pdf.showPage()
pdf.setFont("STSong-Light", 13)
for line, text in enumerate((
    "【虚构测试材料】甲辰科技称，正在筹划以发行股份方式收购乙川软件。",
    "双方于 2025 年 12 月 11 日签署意向书。",
    "公司预计交易将提高经营效率。",
    "另有市场传言称该交易已获得批准，材料未给出公告出处。",
)):
    pdf.drawString(72, 740 - 26 * line, text)
pdf.save()

word = Document()
word.add_paragraph("【虚构测试材料】东河科技拟以现金收购丰林软件。")
word.add_paragraph("2025 年 12 月 15 日，两家公司签署了股权收购意向书。")
word.add_table(rows=1, cols=1).cell(0, 0).text = "公司预计交易将改善客户覆盖率。"
word.save(folder / "fictional-acquisition.docx")
