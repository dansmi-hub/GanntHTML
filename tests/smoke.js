/*
 * Headless smoke test (optional, for development).
 *   node tests/smoke.js [outDir]
 * Requires Playwright (preinstalled in many CI images, or `npm i -g playwright`).
 * Opens index.html from disk, loads each sample, renders every preset,
 * exports PNG + SVG, and fails if the page attempts any network request.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

(async () => {
  const root = path.resolve(__dirname, '..');
  const out = path.resolve(process.argv[2] || path.join(root, 'tests', 'output'));
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  const errors = [];
  const network = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) network.push(r.url()); });

  await page.goto('file://' + path.join(root, 'index.html'));
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  // Show every settings section at once so controls in both sidebar tabs can be driven
  await page.evaluate(() => { document.querySelectorAll('details').forEach((d) => (d.open = true)); document.querySelectorAll('.sidePane').forEach((p) => (p.hidden = false)); });

  const shot = async (name) => {
    await page.waitForTimeout(150);
    await page.locator('#preview svg').screenshot({ path: path.join(out, name + '.png') });
  };
  const preset = async (label) => { await page.click(`#presetBar button:has-text("${label}")`); };

  // 1. Built-in sample
  await page.click('#btnSample2');
  await preset('PowerPoint'); await shot('sample-powerpoint');
  await preset('Detailed'); await shot('sample-detailed');

  // 2. monday.com xlsx export
  await page.setInputFiles('#fileInput', path.join(root, 'samples', 'monday-board-export-sample.xlsx'));
  await page.waitForFunction(() => window.RM.app.state.model && window.RM.app.state.fileName.endsWith('.xlsx'));
  await preset('PowerPoint'); await shot('xlsx-powerpoint');
  const info1 = await page.textContent('#fileInfo');

  // Header-style workstreams, key milestones row, status colours
  await page.selectOption('[data-bind="workstream.style"]', 'header');
  await page.selectOption('[data-bind="milestones.placement"]', 'top');
  await page.check('[data-bind="colours.byStatus"]');
  await shot('xlsx-custom-header-status');
  const pressed = await page.textContent('#presetBar button[aria-pressed="true"]');

  // 3. Flat CSV with Group / Start / End columns in UK format
  await page.setInputFiles('#fileInput', path.join(root, 'samples', 'flat-list-sample.csv'));
  await page.waitForFunction(() => window.RM.app.state.fileName.endsWith('.csv'));
  await preset('PowerPoint');
  await page.selectOption('[data-bind="workstream.style"]', 'band');
  await page.uncheck('[data-bind="colours.byStatus"]');
  await page.selectOption('[data-bind="milestones.placement"]', 'inline');
  await shot('csv-custom');
  const info2 = await page.textContent('#fileInfo');
  const mapping = await page.evaluate(() => window.RM.app.state.mapping);

  // 4. Real monday.com export with Timeline - Start / End columns and subitems
  await page.setInputFiles('#fileInput', path.join(root, 'samples', 'Example-Monday.com.xlsx'));
  await page.waitForFunction(() => window.RM.app.state.fileName === 'Example-Monday.com.xlsx');
  await preset('PowerPoint'); await shot('example-powerpoint');
  await page.selectOption('#subitemsMode', 'always'); await shot('example-with-subitems');
  await preset('Detailed'); await shot('example-detailed');
  const exInfo = await page.textContent('#fileInfo');
  console.log('example info:', exInfo.replace(/\s+/g, ' '));
  await page.selectOption('#subitemsMode', 'auto');

  // 5. Dates only on subitems (parents undated) -> parents drawn as summary bars
  await page.setInputFiles('#fileInput', path.join(root, 'tests', 'fixtures', 'dates-on-subitems-only.xlsx'));
  await page.waitForFunction(() => window.RM.app.state.fileName === 'dates-on-subitems-only.xlsx');
  await shot('subitems-only');
  if (!(await page.isVisible('#preview svg'))) { console.error('subitems-only fixture did not render'); process.exitCode = 1; }

  // 6. A file with no dates -> diagnostics card instead of a blank page
  await page.setInputFiles('#fileInput', { name: 'no-dates.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Status\nA,Done\nB,Stuck\n') });
  await page.waitForFunction(() => window.RM.app.state.fileName === 'no-dates.csv');
  await page.waitForTimeout(150);
  if (!(await page.isVisible('#diag'))) { console.error('diagnostics card not shown'); process.exitCode = 1; }
  console.log('diagnostics:', (await page.textContent('#diagText')).split('\n')[2]);

  await page.setInputFiles('#fileInput', path.join(root, 'samples', 'flat-list-sample.csv'));
  await page.waitForFunction(() => window.RM.app.state.fileName.endsWith('.csv'));

  // Tabs: loaded data lists rows with statuses; help links open the right section
  await page.click('.mainTabs [data-tab="data"]');
  const dataRows = await page.locator('#dataTable tbody tr').count();
  const chips = await page.locator('#dataTable .chip').allTextContents();
  await page.selectOption('#dataFilter', 'skipped');
  const skippedRows = await page.locator('#dataTable tbody tr').count();
  await page.selectOption('#dataFilter', 'all');
  await page.fill('#dataSearch', 'Data strategy');
  const searchRows = await page.locator('#dataTable tbody tr').count();
  await page.fill('#dataSearch', ''); await page.selectOption('#dataFilter', 'all');
  await page.screenshot({ path: path.join(out, 'tab-data.png') });
  await page.click('.helpLink[data-help="help-layout"]');
  const helpVisible = await page.isVisible('#help-layout');
  await page.screenshot({ path: path.join(out, 'tab-help.png') });
  await page.click('.mainTabs [data-tab="roadmap"]');
  console.log('data tab rows:', dataRows, '| chips:', [...new Set(chips)].join(','), '| skipped:', skippedRows, '| search:', searchRows, '| help visible:', helpVisible);
  if (!dataRows || !helpVisible || searchRows !== 1) { console.error('Tab checks failed'); process.exitCode = 1; }

  // Splitting a crowded plan across slides / pages
  await page.evaluate(() => {
    const rows = [['Big Board'], []];
    const ws = ['Finance', 'HR', 'IT', 'Procurement', 'Legal', 'Sales', 'Marketing', 'Operations'];
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const d = (n) => new Date(Date.UTC(2026, 3, 1) + n * 864e5).toISOString().slice(0, 10);
    ws.forEach((w) => { rows.push([w]); rows.push(['Name', 'Status', 'Timeline']);
      for (let i = 0; i < 9; i++) { const st = Math.floor(rnd() * 330), len = 10 + Math.floor(rnd() * 120); rows.push([`${w} activity ${i + 1}`, 'Done', `${d(st)} - ${d(st + len)}`]); }
      rows.push([]); });
    window.RM.app.loadSheets([{ name: 'S', rows }], 'crowded.xlsx');
  });
  await preset('PowerPoint');
  await page.selectOption('[data-bind="canvas.overflow"]', 'split');
  await page.waitForTimeout(300);
  const pptPages = await page.locator('#preview svg').count();
  const pptWarn = (await page.textContent('#warnings')).trim();
  await preset('Word portrait'); await page.waitForTimeout(300);
  const wordPages = await page.locator('#preview svg').count();
  const [d1] = await Promise.all([page.waitForEvent('download'), page.click('#btnPng')]);
  await page.waitForTimeout(1500);
  const printInfo = await page.textContent('#printInfo');
  console.log('split: PowerPoint pages', pptPages, '| Word portrait pages', wordPages, '| first file', d1.suggestedFilename(), '|', printInfo);
  if (pptPages < 2 || wordPages < 2 || pptWarn || !/1of\d/.test(d1.suggestedFilename()) || !/pt/.test(printInfo)) { console.error('Split checks failed', pptWarn); process.exitCode = 1; }
  await preset('PowerPoint');
  await page.selectOption('[data-bind="canvas.overflow"]', 'shrink');
  await page.setInputFiles('#fileInput', path.join(root, 'samples', 'flat-list-sample.csv'));
  await page.waitForFunction(() => window.RM.app.state.fileName.endsWith('.csv'));

  // Exports
  const [png] = await Promise.all([page.waitForEvent('download'), page.click('#btnPng')]);
  await png.saveAs(path.join(out, 'export.png'));
  const [svg] = await Promise.all([page.waitForEvent('download'), page.click('#btnSvg')]);
  await svg.saveAs(path.join(out, 'export.svg'));
  const svgText = fs.readFileSync(path.join(out, 'export.svg'), 'utf8');

  await page.screenshot({ path: path.join(out, 'app.png') });

  // 7. Security regressions: file content never persisted; tampered settings can't inject markup
  const stored = await page.evaluate(() => localStorage.getItem('roadmap-studio.style.v1') || '');
  if (/Digital Transformation|Strategy & Governance|Programme 001/.test(stored)) { console.error('File-derived content found in localStorage'); process.exitCode = 1; }
  await page.evaluate(() => localStorage.setItem('roadmap-studio.style.v1', JSON.stringify({
    fontSize: 19, colours: { background: '#fff"/><image href="x"/><rect x="0' }, fontFamily: 'x"><script>window.__p=1</script>',
  })));
  await page.reload();
  await page.click('#btnSample2');
  await page.waitForTimeout(300);
  const sec = await page.evaluate(() => ({ fs: window.RM.app.state.style.fontSize, injected: document.querySelectorAll('#preview image, #preview script').length, p: !!window.__p }));
  if (sec.fs !== 19 || sec.injected || sec.p) { console.error('Settings sanitisation failed', sec); process.exitCode = 1; }
  console.log('security checks:', JSON.stringify(sec));
  await browser.close();

  console.log('xlsx info:', info1.replace(/\s+/g, ' '));
  console.log('csv info :', info2.replace(/\s+/g, ' '));
  console.log('csv mapping:', JSON.stringify(mapping));
  console.log('preset after tweak:', pressed);
  console.log('png:', png.suggestedFilename(), fs.statSync(path.join(out, 'export.png')).size, 'bytes');
  console.log('svg:', svg.suggestedFilename(), svgText.length, 'chars, guide present:', svgText.includes('rm-guide'));
  if (errors.length) { console.error('ERRORS:', errors); process.exitCode = 1; }
  if (network.length) { console.error('NETWORK REQUESTS:', network); process.exitCode = 1; }
  if (pressed.trim() !== 'Custom') { console.error('Preset did not switch to Custom'); process.exitCode = 1; }
  if (!process.exitCode) console.log('SMOKE OK');
})();
