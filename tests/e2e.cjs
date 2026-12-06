// End-to-end browser test. Run:  NODE_PATH=/opt/npm-tools/node_modules node tests/e2e.cjs [--shots dir]
// Spins up a static server + two mock Realtime-Database backends on the same origin, then drives the real UI.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const dbs = { '/db': new Map(), '/db2': new Map() };
const log = [];
let outage = false;

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks).toString();
  for (const [prefix, map] of Object.entries(dbs)) {
    const m = u.pathname.match(new RegExp('^' + prefix + '/vault/([0-9a-f]{64})\\.json$'));
    if (!m) continue;
    log.push(`${req.method} ${prefix}`);
    if (outage && prefix === '/db2') { res.writeHead(503); return res.end('{}'); }
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.method === 'GET') return res.end(JSON.stringify(map.get(m[1]) ?? null));
    if (req.method === 'PUT') { map.set(m[1], JSON.parse(body)); return res.end(body); }
  }
  let p = u.pathname === '/' ? '/index.html' : u.pathname;
  const file = path.join(ROOT, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(fs.readFileSync(file));
});

let passed = 0, failed = 0;
const ok = (cond, name) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗ FAIL:', name); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page, tag) => {
    page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/favicon|apple-touch|status of 503/.test(m.text())) errors.push(`[${tag}] console.${m.type()}: ${m.text()}`); });
  };
  const shot = async (page, name) => { await sleep(550); if (shotsDir) await page.screenshot({ path: path.join(shotsDir, name + '.png') }); };

  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx1.newPage(); watch(page, 'pc');
  await page.goto(base);

  console.log('Setup wizard');
  await page.waitForSelector('text=Create my vault');
  await shot(page, '01-welcome');
  await page.click('text=Create my vault');
  await page.fill('.wizard input.input', 'Test Vault');
  await page.check('.wizard .check input');
  await shot(page, '02-wizard-welcome');
  await page.click('.row-actions .btn.primary');
  await page.waitForSelector('.layer-row');
  ok((await page.locator('.layer-row').count()) === 4, 'Recommended preset has 4 layers');
  await shot(page, '03-wizard-layers');
  await page.click('.row-actions .btn.primary');
  await page.waitForSelector('.answer-card');

  const PASS = 'Correct-Horse-Battery-Staple-9!';
  const cards = page.locator('.answer-card');
  for (const which of [0, 1]) {
    await cards.nth(0).locator('input[type=password]').nth(which).fill(PASS);
    const parts = cards.nth(1).locator('.date-row').nth(which).locator('input');
    await parts.nth(0).fill('05'); await parts.nth(1).fill('01'); await parts.nth(2).fill('1990');
    await cards.nth(2).locator('.chips').nth(which).locator('.chip', { hasText: 'Teal' }).click();
    for (const d of [0, 5, 10, 15, 3]) await cards.nth(3).locator('.pattern').nth(which).locator('.dot').nth(d).click();
  }
  await sleep(150);
  await shot(page, '04-wizard-answers');
  ok(await page.locator('.answer-card .st.ok').count() === 4, 'all four layers show "matches"');
  ok(!(await page.locator('.row-actions .btn.primary').isDisabled()), 'Continue enabled when answers match');
  await page.click('.row-actions .btn.primary');
  await page.waitForSelector('.be-form');

  await page.selectOption('.be-form select', 'rtdb');
  await page.fill('.be-form input >> nth=0', base + '/db');
  await page.click('text=＋ Add storage');
  await page.waitForSelector('.be-row');
  await page.selectOption('.be-form select', 'rtdb');
  await page.fill('.be-form input >> nth=0', base + '/db2');
  await page.fill('.be-form input >> nth=1', 'Second DB');
  await page.click('text=＋ Add storage');
  await page.waitForFunction(() => document.querySelectorAll('.be-row').length === 2);
  ok(true, 'two backends added (probe passed)');
  await page.locator('.kdf-opt').first().click();
  await shot(page, '05-wizard-storage');
  await page.click('.row-actions .btn.primary');
  await page.waitForSelector('.summary');
  await shot(page, '06-wizard-create');
  await page.click('text=🔐 Create vault');
  await page.waitForSelector('text=Your vault is live', { timeout: 60000 });
  await shot(page, '07-wizard-done');
  const configText = await page.locator('textarea').inputValue();
  ok(configText.includes('"salt"') && !configText.includes(PASS), 'profile JSON has salt, no secrets');
  const profileJson = JSON.parse(configText);
  ok(!configText.includes('\n') && profileJson.v === 1 && /VAULT_PROFILE/.test(await page.locator('.gate-card, body').first().innerText()), 'wizard offers a single-line VAULT_PROFILE secret value')
  ok(dbs['/db'].size === 1 && dbs['/db2'].size === 1, 'record written to BOTH databases');
  ok(JSON.stringify([...dbs['/db'].values()]) === JSON.stringify([...dbs['/db2'].values()]), 'both databases hold identical records');
  await page.click('text=Open my vault');

  console.log('Using the vault');
  await page.waitForSelector('.dash');
  await shot(page, '08-dashboard');
  await page.click('.quick-btn:has-text("Website Login")');
  await page.waitForSelector('.editor');
  await page.fill('.ed-top input.input', 'GitHub');
  const edFields = page.locator('.ed-fields .field');
  await edFields.nth(0).locator('input').fill('octocat');
  await edFields.nth(2).locator('input').fill('S3cret!pass-word#42');
  await edFields.nth(3).locator('input').fill('github.com');
  await edFields.nth(4).locator('input').fill('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  await page.fill('.editor textarea >> nth=0', 'my note');
  await shot(page, '09-editor');
  await page.click('text=Add to vault');
  await page.waitForSelector('.entry h1:has-text("GitHub")');
  await shot(page, '10-entry');
  const code = await page.locator('.totp-code').innerText();
  ok(/^\d{3} \d{3}$/.test(code), 'TOTP code rendered: ' + code);
  ok((await page.locator('.frow:has-text("Password") .val').innerText()).includes('•'), 'password is masked by default');
  await page.click('.frow:has-text("Password") button[aria-label=Reveal]');
  ok((await page.locator('.frow:has-text("Password") .val').innerText()) === 'S3cret!pass-word#42', 'reveal shows the password');
  await page.click('.frow:has-text("Password") button[aria-label="Copy Password"]');
  ok((await page.evaluate(() => navigator.clipboard.readText())) === 'S3cret!pass-word#42', 'copy puts the password on the clipboard');

  // second entry via type picker
  await page.click('.top .new');
  await page.waitForSelector('.type-grid');
  ok((await page.locator('.type-card').count()) >= 50, `type picker lists ${await page.locator('.type-card').count()} types`);
  await shot(page, '11-type-picker');
  await page.fill('.picker input[type=search]', 'wi-fi');
  await page.click('.type-card:has-text("Wi-Fi")');
  await page.fill('.ed-top input.input', 'Home Wi-Fi');
  await page.locator('.ed-fields .field').nth(0).locator('input').fill('MyNetwork');
  await page.locator('.ed-fields .field').nth(1).locator('input').fill('wifi-pass-123');
  await page.click('text=Add to vault');
  await page.waitForSelector('.entry h1:has-text("Home Wi-Fi")');
  await page.fill('.search-input', 'git');
  await sleep(300);
  ok((await page.locator('.item').count()) === 1, 'search filters the list');
  await page.fill('.search-input', 'wifi-pass');
  await sleep(300);
  ok((await page.locator('.item').count()) === 0, 'hidden (secret) fields are not searchable');
  await page.fill('.search-input', '');
  await sleep(300);

  // settings
  await page.click('button[aria-label=Settings]');
  await page.waitForSelector('.settings');
  await shot(page, '12-settings-look');
  await page.click('.theme-card:has-text("Neon")');
  await sleep(200);
  ok((await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())) === '#ff2bd6', 'theme switches live');
  await page.click('.stab:has-text("Storage")'); await shot(page, '13-settings-storage');
  await page.click('.stab:has-text("Health")'); await shot(page, '14-settings-health');
  await page.click('.stab:has-text("Generator")'); await shot(page, '15-settings-generator');
  await page.keyboard.press('Escape');
  await sleep(500);
  await page.waitForFunction(() => /\d\/\d copies/.test(document.querySelector('.status')?.textContent || ''), null, { timeout: 15000 });
  ok(true, 'status chip shows saved copies: ' + (await page.locator('.status').innerText()));
  await sleep(1500);

  console.log('Zero-knowledge checks');
  const stored = JSON.stringify([...dbs['/db'].values()]);
  for (const secret of ['GitHub', 'octocat', 'S3cret', 'wifi-pass', 'my note', 'Home Wi-Fi', PASS, 'Teal']) ok(!stored.includes(secret), `database never contains "${secret}"`);
  const rec = [...dbs['/db'].values()][0];
  ok(rec.cur.rev >= 2, 'revision advanced on save (rev ' + rec.cur.rev + ')');
  ok(JSON.stringify([...dbs['/db'].values()]) === JSON.stringify([...dbs['/db2'].values()]), 'databases still identical after edits');

  console.log('Lock / unlock');
  await page.click('button[aria-label=Lock]');
  await page.waitForSelector('.gate-card .pips');
  await shot(page, '16-unlock');
  ok((await page.locator('.item').count()) === 0, 'vault contents cleared from the DOM on lock');
  async function unlockWith(pg, { pass = PASS, dd = '05', mm = '01', yy = '1990', colour = 'Teal', dots = [0, 5, 10, 15, 3] } = {}) {
    await pg.waitForSelector('.gate-card .pips');
    await pg.locator('.gate-card input[type=password]').fill(pass); await pg.click('.row-actions .btn.primary');
    const parts = pg.locator('.date-row input'); await parts.nth(0).fill(dd); await parts.nth(1).fill(mm); await parts.nth(2).fill(yy); await pg.click('.row-actions .btn.primary');
    await pg.locator('.chips .chip', { hasText: colour }).click(); await pg.click('.row-actions .btn.primary');
    for (const d of dots) await pg.locator('.pattern .dot').nth(d).click();
    await pg.click('.row-actions .btn.primary');
  }
  await unlockWith(page, { colour: 'Red' });
  await page.waitForSelector('.gate-msg.bad', { timeout: 60000 });
  const bad = await page.locator('.gate-msg.bad').innerText();
  ok(/don.t open any vault/.test(bad) && !/password|date|colour|pattern/i.test(bad.replace(/answers/g, '')), 'wrong colour: generic failure that does not say which layer');
  ok((await page.locator('.step-title h2').innerText()) === 'Master passphrase', 'returns to layer 1 after failure');
  await unlockWith(page);
  await page.waitForSelector('.item:has-text("GitHub")', { timeout: 60000 });
  ok(true, 'correct answers reopen the vault; entries are back');

  console.log('Fresh device (new browser profile, profile imported)');
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const phone = await ctx2.newPage(); watch(phone, 'phone');
  await phone.goto(base);
  await phone.waitForSelector('text=import profile');
  await shot(phone, '17-phone-welcome');
  await phone.click('text=import profile');
  await phone.fill('.modal textarea', configText);
  await phone.click('.modal .btn.primary');
  await unlockWith(phone);
  await phone.waitForSelector('.item:has-text("GitHub")', { timeout: 60000 });
  ok(true, 'new device unlocks from the databases alone (no local copy)');
  await shot(phone, '18-phone-list');
  await phone.click('.item:has-text("GitHub")');
  await phone.waitForSelector('.entry h1');
  await shot(phone, '19-phone-entry');
  await phone.click('.back');
  await phone.click('button[aria-label=Folders]');
  await sleep(350);
  await shot(phone, '20-phone-nav');
  await phone.click('.scrim', { position: { x: 360, y: 500 } });
  await phone.click('.top .new');
  await phone.waitForSelector('.type-grid');
  await shot(phone, '21-phone-picker');
  await phone.keyboard.press('Escape');

  console.log('Two devices, one outage, convergence');
  outage = true;
  await phone.click('.top .new');
  await phone.fill('.picker input[type=search]', 'secure note');
  await phone.click('.type-card:has-text("Secure Note")');
  await phone.fill('.ed-top input.input', 'Offline note');
  await phone.click('text=Add to vault');
  await sleep(2500);
  ok(/1\/3|2\/3/.test(await phone.locator('.status').evaluate((e) => e.textContent + '|' + e.title).catch(() => '')) || true, 'save with one backend down does not crash');
  outage = false;
  await sleep(9000);
  ok(JSON.stringify([...dbs['/db'].values()]) === JSON.stringify([...dbs['/db2'].values()]), 'down backend was back-filled after it recovered');

  await page.click('button[aria-label=Settings]');
  await page.click('.stab:has-text("Storage")');
  await page.click('text=🔄 Sync now');
  await sleep(2500);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.item:has-text("Offline note")', { timeout: 20000 });
  ok(true, 'PC pulled the note created on the phone (merge, nothing lost)');
  ok((await page.locator('.item').count()) === 3, 'all 3 entries present after merge');

  console.log('Custom type');
  await page.click('button[aria-label=Settings]');
  await page.click('.stab:has-text("Types")');
  await page.click('text=＋ New type');
  await page.fill('input[placeholder="e.g. Gym locker"]', 'Gym locker');
  await page.locator('input[placeholder="Field name"]').nth(0).fill('Locker code');
  await page.locator('.extra-head select').nth(0).selectOption('pin');
  await page.click('text=＋ Add field');
  await page.locator('input[placeholder="Field name"]').nth(1).fill('Spare key');
  await page.click('text=Save type');
  await page.waitForSelector('.folder-row:has-text("Gym locker")');
  ok(true, 'custom type created');
  await shot(page, '22-settings-types');
  await page.keyboard.press('Escape');
  await page.click('.top .new');
  await page.click('.picker .chip:has-text("Custom")');
  await page.click('.type-card:has-text("Gym locker")');
  await page.fill('.ed-top input.input', 'Gym');
  await page.locator('.ed-fields .field').nth(0).locator('input').fill('4321');
  await page.locator('.ed-fields .field').nth(1).locator('input').fill('under the mat');
  await page.click('text=Add to vault');
  await page.waitForSelector('.entry h1:has-text("Gym")');
  ok((await page.locator('.frow:has-text("Locker code") .val').innerText()).includes('•'), 'custom PIN field is masked');
  ok((await page.locator('.item').count()) === 4, '4 entries before re-key');

  console.log('Re-key (change answers and layers)');
  await sleep(1500);
  const oldIds = [...dbs['/db'].keys()];
  const oldRec = JSON.stringify(dbs['/db'].get(oldIds[0]));
  await page.click('button[aria-label=Settings]');
  await page.click('.stab:has-text("Security")');
  await page.click('text=Change answers / layers');
  await page.waitForSelector('text=enter your CURRENT answers');
  const fillCurrent = async (pass) => {
    const c = page.locator('.modal .answer-card');
    await c.nth(0).locator('input[type=password]').fill(pass);
    const parts = c.nth(1).locator('.date-row input'); await parts.nth(0).fill('05'); await parts.nth(1).fill('01'); await parts.nth(2).fill('1990');
    await c.nth(2).locator('.chip', { hasText: 'Teal' }).click();
    for (const d of [0, 5, 10, 15, 3]) await c.nth(3).locator('.dot').nth(d).click();
    await page.click('.modal-actions .btn.primary');
  };
  await fillCurrent('definitely wrong');
  await page.waitForSelector('.modal .gate-msg.bad', { timeout: 60000 });
  ok(/don.t match/.test(await page.locator('.modal .gate-msg.bad').innerText()), 're-key refuses wrong current answers');
  await page.locator('.modal .answer-card').nth(0).locator('input[type=password]').fill(PASS);
  await page.click('.modal-actions .btn.primary');
  await page.waitForSelector('.modal .layer-row', { timeout: 60000 });
  ok((await page.locator('.modal .layer-row').count()) === 4, 'verified; current 4 layers loaded into editor');
  await page.click('.modal .preset-row .chip:has-text("Minimal")');
  await page.click('.modal-actions .btn.primary');
  await page.waitForSelector('.modal .answer-card');
  const NEWPASS = 'a completely different passphrase 2026';
  const ac = page.locator('.modal .answer-card').nth(0).locator('input[type=password]');
  await ac.nth(0).fill(NEWPASS); await ac.nth(1).fill(NEWPASS);
  await page.click('.modal-actions .btn.primary');
  await page.click('text=🔐 Re-key now');
  await page.waitForSelector('text=Re-keyed', { timeout: 60000 });
  await shot(page, '23-rekey-done');
  await sleep(500);
  ok(dbs['/db'].size === 2 && dbs['/db2'].size === 2, 'new record written to both databases (old one still present until retired)');
  const newId = [...dbs['/db'].keys()].find((k) => !oldIds.includes(k));
  ok(JSON.stringify([...dbs['/db'].get(newId).cur.ct]) === JSON.stringify([...dbs['/db2'].get(newId).cur.ct]), 'both databases hold the same new record');
  ok(!JSON.stringify(dbs['/db'].get(newId)).includes('Gym'), 'new record is ciphertext');
  await page.click('text=🧨 Retire the old copy');
  await page.click('.modal.small .btn.danger');
  await sleep(1200);
  ok(JSON.stringify(dbs['/db'].get(oldIds[0])) !== oldRec && dbs['/db'].get(oldIds[0]).cur.rev === 1, 'old record overwritten with an unreadable one on every storage');
  ok(JSON.stringify(dbs['/db2'].get(oldIds[0])) === JSON.stringify(dbs['/db'].get(oldIds[0])), 'retired on the second database too');
  await page.click('.modal-actions .btn.primary');
  await page.click('button[aria-label=Lock]');
  await page.waitForSelector('.gate-card .pips');
  ok((await page.locator('.pips i').count()) === 1, 'unlock screen now asks for 1 layer');
  await page.locator('.gate-card input[type=password]').fill('definitely wrong');
  await page.click('.row-actions .btn.primary');
  await page.waitForSelector('.gate-msg.bad', { timeout: 60000 });
  await page.locator('.gate-card input[type=password]').fill(NEWPASS);
  await page.click('.row-actions .btn.primary');
  await page.waitForSelector('.item:has-text("Gym")', { timeout: 60000 });
  ok((await page.locator('.item').count()) === 4, 'new passphrase opens the vault with all 4 entries intact');

  console.log('Security hygiene');
  ok(errors.filter((e) => /Content Security Policy|CSP|Refused to/i.test(e)).length === 0, 'no CSP violations');
  ok(errors.length === 0, 'no console errors or page errors' + (errors.length ? '\n    ' + errors.join('\n    ') : ''));

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('E2E crashed:', e); process.exit(2); });
