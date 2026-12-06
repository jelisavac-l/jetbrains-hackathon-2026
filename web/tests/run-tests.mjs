#!/usr/bin/env node
/* Runs the end-to-end tests of the web game in headless Edge or Chrome. No npm dependencies.
   Usage: node web/tests/run-tests.mjs            (set BROWSER=<path> to pick a browser)
          node web/tests/run-tests.mjs --shot     (also saves screenshots of a TeamCity run at tablet sizes;
                                                    SHOT_ENV=youtrack|intellij picks another environment,
                                                    SHOT_JS=<code> runs in the page before the shot, with p(selector) to click)
   It serves web/ over a local HTTP server (so the tests can reach into the YouTrack iframe, which file:// would
   keep apart), injects e2e.js into index.html, loads it with --dump-dom and reads the JSON in <pre id="REPORT">.
   Exit code 1 when a test fails. */
import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), web = join(here, '..');
const browser = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean).find(p => existsSync(p));
if (!browser) { console.error('No Edge/Chrome found. Set BROWSER=<path to browser>.'); process.exit(2); }

/* /index.html gets a script injected (the tests, or the screenshot walk); every other file is served from web/ as is */
let inject = '';
const TYPES = { '.html':'text/html', '.svg':'image/svg+xml', '.js':'text/javascript', '.json':'application/json', '.png':'image/png' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^[\\/]+/, '') || 'index.html';
  const file = join(web, path);
  if (!file.startsWith(web) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  let body = readFileSync(file);
  if (path === 'index.html' && inject) body = body.toString('utf8').replace('</body>', inject + '</body>');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const dir = mkdtempSync(join(tmpdir(), 'ide-speedrun-test-'));
const run = extra => new Promise((resolve, reject) => execFile(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio',
  `--user-data-dir=${join(dir, 'profile' + Math.random().toString(36).slice(2))}`, '--window-size=1400,900', ...extra],
  { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 300000 }, (err, out) => err && !out ? reject(err) : resolve(out)));

inject = `<script>${readFileSync(process.env.TEST_FILE || join(here, 'e2e.js'), 'utf8')}</script>`; // TEST_FILE: run another test script
const dom = await run(['--virtual-time-budget=400000', '--dump-dom', base + 'index.html']);
const m = [...dom.matchAll(/<pre id="REPORT">(\[[\s\S]*?)<\/pre>/g)].pop();
if (!m) { console.error('No REPORT in the page: the test script did not finish.'); server.close(); process.exit(1); }
const results = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
let failed = 0;
for (const r of results) {
  if (!r.pass) failed++;
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.pass ? '' : '\n      ' + r.error}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);

if (process.argv.includes('--shot')) {
  const env = process.env.SHOT_ENV || 'teamcity';
  inject = `<script>setTimeout(()=>{const q=s=>document.querySelector(s),p=s=>{const e=q(s);e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));e.click()};
    q('#pname').value='Tester';q('#pname').dispatchEvent(new Event('input'));p('#go');p('#go');p('[data-env=${env}]');p('#go');p('[data-mode=single]');p('#go');
    ${process.env.SHOT_JS || ''}},800)</script><style>*{animation:none!important;transition:none!important}</style>`;
  for (const [w, h] of [[1400, 900], [1180, 820], [820, 1180], [1024, 768]]) {
    const png = join(dir, `${env}-${w}x${h}.png`);
    await run(['--virtual-time-budget=4000', `--screenshot=${png}`, `--window-size=${w},${h}`, base + 'index.html']);
    console.log('screenshot', png);
  }
}
server.close();
process.exit(failed ? 1 : 0);
