// PDFs in the installed app (assets/js/pdfview.js): a PDF link opens a viewer
// over the page with Close, Save and zoom, Back closes it, and nothing
// changes in a browser tab. Needs nothing but PHP and Playwright: it serves
// its own stand-in page (tests/docs/pdfview_router.php).
//   node tests/docs/pdfview_test.js [OUTDIR]
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }

const root = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.NF_PDFVIEW_PORT || 8137);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.argv[2] || process.env.NF_UI_OUT || '';
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true };
// The installed app, as the page sees it.
const STANDALONE = () => {
  const mm = window.matchMedia.bind(window);
  window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q));
};

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS ', m); } else { fail++; console.log('  FAIL ', m); } };

async function up() {
  const srv = spawn('php', ['-S', `127.0.0.1:${PORT}`, 'tests/docs/pdfview_router.php'], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + '/page')).ok) return srv; } catch (e) {}
    await new Promise((r) => setTimeout(r, 100));
  }
  srv.kill();
  throw new Error('the stand-in server did not start');
}

(async () => {
  const srv = await up();
  const browser = await chromium.launch();
  const errors = [];
  try {
    // ---------- The installed app ----------
    console.log('Installed app');
    const ctx = await browser.newContext(PHONE);
    await ctx.addInitScript(STANDALONE);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + '/page');
    await page.waitForFunction(() => window.nfPdf);
    ok(await page.evaluate(() => window.nfPdf.inApp), 'the page knows it is in the installed app');
    ok((await page.textContent('#pdf')).trim() === 'View PDF', '"Download PDF" reads "View PDF"');

    await page.click('#pdf');
    await page.waitForSelector('dialog.nfpdf[open]');
    await page.waitForFunction(() => document.querySelectorAll('.nfpdf-pages canvas').length === 2 && document.querySelector('[data-nfpdf-msg]').hidden, null, { timeout: 15000 });
    ok(page.url() === BASE + '/page', 'the page stays: the PDF opens over it');
    ok((await page.textContent('#nfpdf-t')).trim() === 'INV-001.pdf', 'the bar names the file');
    ok(await page.isVisible('[data-nfpdf-close]'), 'Close is on screen');
    ok(await page.isEnabled('[data-nfpdf-save]'), 'Save is ready');
    // The first page is drawn: its plum band is at the top.
    const drawn = await page.evaluate(() => {
      const c = document.querySelector('.nfpdf-pages canvas');
      const d = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height * 0.12), 1, 1).data;
      return [d[0], d[1], d[2]];
    });
    ok(drawn[0] > 90 && drawn[0] < 130 && drawn[1] < 20 && drawn[2] > 40 && drawn[2] < 75, `page 1 is drawn (${drawn})`);
    const w1 = await page.evaluate(() => document.querySelector('.nfpdf-pages canvas').getBoundingClientRect().width);
    ok(w1 > 340 && w1 <= 390, `a page fits the screen (${Math.round(w1)}px)`);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, 'pdfview-open.png') }); }

    await page.click('[data-nfpdf-zoom-by="1"]');
    await page.waitForFunction((w) => document.querySelector('.nfpdf-pages canvas').getBoundingClientRect().width > w * 1.4, w1);
    ok((await page.textContent('[data-nfpdf-zoom-at]')).trim() === '150%', 'zoom in: 150%');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(overflow <= 0, 'zoomed, the page under it does not scroll sideways');

    const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-nfpdf-save]')]);
    ok(download.suggestedFilename() === 'INV-001.pdf', `Save downloads the file (${download.suggestedFilename()})`);

    await page.click('[data-nfpdf-close]');
    await page.waitForSelector('dialog.nfpdf:not([open])', { state: 'attached' });
    ok(page.url() === BASE + '/page', 'Close: back on the page');
    ok(!(await page.evaluate(() => document.documentElement.classList.contains('nfpdf-on'))), 'Close: the page scrolls again');
    await page.waitForTimeout(200);
    ok(await page.evaluate(() => !(history.state && history.state.nfPdf)), 'Close leaves no extra step in Back');

    // Back (Android's button, a swipe) closes the viewer and stays on the page.
    await page.click('#pdf');
    await page.waitForSelector('dialog.nfpdf[open]');
    await page.goBack();
    await page.waitForSelector('dialog.nfpdf:not([open])', { state: 'attached' });
    ok(page.url() === BASE + '/page', 'Back closes the viewer, not the page');

    // A payment screenshot opens in the same viewer.
    await page.click('#proof');
    await page.waitForSelector('dialog.nfpdf[open] .nfpdf-pages img');
    ok((await page.textContent('#nfpdf-t')).trim() === 'Payment screenshot', 'a picture opens in the viewer, titled');
    ok(await page.isHidden('[data-nfpdf-zoom]'), 'no zoom buttons for a picture');
    ok(ctx.pages().length === 1, 'no new window');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog.nfpdf:not([open])', { state: 'attached' });
    ok(true, 'Escape closes it');

    // A file that is gone: said so, with a way to try again and a way out.
    await page.click('#gone');
    await page.waitForSelector('[data-nfpdf-retry]');
    ok(/could not be opened/.test(await page.textContent('[data-nfpdf-msg]')), 'a missing file: said so');
    ok(await page.isVisible('[data-nfpdf-close]'), 'a missing file: Close still there');
    await page.click('[data-nfpdf-close]');

    // A PDF made in the page (the profit and loss report) opens the same way.
    await page.evaluate(async () => {
      const r = await fetch('/doc/tok1?format=pdf');
      window.nfPdf.open(new Blob([await r.arrayBuffer()], { type: 'application/pdf' }), { name: 'PnL.pdf', title: 'Profit and loss' });
    });
    await page.waitForFunction(() => document.querySelectorAll('.nfpdf-pages canvas').length === 2);
    ok((await page.textContent('#nfpdf-t')).trim() === 'Profit and loss', 'a PDF made in the page opens in the viewer');
    await page.click('[data-nfpdf-close]');

    // Other links still go where they go.
    await Promise.all([page.waitForURL(BASE + '/page?x=1'), page.click('#other')]);
    ok(true, 'an ordinary link still navigates');
    await ctx.close();

    // ---------- A browser tab: unchanged ----------
    console.log('Browser tab');
    const tab = await browser.newContext(PHONE);
    const tp = await tab.newPage();
    tp.on('pageerror', (e) => errors.push(e.message));
    await tp.goto(BASE + '/page');
    await tp.waitForFunction(() => window.nfPdf);
    ok(!(await tp.evaluate(() => window.nfPdf.inApp)), 'a tab is not the installed app');
    ok((await tp.textContent('#pdf')).trim() === 'Download PDF', '"Download PDF" stays');
    const [dl] = await Promise.all([tp.waitForEvent('download'), tp.click('#pdf')]);
    ok(/INV-001\.pdf$/.test(dl.suggestedFilename()), `Download PDF downloads, as before (${dl.suggestedFilename()})`);
    ok(await tp.locator('dialog.nfpdf').count() === 0, 'no viewer in a tab');
    await tab.close();

    ok(errors.length === 0, 'no script errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } finally {
    await browser.close();
    srv.kill();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
