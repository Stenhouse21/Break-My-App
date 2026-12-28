#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');

const USAGE = 'Usage: break-my-app <local-url> [--users 3] [--actions 40] [--seed 1] [--out report] [--headed]';
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const isLocal = (u) => { try { return LOCAL.has(new URL(u).hostname); } catch { return false; } };

const JUNK = ['', '   ', 'banana banana banana', '🍌🔥💀', "O'Brien", '<b>bold</b>', '-1', '0',
  '99999999999999999999', 'a'.repeat(2000), 'null', 'undefined', 'test@@example..com', 'مرحبا', '31/02/2026'];

// Small seeded random generator, so a run can be repeated.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function runUser(browser, url, id, opts, findings) {
  const rand = rng(opts.seed + id);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const context = await browser.newContext({
    recordVideo: { dir: opts.out, size: { width: 800, height: 600 } },
    viewport: { width: 800, height: 600 },
  });
  const log = [];
  const report = (type, detail) =>
    findings.push({ user: id, type, detail: detail.slice(0, 300), steps: log.slice(-6) });

  // Never leave the machine with a page load or a write request.
  await context.route('**/*', (route) => {
    const r = route.request();
    const risky = r.isNavigationRequest() || !['GET', 'HEAD', 'OPTIONS'].includes(r.method());
    return risky && !isLocal(r.url()) ? route.abort() : route.continue();
  });

  const page = await context.newPage();
  context.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  page.on('pageerror', (e) => report('JavaScript crash', e.message));
  page.on('response', (r) => {
    if (r.status() >= 500) report('Server error', `${r.status()} ${r.request().method()} ${r.url()}`);
  });
  const recent = new Map();
  page.on('request', (r) => {
    if (r.method() !== 'POST') return;
    const key = r.url() + ' ' + (r.postData() || '');
    if (Date.now() - (recent.get(key) || 0) < 1000) report('Duplicate submit', `Same POST sent twice within 1s: ${r.url()}`);
    recent.set(key, Date.now());
  });

  const video = page.video();
  try {
    await page.goto(url);
    for (let i = 0; i < opts.actions; i++) {
      try {
        if (!isLocal(page.url())) await page.goto(url);
        const roll = rand();
        if (roll < 0.05) { log.push('press Back'); await page.goBack({ timeout: 2000 }); }
        else if (roll < 0.09) { log.push('reload'); await page.reload({ timeout: 3000 }); }
        else {
          const els = await page.locator('input:visible, textarea:visible, select:visible, button:visible, a[href]:visible, [role=button]:visible').all();
          if (!els.length) { await page.goto(url); continue; }
          const el = pick(els);
          const info = await el.evaluate((n) => ({
            tag: n.tagName, type: n.type || '',
            label: (n.innerText || n.name || n.id || n.type || n.tagName).trim().slice(0, 30),
          }), null, { timeout: 500 });
          const typed = info.tag === 'TEXTAREA' ||
            (info.tag === 'INPUT' && !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image'].includes(info.type));
          if (typed) {
            const value = pick(JUNK);
            log.push(`type ${JSON.stringify(value.slice(0, 30))} into ${info.label}`);
            await el.fill(value, { timeout: 500 });
            if (rand() < 0.3) { log.push('press Enter'); await el.press('Enter', { timeout: 500 }); }
          } else if (info.tag === 'SELECT') {
            const n = await el.locator('option').count();
            log.push(`choose an option in ${info.label}`);
            await el.selectOption({ index: Math.floor(rand() * n) }, { timeout: 500 });
          } else {
            const clicks = pick([1, 2, 6]);
            log.push(`click "${info.label}" x${clicks}`);
            for (let c = 0; c < clicks; c++) await el.click({ timeout: 500, noWaitAfter: true });
          }
        }
        await page.waitForTimeout(100);
      } catch (e) {
        log.push('(that did not work, moving on)');
      }
    }
    await page.waitForTimeout(1000);
  } catch (e) {
    report('Could not load app', e.message.split('\n')[0]);
  } finally {
    await context.close();
  }
  return video ? path.basename(await video.path()) : null;
}

function writeReport(opts, url, groups, videos) {
  const rows = groups.map((g) => `<section><h2>${esc(g.type)} <small>(${g.count}x)</small></h2>
<p><code>${esc(g.detail)}</code></p><p>First seen: user ${g.user}. Last steps before it:</p>
<ol>${g.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></section>`).join('');
  const films = videos.map((v, i) => v ? `<h3>User ${i + 1}</h3><video controls width="600" src="${esc(v)}"></video>` : '').join('');
  fs.writeFileSync(path.join(opts.out, 'index.html'), `<!doctype html><meta charset="utf-8">
<title>Break My App report</title>
<body style="font:16px system-ui;max-width:720px;margin:40px auto;padding:0 16px">
<h1>Break My App report</h1><p>${esc(url)}, seed ${opts.seed}, ${groups.length} distinct problem(s)</p>
${rows || '<p>Nothing broke in this run. That is not proof there are no bugs.</p>'}<h2>Replays</h2>${films}`);
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    users: { type: 'string', default: '3' }, actions: { type: 'string', default: '40' },
    seed: { type: 'string', default: '1' }, out: { type: 'string', default: 'report' },
    headed: { type: 'boolean', default: false },
  } });
  const url = positionals[0];
  const opts = { users: +values.users, actions: +values.actions, seed: +values.seed, out: values.out };
  if (!url || !(opts.users > 0) || !(opts.actions > 0) || !Number.isFinite(opts.seed)) throw new Error(USAGE);
  if (!isLocal(url)) throw new Error('Only localhost URLs are allowed. Test your own app on your own machine.');

  const { chromium } = require('playwright');
  fs.mkdirSync(opts.out, { recursive: true });
  const browser = await chromium.launch({ headless: !values.headed });
  const findings = [];
  const videos = [];
  try {
    for (let id = 1; id <= opts.users; id++) {
      console.log(`User ${id} is causing trouble...`);
      videos.push(await runUser(browser, url, id, opts, findings));
    }
  } finally {
    await browser.close();
  }

  const map = new Map();
  for (const f of findings) {
    const key = f.type + f.detail;
    if (map.has(key)) map.get(key).count++;
    else map.set(key, { ...f, count: 1 });
  }
  const groups = [...map.values()];
  writeReport(opts, url, groups, videos);
  for (const g of groups) console.log(`  x ${g.type} (${g.count}x): ${g.detail}`);
  console.log(`${groups.length} distinct problem(s). Report: ${path.join(opts.out, 'index.html')}`);
  process.exitCode = groups.length ? 1 : 0;
}

main().catch((e) => { console.error(e.message); process.exitCode = 2; });
