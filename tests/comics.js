// Перевірки сторінки коміксів: чисті функції, читання CBZ і (якщо встановлено пакет canvas) справжня відмальовка.
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
let canvasLib = null; try { canvasLib = require('canvas') } catch (e) {}
const root = path.join(__dirname, '..'), fx = n => path.join(__dirname, 'fixtures', n);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok    ' + m) } else { fail++; console.log('  FAIL  ' + m) } };
const group = t => console.log('\n' + t);

(async () => {
  const dom = await JSDOM.fromFile(path.join(root, 'comics.html'), { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const w = dom.window; await new Promise(r => setTimeout(r, 500));
  Object.assign(w, { TextEncoder, TextDecoder, ReadableStream, DecompressionStream, Response });
  w.Blob.prototype.arrayBuffer = function () { return new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsArrayBuffer(this) }) };
  if (canvasLib) w.createImageBitmap = async blob => canvasLib.loadImage(Buffer.from(await blob.arrayBuffer()));
  const E = c => w.eval(c), $ = id => w.document.getElementById(id);
  const pdfLib = require('pdfjs-dist/legacy/build/pdf.js'); w.pdfjsLib = { GlobalWorkerOptions: {}, getDocument: (...a) => pdfLib.getDocument(...a) };  // воркер у Node не потрібен
  const file = (n, name) => new w.File([fs.readFileSync(fx(n))], name || n);

  group('Розбір відповіді Gemini');
  const good = '```json\n[{"box_2d":[100,200,180,420],"text":"Hi","uk":"Привіт","kind":"bubble"},{"box_2d":[10,10,12,12],"uk":"замалий"},{"box_2d":[900,900,100,100],"uk":"перевернутий","kind":"sfx"}]\n```';
  let bl = w.parseBlocks(good);
  ok(bl.length === 2, 'JSON у ```-блоці розібрано, зламані рамки відкинуто');
  ok(JSON.stringify(bl[1].box) === '[100,100,900,900]' && bl[1].on === false, 'перевернуту рамку виправлено, SFX за замовчуванням не стирається');
  ok(w.parseBlocks('{"blocks":[{"box_2d":[0,0,500,500],"uk":"так"}]}').length === 1, 'обгортка {"blocks":[…]} теж підтримується');
  let err = ''; try { w.parseBlocks('вибачте, не можу') } catch (e) { err = e.message }
  ok(/незрозумілому/.test(err), 'сміття замість JSON дає зрозумілу помилку');
  ok(w.normBlock({ box_2d: [-50, 0, 2000, 500], uk: 'x' }).box.join() === '0,0,1000,500', 'координати обрізаються до 0–1000');

  group('Підбір розміру тексту');
  const meas = (t, s) => t.length * s * .5;
  const a = w.layoutText('Я ж казав тобі не відчиняти ті двері', 200, 120, meas, 8, 100);
  ok(a.fit && a.lines.length >= 2 && a.lines.length * a.size * 1.18 <= 120 && Math.max(...a.lines.map(l => meas(l, a.size))) <= 200, 'текст переноситься й вміщується в рамку');
  const small = w.layoutText('Дуже довге повідомлення для крихітної рамки', 60, 30, meas, 8, 100);
  ok(small.size <= 14, 'у крихітній рамці шрифт зменшується');
  const rw = w.rectOf([100, 200, 200, 400], 1000, 1000, .1);
  ok(Math.round(rw.x) === 180 && Math.round(rw.w) === 240, 'запас навколо тексту розширює рамку симетрично');

  group('Текст у формі бульбашки');
  const ell = (cx, cy, a, b) => (y0, y1) => { let v = 1e9; for (const y of [y0, (y0 + y1) / 2, y1]) { const t = 1 - ((y - cy) / b) ** 2; v = Math.min(v, t > 0 ? a * Math.sqrt(t) : 0) } return v };
  const half = ell(210, 145, 150, 85), meas2 = (t, s) => t.length * s * .5;
  const sh = w.layoutShaped('Я ж казав тобі не відчиняти ті двері, невже було так важко послухатися!', half, 145, meas2, 8, 80, .92);
  ok(sh && sh.lines.length >= 3, 'довгий текст у еліпсі розбито на кілька рядків');
  let inside = true; sh.lines.forEach((l, i) => { const top = 145 - sh.lines.length * sh.lh / 2, y0 = top + i * sh.lh; if (meas2(l, sh.size) > 2 * half(y0, y0 + sh.lh) + 1e-6) inside = false });
  ok(inside, 'кожен рядок вужчий за бульбашку на своїй висоті (верхні й нижні рядки коротші)');
  ok(w.layoutShaped('слово', () => 0, 145, meas2, 8, 80, .92) === null, 'якщо форми немає, повертається null і діє запасний прямокутник');

  group('CBZ');
  await w.addFiles([file('sample.cbz')]);
  const names = E('pages.map(p=>p.name)');
  ok(JSON.stringify(names) === '["pages/page1.png","pages/page2.png","pages/page10.png"]', 'сторінки відсортовано «по-людськи», сміття й не-картинки пропущено');
  await w.addFiles([new w.File([new Uint8Array(4)], 'x.cbr')]);
  ok($('st').className.includes('err') && /RAR/.test($('st').textContent), 'CBR відхилено з порадою перепакувати');
  await w.addFiles([file('sample.cbz')]);

  if (!canvasLib) { console.log('\n(пакет canvas не встановлено — перевірки відмальовки пропущено)') } else {
    group('Відмальовка сторінки');
    $('font').value = 'sys';
    const blocks = w.parseBlocks(fs.readFileSync(fx('comic_blocks.json'), 'utf8'));
    E('pages[0]').blocks = blocks;
    await w.selectPage(0); await w.render();
    const cv = $('cv'), ctx = cv.getContext('2d');
    const orig = await canvasLib.loadImage(fx('comic_page.png'));
    const oc = canvasLib.createCanvas(orig.width, orig.height), octx = oc.getContext('2d'); octx.drawImage(orig, 0, 0);
    const region = (c, bx) => { const r = w.rectOf(bx, cv.width, cv.height, .12); return c.getImageData(Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w), Math.ceil(r.h)).data };
    const differ = (A, B) => { let n = 0; for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) > 30) n++; return n };
    const dark = A => { let n = 0; for (let i = 0; i < A.length; i += 4) if (A[i] < 90 && A[i + 1] < 90) n++; return n };
    ok(cv.width === orig.width && cv.height === orig.height, 'полотно має розмір оригінальної сторінки');
    ok(differ(region(ctx, blocks[0].box), region(octx, blocks[0].box)) > 500, 'у першій бульбашці оригінал замінено');
    ok(dark(region(ctx, blocks[0].box)) > 150, 'український текст намальовано темним кольором');
    ok(JSON.stringify(Array.from(ctx.getImageData(5, 5, 1, 1).data)) === JSON.stringify(Array.from(octx.getImageData(5, 5, 1, 1).data)), 'пікселі поза блоками не змінилися');
    ok(differ(region(ctx, blocks[3].box), region(octx, blocks[3].box)) === 0, 'SFX без позначки «стерти» залишається оригінальним');
    const r0 = w.rectOf(blocks[0].box, cv.width, cv.height, .12), c0 = w.ringColor(octx, r0);
    const bb = w.bubbleRect(octx, r0, c0.c);
    ok(c0.solid && bb && Math.abs(bb.w - 300) < 20 && Math.abs(bb.h - 170) < 20, 'внутрішню область бульбашки знайдено (≈300×170 px)');
    const m0 = w.bubbleMask(octx, r0, c0.c);
    const hwAt = y => { const k = Math.round(y - m0.oy); return Math.min(r0.x + r0.w / 2 - (m0.ox + m0.rowL[k]), (m0.ox + m0.rowR[k] + 1) - (r0.x + r0.w / 2)) };
    ok(m0 && hwAt(145) > 130 && hwAt(145) < 160 && hwAt(75) < 85, 'маска бульбашки: на екваторі ширина ≈300, біля верху значно вужча');
    // усі змінені пікселі першої бульбашки лежать усередині еліпса (текст не вилазить за контур)
    let outside = 0, changed = 0; const A = ctx.getImageData(60, 60, 301, 171).data, B = octx.getImageData(60, 60, 301, 171).data;
    for (let y = 0; y < 171; y++) for (let x = 0; x < 301; x++) { const i = (y * 301 + x) * 4; if (Math.abs(A[i] - B[i]) > 30) { changed++; const ex = (x + 60 - 210) / 148, ey = (y + 60 - 145) / 83; if (ex * ex + ey * ey > 1) outside++ } }
    ok(changed > 800 && outside === 0, `текст вписано в контур еліпса (змінено ${changed} пікселів, поза контуром — ${outside})`);
    ok(E('pages[0].shapes').length >= 2 && E('pages[0].shapes')[0].round === true, 'знайдену форму збережено для показу на екрані (еліпс)');
    E('showOrig=true'); await w.render();
    ok(differ(ctx.getImageData(0, 0, cv.width, cv.height).data, octx.getImageData(0, 0, cv.width, cv.height).data) === 0, '«Показати оригінал» повертає чисту сторінку');
    E('showOrig=false'); await w.render();
    fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, 'out', 'rendered.png'), Buffer.from(cv.toDataURL('image/png').split(',')[1], 'base64'));

    group('Експорт CBZ');
    let got = null; w.save = (b, n) => { got = { b, n } };
    $('cbz').click();
    for (let i = 0; i < 100 && !got; i++) await new Promise(r => setTimeout(r, 100));
    ok(got && /\.cbz$/.test(got.n), 'CBZ сформовано');
    if (got) {
      const buf = await new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(new Uint8Array(fr.result)); fr.readAsArrayBuffer(got.b) });
      const Z = await w.zipEntries(buf);
      ok(Object.keys(Z).length === 3 && Object.keys(Z)[0] === 'ukr_0001.jpg', 'у CBZ 3 сторінки з правильними назвами');
      const first = await w.zipRead(buf, Z['ukr_0001.jpg']);
      ok(first[0] === 0xFF && first[1] === 0xD8 && first.length > 5000, 'сторінка — справжній JPEG');
    }
  }
  group('PDF-комікс: вхід і вихід');
  await w.addFiles([file('comic.pdf')]);
  ok(E('pages.length') === 2 && /comic\.pdf#0001/.test(E('pages[0].name')), 'PDF розібрано на сторінки-зображення');
  const pimg = await w.getImg(E('pages[0]'));
  const pctx = pimg.getContext('2d'), pd = pctx.getImageData(0, 0, pimg.width, pimg.height).data;
  let colored = 0; for (let i = 0; i < pd.length; i += 40) if (pd[i] < 200 || pd[i + 2] < 200) colored++;
  ok(pimg.width > 1000 && colored > (pd.length / 40) * .3, 'сторінка PDF відмальована (є кольоровий вміст)');
  const jp = canvasLib ? await new Promise(r => { const c = canvasLib.createCanvas(40, 60); const x = c.getContext('2d'); x.fillStyle = '#c33'; x.fillRect(0, 0, 40, 60); r(c.toBuffer('image/jpeg')) }) : null;
  if (jp) {
    const pdfBlob = E('buildPdf')([{ jpg: new Uint8Array(jp), w: 40, h: 60 }, { jpg: new Uint8Array(jp), w: 40, h: 60 }]);
    const pb = await new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(new Uint8Array(fr.result)); fr.readAsArrayBuffer(pdfBlob) });
    const outDoc = await pdfLib.getDocument({ data: pb, verbosity: 0 }).promise;
    const pg1 = await outDoc.getPage(1), vv = pg1.getViewport({ scale: 1 });
    ok(outDoc.numPages === 2 && Math.abs(vv.width - 595.28) < .1 && Math.abs(vv.height - 595.28 * 1.5) < .5, 'PDF зі сторінок: 2 сторінки правильного розміру, відкривається PDF.js');
    fs.writeFileSync(path.join(__dirname, 'out', 'built_comic.pdf'), pb);
  }

  console.log(`\nПідсумок: ${pass} успішно, ${fail} помилок`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ПОМИЛКА ТЕСТУ', e); process.exit(1) });
