#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const readline = require('readline/promises');
const { parseArgs } = require('util');
const safety = require('../lib/safety');
const { PERSONAS } = require('../lib/personas');

const USAGE = `Break My App 2

  break-my-app <url> [options]     send fake users in
  break-my-app login <url>         sign in once, then add --login to a run
  break-my-app replay <number>     repeat the steps behind a problem in the last report
  break-my-app verify <url>        prove you own an online site

  --users toddler,poet   which personalities (${Object.keys(PERSONAS).join(', ')})
  --actions 40           moves per user
  --seed 1               same seed, same choices
  --fail-on high         only return an error code for serious problems
  --ignore "favicon"     hide problems containing this text
  --avoid "Buy,Send"     extra buttons and links to leave alone
  --also URL             another local address to allow, such as your API
  --allow-destructive    also click Delete, Log out and the like
  --login                start signed in
  --phone                phone-sized screen
  --slow                 slow network
  --no-video             skip recordings
  --headed               watch the browser
  --open                 open the report when finished
  --out report           where the report goes`;

class Friendly extends Error {}

async function launch(headed) {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { throw new Friendly('Playwright is missing. Run: npm install'); }
  try { return await chromium.launch({ headless: !headed }); } catch (e) {
    if (/Executable doesn't exist/.test(e.message)) throw new Friendly('The browser is missing. Run: npx playwright install chromium');
    throw e;
  }
}

function extras(values, url) {
  const also = (values.also || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (also.length && !safety.isLocal(url)) throw new Friendly('--also only works with local apps.');
  if (!also.every(safety.isLocal)) throw new Friendly('--also needs a local address, such as http://localhost:4000');
  return { also, extra: (values.avoid || '').split(',').map((s) => s.trim()).filter(Boolean) };
}
const avoidList = (values, extra) => (values['allow-destructive'] ? [] : safety.DEFAULT_AVOID).concat(extra);

const list = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);

// Saved options. Safety switches are deliberately not allowed in the file.
function settings() {
  let file;
  try { file = fs.readFileSync('break-my-app.json', 'utf8'); } catch { return {}; }
  let data;
  try { data = JSON.parse(file); } catch { throw new Friendly('break-my-app.json is not valid JSON.'); }
  const ok = ['users', 'actions', 'seed', 'avoid', 'also', 'ignore', 'out', 'phone', 'slow'];
  return Object.fromEntries(Object.entries(data || {}).filter(([k]) => ok.includes(k))
    .map(([k, v]) => [k, typeof v === 'boolean' ? v : String(v)]));
}

async function assertRunning(url) {
  if (!safety.isLocal(url)) return; // the ownership check already reached it
  try {
    await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  } catch {
    throw new Friendly(`Nothing is answering at ${url}. Start your app, leave that window open, then try again.`);
  }
}

function savedLogin(url) {
  const all = safety.readState('login.json', {});
  const state = all[new URL(url).origin];
  if (!state) throw new Friendly(`No saved login for this site. Run: break-my-app login ${url}`);
  return state;
}

async function verify(url) {
  const p = new URL(url);
  if (safety.isLocal(url)) return console.log('Local addresses do not need verifying.');
  if (p.protocol !== 'https:') throw new Friendly('Online sites must use https.');
  const code = safety.proofCode(p.origin);
  console.log(`To prove you own ${p.origin}:\n\n  1. Make a file containing only this line:\n     ${code}\n  2. Upload it so it opens at ${p.origin}${safety.PROOF_PATH}\n  3. Run: break-my-app ${p.origin}\n\nUse a staging copy, not your live site with real customers.`);
}

async function login(url, values) {
  await safety.assertAllowed(url);
  await assertRunning(url);
  const browser = await launch(true);
  try {
    const { openSession } = require('../lib/browser');
    const { context, page } = await openSession(browser, { url, also: extras(values, url).also }, null);
    await page.goto(url);
    const ask = readline.createInterface({ input: process.stdin, output: process.stdout });
    console.log('Sign in using the browser window. Use a test account.');
    console.log('(Sign-in pages on other domains, such as Google, are blocked.)');
    await ask.question('Press Enter here when you are signed in... ');
    ask.close();
    const all = safety.readState('login.json', {});
    all[new URL(url).origin] = await context.storageState();
    safety.writeState('login.json', all);
    console.log(`Saved in ${safety.STATE_DIR}. Keep that folder private. Now add --login to your run.`);
  } finally {
    await browser.close();
  }
}

// Opens the report in the default browser. Failing to do so is not an error.
function openFile(file) {
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [file]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [file]];
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
  child.on('error', () => console.log(`Open it yourself: ${file}`));
  child.unref();
}

