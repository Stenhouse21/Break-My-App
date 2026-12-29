// Sends the fake users in, one at a time.
const path = require('path');
const { PERSONAS, rng } = require('./personas');
const b = require('./browser');
const { mayTouch, isLocal } = require('./safety');

// Decide the next move from what is on screen.
async function chooseMove(page, persona, rand, opts, seen) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const roll = rand();
  if (roll < persona.back) return { kind: 'back' };
  if (roll < persona.back + persona.reload) return { kind: 'reload' };

  const options = [];
  for (const el of (await page.locator(b.TARGETS).all()).slice(0, 150)) {
    const info = await b.describe(el).catch(() => null);
    if (!info || info.type === 'file' || info.type === 'password' && opts.storageState) continue;
    if (b.avoided(info.words, opts.avoid)) { seen.skipped.add(info.label); continue; }
    options.push(info);
  }
  if (!options.length) return { kind: 'home' };

  // Lean towards this personality's favourite thing, and towards things not tried yet.
  const favourite = options.filter((o) => persona.prefer === 'type' ? b.isTyped(o) : persona.prefer === 'link' ? o.tag === 'A' : !b.isTyped(o));
  let pool = favourite.length && rand() < 0.6 ? favourite : options;
  const fresh = pool.filter((o) => !seen.tried.has(page.url() + o.selector));
  if (fresh.length && rand() < 0.7) pool = fresh;
  const info = pick(pool);
  seen.tried.add(page.url() + info.selector);

  const base = { selector: info.selector, label: info.label };
  if (b.isTyped(info)) {
    const enter = rand() < (persona.enter || 0.2) && !b.avoided(info.formWords, opts.avoid);
    return { kind: 'type', ...base, value: pick(persona.text), enter };
  }
  if (info.tag === 'SELECT') return { kind: 'select', ...base, index: Math.floor(rand() * 4) };
  return { kind: 'click', ...base, clicks: pick(persona.clicks) };
}

async function runUser(browser, key, number, opts, out) {
  const persona = PERSONAS[key];
  const rand = rng(opts.seed * 1000 + number);
  const seen = { tried: new Set(), skipped: new Set() };
  const moves = [];
  const findings = [];
  const troubled = new Set();
  const shots = new Map();
  const { context, page, blocked } = await b.openSession(browser, opts, opts.video ? out : null);
  const started = Date.now();
  const video = page.video();
  b.watch(page, opts.url, (type, detail) => {
    if ((opts.ignore || []).some((s) => `${type} ${detail}`.toLowerCase().includes(s.toLowerCase()))) return;
    troubled.add(moves.length);
    const key = type + detail;
    if (!shots.has(key)) {
      const name = `bug-${number}-${shots.size + 1}.png`;
      shots.set(key, name);
      page.screenshot({ path: path.join(out, name), timeout: 3000 }).catch(() => {});
    }
    findings.push({
      shot: shots.get(key),
      type, detail: detail.slice(0, 300), user: number, persona: key,
      at: Math.max(0, Math.floor((Date.now() - started) / 1000) - 1), moves: moves.slice(),
    });
  }, blocked, opts.also);
  let done = 0;
  try {
    await page.goto(opts.url);
    for (let i = 0; i < opts.actions; i++) {
      // A live counter, only when someone is watching a terminal.
      if (process.stdout.isTTY) process.stdout.write(`\r  move ${i + 1} of ${opts.actions}${i + 1 === opts.actions ? '\n' : ''}`);
      try {
        if (!mayTouch(page.url(), opts.url, opts.also)) { moves.push({ kind: 'home' }); await page.goto(opts.url); }
        const move = await chooseMove(page, persona, rand, opts, seen);
        moves.push(move);
        await b.perform(page, move, opts.url, opts.avoid);
        done++;
      } catch {
        // The page changed under us, or the element could not be used.
      }
      // Be gentle with sites that are on the internet.
      await page.waitForTimeout(isLocal(opts.url) ? 120 : 1000);
    }
    await page.waitForTimeout(1000);
  } catch (e) {
    findings.push({ type: 'Could not load app', detail: e.message.split('\n')[0], user: number, persona: key, at: 0, moves: [] });
  } finally {
    await context.close();
  }
  return {
    number, persona: key, findings, actions: done, troubled: Math.min(troubled.size, done),
    skipped: [...seen.skipped], blocked: [...blocked.keys()], video: video ? path.basename(await video.path()) : null,
  };
}

module.exports = { runUser };
