"""Генерує синтетичні тестові файли (потрібні Pillow і reportlab). Запуск: python make_fixtures.py"""
import base64, io, random, zipfile
from PIL import Image, ImageDraw

def picture(w=260, h=180, seed=1):
    random.seed(seed)
    im = Image.new('RGB', (w, h), (30, 70, 150)); d = ImageDraw.Draw(im)
    for _ in range(400):
        x, y = random.randrange(w), random.randrange(h)
        d.ellipse((x, y, x + 6, y + 6), fill=tuple(random.randrange(256) for _ in range(3)))
    b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()

PNG = picture()
open('picture.png', 'wb').write(PNG)

TXT = """Chapter 1

It was a bright cold day in April, and the clocks were striking thirteen. Winston Smith slipped quickly through the glass doors.

The hallway smelt of boiled cabbage and old rag mats. At one end of it a coloured poster had been tacked to the wall.

Chapter 2

The telescreen received and transmitted simultaneously. Any sound that Winston made was picked up by it.

Behind him the voice from the telescreen was still babbling away about pig-iron.
"""
open('sample.txt', 'w', encoding='utf-8').write(TXT)

b64 = base64.b64encode(PNG).decode()
open('sample.fb2', 'w', encoding='utf-8').write(f'''<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><book-title>Тестова книга</book-title></title-info></description>
<body><section><title><p>Розділ 1</p></title><p>Перший абзац першого розділу.</p><image l:href="#pic.png"/><p>Другий абзац після ілюстрації.</p></section>
<section><title><p>Розділ 2</p></title><p>Текст другого розділу.</p></section></body>
<binary id="pic.png" content-type="image/png">{b64}</binary></FictionBook>''')

open('sample.html', 'w', encoding='utf-8').write(f'''<html><body><h1>Глава перша</h1><p>Текст першої глави.</p><img src="data:image/png;base64,{b64}"><p>Текст після картинки.</p><h1>Глава друга</h1><p>Друга глава.</p></body></html>''')

# EPUB 2 зі стисненням deflate, NCX, обкладинкою-картинкою та двома розділами
def epub2(path):
    z = zipfile.ZipFile(path, 'w')
    z.writestr('mimetype', 'application/epub+zip', zipfile.ZIP_STORED)
    z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/content.opf', '''<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Test EPUB Book</dc:title><dc:language>en</dc:language><dc:identifier id="id">x</dc:identifier></metadata>
