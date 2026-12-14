// Перевірки на синтетичних файлах: jsdom (імітація браузера) + PDF.js для Node.
// Це не заміна тесту в справжньому браузері, але ловить поломки логіки.
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = path.join(__dirname, '..'), fx = n => path.join(__dirname, 'fixtures', n);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok    ' + m) } else { fail++; console.log('  FAIL  ' + m) } };
const group = t => console.log('\n' + t);

(async () => {
  const dom = await JSDOM.fromFile(path.join(root, 'index.html'), { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const w = dom.window; await new Promise(r => setTimeout(r, 800));
  Object.assign(w, { TextEncoder, TextDecoder, ReadableStream, DecompressionStream, Response });
  w.Blob.prototype.arrayBuffer = function () { return new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsArrayBuffer(this) }) };
  const E = c => w.eval(c);
  const file = (n, name) => new w.File([fs.readFileSync(fx(n))], name || n);
  const readBlob = (b, asText) => new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(asText ? fr.result : Buffer.from(fr.result)); asText ? fr.readAsText(b) : fr.readAsArrayBuffer(b) });
  const fresh = () => { E("resetImgs();chapters=[];parts=[];book.text=''") };

  group('TXT');
  fresh();
  let t = await w.loadBook(file('sample.txt'));
  E(`book.text=${JSON.stringify(t)};split()`);
  ok(E('chapters.length') === 2, 'знайдено 2 розділи за заголовками «Chapter N»');
  ok(E('chapters[0].title') === 'Chapter 1', 'назва першого розділу збережена');

  group('FB2 з ілюстрацією');
  fresh();
  t = await w.loadBook(file('sample.fb2'));
  ok(/\[\[IMG:1\]\]/.test(t) && E('Object.keys(IMGS).length') === 1, 'картинка стала міткою [[IMG:1]]');
  ok(t.indexOf('[[IMG:1]]') > t.indexOf('Перший абзац') && t.indexOf('[[IMG:1]]') < t.indexOf('Другий абзац'), 'мітка стоїть між абзацами, як в оригіналі');
  ok(E('book.name') === 'Тестова книга', 'назва книги з FB2');

  group('HTML з вбудованою картинкою');
  fresh();
  t = await w.loadBook(file('sample.html'));
  ok(/\[\[IMG:1\]\]/.test(t) && t.startsWith('# Глава перша'), 'заголовок і картинка розпізнані');

  group('EPUB 2 (deflate, NCX, обкладинка)');
  fresh();
  t = await w.loadBook(file('sample2.epub'));
  ok(E('book.name') === 'Test EPUB Book', 'назва з OPF');
  ok(t.includes('# First chapter'), 'назву розділу без заголовка взято зі змісту (NCX)');
  ok(t.includes('# Chapter Two'), 'заголовок із тексту розділу збережено');
  ok(E('Object.keys(IMGS).length') === 1 && !t.startsWith('[[IMG'), 'сторінку-обкладинку пропущено, ілюстрація з розділу є');
  ok(t.indexOf('[[IMG:1]]') > t.indexOf('Second paragraph') && t.indexOf('[[IMG:1]]') < t.indexOf('After the picture'), 'ілюстрація на своєму місці');

  group('Збирання форматів та повернення в EPUB');
  E(`parts=${JSON.stringify(t.split(/\n\n(?=# )/).map((x, i) => ({ name: `00${i + 1}_x.txt`, text: x.replace(/^# /, '') })))}`);
  E("document.getElementById('bt').value='Книга <b>&</b> тест';document.getElementById('au').value='Автор Тестовий'");
  const epub = await readBlob(E('buildEpub()'), false);
  const entries = await w.zipEntries(new Uint8Array(epub));
  ok(entries['mimetype'] && entries['OEBPS/content.opf'] && Object.keys(entries).some(n => n.startsWith('OEBPS/img/')), 'EPUB містить mimetype, OPF і картинки');
  const opf = Buffer.from(await w.zipRead(new Uint8Array(epub), entries['OEBPS/content.opf'])).toString('utf8');
  ok(opf.includes('Книга &lt;b&gt;&amp;&lt;/b&gt; тест'), 'назва в EPUB екранована (немає розмітки з поля)');
  const back = await w.loadBook(new w.File([epub], 'back.epub'));
  ok(E('Object.keys(IMGS).length') === 1 && back.includes('Chapter Two'), 'EPUB, зібраний сайтом, сайт же і читає');
  const fb2 = await readBlob(E('buildFb2()'), true);
  ok(!new w.DOMParser().parseFromString(fb2, 'text/xml').querySelector('parsererror') && /<binary id="img1\.png"/.test(fb2), 'FB2 коректний XML із картинкою');
  const html = E('htmlDoc()');
  ok(/<figure><img src="data:image\/png;base64,/.test(html) && !html.includes('<b>&</b>'), 'HTML містить картинку, назва екранована');
  const txt = await readBlob(E('buildTxt()'), true);
  ok(!/\[\[IMG/.test(txt), 'у TXT немає службових міток');

  group('Фрагменти для перекладу');
  E("book.name='t';book.text='x';chapters=[{title:'Розділ 1',text:'Абзац один.\\n\\n[[IMG:1]]\\n\\nАбзац два.'}]");
  for (const eng of ['local', 'gemini']) {
    E(`document.getElementById('eng').value='${eng}'`); E('mkPieces()');
    const ps = E('T.pieces.map(p=>({s:p.src,d:p.out!=null}))');
    ok(ps.some(p => p.s === '[[IMG:1]]' && p.d) && ps.filter(p => p.d).length === 1, `${eng}: мітка ілюстрації проходить без перекладу`);
  }
  E("chapters=[{title:'Титул',text:'Коротко'},{title:'Розділ',text:'слово '.repeat(200)}]");
  ok(E('trialCh()') === 1, 'для пробного перекладу береться перший змістовний розділ');
  E('setStep(2)');
  ok(w.document.querySelector('.steps li[data-s="1"]').className === 'done' && w.document.querySelector('.steps li[data-s="2"]').className === 'cur', 'кроки: 1 завершено, 2 поточний');

  group('PDF (PDF.js для Node)');
  const lib = require('pdfjs-dist/legacy/build/pdf.js');
  const open = n => lib.getDocument({ data: new Uint8Array(fs.readFileSync(fx(n))), verbosity: 0 }).promise;
  const pdf = await open('sample.pdf');
  const ol = await w.pdfOutline(pdf);
  ok(ol && Object.keys(ol).length === 2, 'закладки PDF дали 2 розділи');
  let k = 0; const mk = async () => ++k;
  const pt = await w.pdfToText(pdf, lib.OPS, mk, null, true, ol);
  ok(pt.startsWith('# Розділ 1. Початок') && pt.includes('# Розділ 2. Продовження'), 'розділи з закладок');
  ok(!pt.includes('header') && !/\n\n\d\n\n/.test(pt), 'колонтитули й номери сторінок прибрано');
  ok(pt.includes('[[IMG:1]]') && pt.indexOf('[[IMG:1]]') > pt.indexOf('перенестися') && pt.indexOf('[[IMG:1]]') < pt.indexOf('The quick brown fox'), 'картинка PDF на своєму місці між абзацами');
  const pt2 = await w.pdfToText(pdf, lib.OPS, mk, null, false, null);
  ok(/^# Розділ 1/.test(pt2), 'без закладок розділи знаходяться за розміром шрифту');
  let err = ''; try { await w.pdfToText(await open('scan.pdf'), lib.OPS, mk, null, false, null) } catch (e) { err = e.message }
  ok(/OCR/.test(err), 'скан без тексту дає зрозуміле повідомлення про OCR');

  console.log(`\nПідсумок: ${pass} успішно, ${fail} помилок`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ПОМИЛКА ТЕСТУ', e); process.exit(1) });