async function run(url, values) {
  const keys = values.users ? values.users.split(',').map((s) => s.trim()) : Object.keys(PERSONAS);
  const bad = keys.find((k) => !Object.hasOwn(PERSONAS, k));
  if (bad !== undefined) throw new Friendly(`Unknown personality "${bad}". Choose from: ${Object.keys(PERSONAS).join(', ')}`);
  const actions = Number(values.actions);
  const seed = Number(values.seed);
  if (!Number.isInteger(actions) || actions < 1) throw new Friendly('--actions must be a whole number above 0.');
  if (!Number.isInteger(seed)) throw new Friendly('--seed must be a whole number.');
  const failOn = String(values['fail-on'] || 'low').toLowerCase();
  if (!['low', 'medium', 'high'].includes(failOn)) throw new Friendly('--fail-on must be low, medium or high.');
  await safety.assertAllowed(url);
  await assertRunning(url);
  const { also, extra } = extras(values, url);
  const opts = {
    also, extra,
    url, actions, seed, ignore: list(values.ignore), phone: values.phone, slow: values.slow, video: !values['no-video'],
    avoid: avoidList(values, extra),
    storageState: values.login ? savedLogin(url) : null,
  };
  if (!safety.isLocal(url)) console.log('Testing an online site: going slowly. Use a staging copy.');

  const { runUser } = require('../lib/run');
  const report = require('../lib/report');
  const out = values.out;
  fs.mkdirSync(out, { recursive: true });
  const browser = await launch(values.headed);
  const users = [];
  try {
    for (const [i, key] of keys.entries()) {
      console.log(`${PERSONAS[key].name} is ${PERSONAS[key].doing}...`);
      users.push(await runUser(browser, key, i + 1, opts, out));
    }
  } finally {
    await browser.close();
  }
  const sum = report.summarise(users);
  // Compare with the last run of the same app, before it is overwritten.
  let before;
  try { before = JSON.parse(fs.readFileSync(path.join(out, 'results.json'), 'utf8')); } catch { /* first run */ }
  report.write(out, opts, users, sum);
  console.log('');
  for (const p of sum.problems) console.log(`  ${p.id}. ${p.type} [${p.severity}] (${p.count}x): ${p.detail}\n     Try: ${report.TIPS[p.type]}`);
  console.log(`\nSurvival score: ${sum.score === null ? 'n/a' : sum.score + '%'}  (${sum.survived} of ${sum.actions} moves caused no trouble)`);
  if (before?.url === url && Array.isArray(before.problems)) {
    const name = (p) => p.type + p.detail;
    const was = new Set(before.problems.map(name));
    const now = new Set(sum.problems.map(name));
    console.log(`Since last run: ${[...now].filter((x) => !was.has(x)).length} new, ${[...was].filter((x) => !now.has(x)).length} not seen this time.`);
  }
  console.log(`${sum.problems.length} problem(s). Report: ${path.join(out, 'index.html')}`);
  if (values.open) openFile(path.resolve(out, 'index.html'));
  const levels = { low: ['High', 'Medium', 'Low'], medium: ['High', 'Medium'], high: ['High'] }[failOn];
  process.exitCode = sum.problems.some((p) => levels.includes(p.severity)) ? 1 : 0;
}

async function replay(id, values) {
  const file = path.join(values.out, 'results.json');
  let results;
  try { results = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Friendly(`No report at ${file}. Run a test first.`); }
  const problem = results.problems.find((p) => p.id === Number(id));
  if (!problem) throw new Friendly(`No problem number ${id}. The report has ${results.problems.length}.`);
  const { url } = results;
  await safety.assertAllowed(url); // a results file is not proof of ownership
  await assertRunning(url);
  const b = require('../lib/browser');
  const browser = await launch(values.headed);
  let again = false;
  try {
    // The file may add things to avoid, never take them away.
    const mine = extras(values, url);
    const also = mine.also.length ? mine.also : (safety.isLocal(url) ? (results.also || []).filter(safety.isLocal) : []);
    const avoid = avoidList(values, mine.extra.concat(results.avoid || []));
    const opts = { url, also, phone: results.phone, slow: results.slow, storageState: results.login ? savedLogin(url) : null };
    const { page, blocked } = await b.openSession(browser, opts, null);
    b.watch(page, url, (type, detail) => { if (type === problem.type && detail.slice(0, 300) === problem.detail) again = true; }, blocked, also);
    await page.goto(url);
    for (const [i, move] of problem.moves.entries()) {
      console.log(`  ${i + 1}. ${b.sentence(move)}`);
      await b.perform(page, move, url, avoid).catch(() => console.log('     (skipped: the page has changed, or that control is protected)'));
      await page.waitForTimeout(safety.isLocal(url) ? 120 : 1000);
    }
    await page.waitForTimeout(1500);
  } finally {
    await browser.close();
  }
  console.log(again ? `\nStill broken: ${problem.type}` : '\nIt did not happen this time. It may be fixed, or depend on timing.');
  process.exitCode = again ? 1 : 0;
}

async function main() {
  const { values: typed, positionals } = parseArgs({ allowPositionals: true, options: {
    users: { type: 'string' }, actions: { type: 'string' }, seed: { type: 'string' },
    avoid: { type: 'string' }, ignore: { type: 'string' }, 'fail-on': { type: 'string' }, also: { type: 'string' }, out: { type: 'string' },
    'allow-destructive': { type: 'boolean', default: false }, login: { type: 'boolean', default: false },
    phone: { type: 'boolean' }, slow: { type: 'boolean' },
    'no-video': { type: 'boolean', default: false }, headed: { type: 'boolean', default: false },
    open: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false },
  } });
  // What you type wins over the settings file.
  const values = { actions: '40', seed: '1', out: 'report', phone: false, slow: false, ...settings(), ...typed };
  const [first, second] = positionals;
  if (values.help || !first) return console.log(USAGE);
  if (first === 'replay') return replay(second, values);
  if (first === 'verify' || first === 'login') {
    if (!URL.canParse(second)) throw new Friendly(`Give an address: break-my-app ${first} <url>`);
    return first === 'verify' ? verify(second) : login(second, values);
  }
  return run(first, values);
}

main().catch((e) => { console.error(process.env.BMA_DEBUG ? e.stack : e.message); process.exitCode = 2; });