<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="cov" href="cover.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/><item id="img" href="images/pic.png" media-type="image/png"/></manifest>
<spine toc="ncx"><itemref idref="cov"/><itemref idref="c1"/><itemref idref="c2"/></spine></package>''', zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/toc.ncx', '''<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap><navPoint id="n1"><navLabel><text>First chapter</text></navLabel><content src="text/ch1.xhtml"/></navPoint><navPoint id="n2"><navLabel><text>Second chapter</text></navLabel><content src="text/ch2.xhtml"/></navPoint></navMap></ncx>''', zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/cover.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><div><img src="images/pic.png" alt=""/></div></body></html>', zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/text/ch1.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>The first paragraph of the first chapter, without any heading inside the file.</p><p>Second paragraph.</p><div><img src="../images/pic.png" alt=""/></div><p>After the picture.</p></body></html>', zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/text/ch2.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Chapter Two</h1><p>Text of chapter two.</p></body></html>', zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/images/pic.png', PNG, zipfile.ZIP_DEFLATED)
    z.close()
epub2('sample2.epub')

# PDF: розділи із закладками, колонтитули, номери сторінок, картинка
try:
    from reportlab.lib.pagesizes import A5
    from reportlab.platypus import BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer, Image as RI, PageBreak
    from reportlab.platypus.flowables import Flowable
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    import glob
    fs = glob.glob('/usr/share/fonts/**/DejaVuSerif.ttf', recursive=True)
    font = 'Times-Roman'
    if fs: pdfmetrics.registerFont(TTFont('DV', fs[0])); font = 'DV'
    body = ParagraphStyle('b', fontName=font, fontSize=10, leading=13, firstLineIndent=14, alignment=4)
    h = ParagraphStyle('h', fontName=font, fontSize=20, leading=26, spaceAfter=14)
    def hf(c, doc):
        c.setFont(font, 8); c.drawString(40, A5[1] - 25, 'The Test Book - header'); c.drawCentredString(A5[0] / 2, 20, str(doc.page))
    class BM(Flowable):
        def __init__(s, n, t): super().__init__(); s.n, s.t = n, t
        def wrap(s, a, b): return 0, 0
        def draw(s): s.canv.bookmarkPage(s.n); s.canv.addOutlineEntry(s.t, s.n, 0, 0)
    uk = 'Це перший абзац розділу, який містить достатньо довгий текст, щоб перенестися на кілька рядків і перевірити склеювання речень у один абзац.'
    en = 'The quick brown fox jumps over the lazy dog repeatedly until the sentence wraps across several lines of the page nicely. Another sentence follows.'
    S = [BM('c1', 'Розділ 1. Початок'), Paragraph('Розділ 1', h)] + [Paragraph(uk, body) for _ in range(3)]
    S += [Spacer(1, 8), RI('picture.png', width=200, height=140), Spacer(1, 8)] + [Paragraph(en, body) for _ in range(2)] + [PageBreak()]
    S += [Paragraph(en + ' ' + uk, body) for _ in range(4)] + [PageBreak()]
    S += [BM('c2', 'Розділ 2. Продовження'), Paragraph('Розділ 2', h)] + [Paragraph(uk, body) for _ in range(5)] + [PageBreak()]
    S += [Paragraph(en, body) for _ in range(5)] + [PageBreak()] + [Paragraph(uk, body) for _ in range(5)]
    d = BaseDocTemplate('sample.pdf', pagesize=A5); d.addPageTemplates([PageTemplate(frames=[Frame(40, 40, A5[0] - 80, A5[1] - 90)], onPage=hf)]); d.build(S)
    from reportlab.pdfgen import canvas
    c = canvas.Canvas('scan.pdf', pagesize=A5); c.drawImage('picture.png', 40, 100, width=300, height=200); c.showPage(); c.save()
except ImportError:
    print('reportlab не встановлено: PDF-файли не створено')

# ---- комікс: сторінка з бульбашками, мок-відповідь Gemini, CBZ ----
import json, zipfile
from PIL import ImageFont
def comic_page():
    W, H = 700, 1000
    im = Image.new('RGB', (W, H), (250, 250, 245)); d = ImageDraw.Draw(im)
    d.rectangle((20, 20, 680, 480), outline=(0, 0, 0), width=4, fill=(150, 190, 235))
    d.rectangle((20, 500, 680, 980), outline=(0, 0, 0), width=4, fill=(235, 200, 150))
    d.ellipse((60, 60, 360, 230), fill='white', outline='black', width=3)
    d.ellipse((380, 300, 660, 450), fill='white', outline='black', width=3)
    d.rectangle((40, 520, 400, 600), fill=(255, 245, 190), outline='black', width=3)
    try:
        f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 26)
    except OSError:
        f = ImageFont.load_default()
    boxes = []
    for (cx, cy), txt, kind in [((210, 145), "I told you\nnot to open\nthat door!", 'bubble'), ((520, 375), "Too late.\nIt's already\nopen...", 'bubble'), ((220, 560), "Meanwhile, in the castle", 'caption')]:
        bb = d.multiline_textbbox((cx, cy), txt, font=f, anchor='mm', align='center')
        d.multiline_text((cx, cy), txt, font=f, fill='black', anchor='mm', align='center')
        boxes.append((bb, txt, kind))
    d.text((480, 800), "BOOM", font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 90) if f else None, fill=(200, 30, 30))
    uk = ["Я ж казав тобі не відчиняти ті двері, невже було так важко послухатися!", "Запізно. Вони вже відчинені…", "Тим часом у замку"]
    blocks = []
    for (bb, txt, kind), u in zip(boxes, uk):
        blocks.append({"box_2d": [round(bb[1] / H * 1000), round(bb[0] / W * 1000), round(bb[3] / H * 1000), round(bb[2] / W * 1000)], "text": txt.replace('\n', ' '), "uk": u, "kind": kind})
    blocks.append({"box_2d": [790, 680, 900, 960], "text": "BOOM", "uk": "БУМ", "kind": "sfx"})
    im.save('comic_page.png')
    json.dump(blocks, open('comic_blocks.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return im
comic_page()
png = open('comic_page.png', 'rb').read()
z = zipfile.ZipFile('sample.cbz', 'w')
for n in ['page10.png', 'page2.png', 'page1.png']:
    z.writestr('pages/' + n, png, zipfile.ZIP_STORED)
z.writestr('__MACOSX/pages/._page1.png', b'junk', zipfile.ZIP_STORED)
z.writestr('notes.txt', 'не зображення', zipfile.ZIP_DEFLATED)
z.close()

# ---- кодування, DOCX, FB2.ZIP, PDF-комікс ----
UK = """Розділ 1

Їжак і єнот зустрілися біля ґанку. Це була звичайна розмова про життя, про дітей та про те, як швидко минає час.

Розділ 2

Інший ранок почався з дощу. Вони сиділи в кімнаті й мовчали, поки не прийшла мама.
"""
open('sample_cp1251.txt', 'wb').write(UK.encode('cp1251'))
open('sample_koi8u.txt', 'wb').write(UK.encode('koi8-u'))
fb2_uk = '''<?xml version="1.0" encoding="windows-1251"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>Їжак та єнот</book-title></title-info></description>
<body><section><title><p>Розділ 1</p></title><p>Їжак і єнот зустрілися біля ґанку.</p></section><section><title><p>Розділ 2</p></title><p>Інший ранок почався з дощу.</p></section></body></FictionBook>'''
open('sample_cp1251.fb2', 'wb').write(fb2_uk.encode('cp1251'))
z = zipfile.ZipFile('sample.fb2.zip', 'w')
z.writestr('книга/book.fb2', open('sample.fb2', 'rb').read(), zipfile.ZIP_DEFLATED)
z.close()
try:
    import docx
    from docx.shared import Inches
    d = docx.Document()
    d.core_properties.title = 'Тестовий документ'
    d.add_heading('Розділ перший', level=1)
    d.add_paragraph('Перший абзац першого розділу.')
    d.add_picture('picture.png', width=Inches(2))
    d.add_paragraph('Абзац після ілюстрації.')
    t = d.add_table(rows=1, cols=2); t.rows[0].cells[0].text = 'Клітинка А'; t.rows[0].cells[1].text = 'Клітинка Б'
    d.add_heading('Розділ другий', level=1)
    d.add_paragraph('Текст другого розділу.')
    d.add_heading('Підрозділ', level=3)
    d.save('sample.docx')
except ImportError:
    print('python-docx не встановлено: sample.docx не створено')
try:
    from reportlab.pdfgen import canvas as rc
    from reportlab.lib.pagesizes import A5 as _A5
    c = rc.Canvas('comic.pdf', pagesize=(_A5[0], _A5[0] * 1000 / 700))
    for _ in range(2):
        c.drawImage('comic_page.png', 0, 0, width=_A5[0], height=_A5[0] * 1000 / 700); c.showPage()
    c.save()
except ImportError:
    print('reportlab не встановлено')
