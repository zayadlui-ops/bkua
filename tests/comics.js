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
  console.log(`\nПідсумок: ${pass} успішно, ${fail} помилок`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ПОМИЛКА ТЕСТУ', e); process.exit(1) });
