const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { createServer } = require('../demo/server');
const safety = require('../lib/safety');
const { summarise } = require('../lib/report');

const CLI = path.join(__dirname, '..', 'bin', 'break-my-app.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bma-'));
const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(`http://localhost:${server.address().port}`)));
const cli = (args, cwd) => new Promise((done) => {
  const child = spawn(process.execPath, [CLI, ...args], { cwd });
  let text = '';
  child.stdout.on('data', (d) => (text += d));
  child.stderr.on('data', (d) => (text += d));
  child.on('close', (code) => done({ code, text }));
});

test('local targets stay local', () => {
  assert.ok(safety.mayTouch('http://127.0.0.1:3000/x', 'http://localhost:3000'));
  assert.ok(!safety.mayTouch('http://localhost:4000/x', 'http://localhost:3000'));
  assert.ok(safety.mayTouch('http://localhost:4000/x', 'http://localhost:3000', ['http://localhost:4000']));
  assert.ok(!safety.mayTouch('https://example.com/x', 'http://localhost:3000'));
  assert.ok(!safety.isLocal('http://localhost.example.com'));
  assert.ok(!safety.isLocal('file:///etc/passwd'));
});

test('online targets are limited to their own origin', () => {
  assert.ok(safety.mayTouch('https://a.example/x', 'https://a.example'));
  assert.ok(!safety.mayTouch('https://b.example/x', 'https://a.example'));
  assert.ok(!safety.mayTouch('http://a.example/x', 'https://a.example'));
  assert.ok(!safety.mayTouch('http://localhost/x', 'https://a.example'));
});

test('unverified online sites are refused', async () => {
  const result = await cli(['https://example.com'], tmp());
  assert.strictEqual(result.code, 2);
  assert.match(result.text, /not verified/);
});

test('a stopped app gives a clear message', async () => {
  const result = await cli(['http://localhost:1'], tmp());
  assert.strictEqual(result.code, 2);
  assert.match(result.text, /Nothing is answering/);
});

test('no moves means no score', () => {
  assert.strictEqual(summarise([{ findings: [], actions: 0, troubled: 0, skipped: [] }]).score, null);
});

test('finds the planted bugs, spares the delete button, and replays', { timeout: 300000 }, async (t) => {
  const server = createServer();
  let deletes = 0;
  server.on('request', (req) => { if (req.url === '/delete') deletes++; });
  const url = await listen(server);
  t.after(() => server.close());
  const cwd = tmp();
  const run = await cli([url, '--no-video'], cwd);
  assert.strictEqual(run.code, 1, run.text);
  for (const expected of [/shoes\.png/, /help/, /Rating service/, /reading 'off'/, /500 POST .*\/pay/, /Duplicate submit/]) assert.match(run.text, expected);
  assert.strictEqual(deletes, 0);
  assert.match(fs.readFileSync(path.join(cwd, 'report', 'issues.md'), 'utf8'), /## \[High\]/);
  assert.ok(fs.readdirSync(path.join(cwd, 'report')).some((f) => f.startsWith('bug-')));
  const results = JSON.parse(fs.readFileSync(path.join(cwd, 'report', 'results.json')));
  const crash = results.problems.find((p) => p.type === 'JavaScript crash');
  const second = await cli([url, '--no-video', '--fail-on', 'high', '--ignore', 'pay', '--ignore', 'invoice'], cwd);
  assert.match(second.text, /Since last run/);
  const again = await cli(['replay', String(crash.id)], cwd);
  assert.match(again.text, /Still broken/);
});

test('a saved login reaches pages behind sign-in', { timeout: 300000 }, async (t) => {
  const server = createServer();
  const url = await listen(server);
  t.after(() => server.close());
  const cwd = tmp();
  const state = { cookies: [{ name: 'demo', value: 'yes', domain: 'localhost', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }], origins: [] };
  fs.mkdirSync(path.join(cwd, safety.STATE_DIR));
  fs.writeFileSync(path.join(cwd, safety.STATE_DIR, 'login.json'), JSON.stringify({ [url]: state }));
  const run = await cli([url, '--login', '--users', 'toddler,wanderer', '--no-video', '--phone'], cwd);
  assert.match(run.text, /500 GET .*\/invoice/);
});

test('local runs never send data to another machine', { timeout: 120000 }, async (t) => {
  let outside = 0;
  const other = http.createServer((req, res) => { outside++; res.end('hi'); });
  await new Promise((done) => other.listen(0, '127.0.0.2', done));
  const away = `http://127.0.0.2:${other.address().port}`;
  const app = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<form method="post" action="${away}/a"><button>Send</button></form><a href="${away}/b">Away</a>
      <button onclick="fetch('${away}/c',{method:'POST'})">Fetch</button>`);
  });
  const url = await listen(app);
  t.after(() => { app.close(); other.close(); });
  await cli([url, '--users', 'toddler', '--actions', '30', '--no-video'], tmp());
  assert.strictEqual(outside, 0);
});

// One app that tries every trick; `outside` counts anything that escapes the fence.
test('redirects, workers, other ports and hidden delete buttons are all held back', { timeout: 300000 }, async (t) => {
  let outside = 0;
  let deletes = 0;
  const other = http.createServer((req, res) => { outside++; res.writeHead(200, { 'access-control-allow-origin': '*' }); res.end(); });
  const away = await listen(other); // same machine, different port
  const app = http.createServer((req, res) => {
    if (/delete/.test(req.url)) deletes++;
    if (req.url === '/hop') { res.writeHead(307, { location: `${away}/taken` }); return res.end(); }
    if (req.url === '/nav') { res.writeHead(302, { location: `${away}/page` }); return res.end(); }
    if (req.url === '/w.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(`fetch('/hop',{method:'POST'})`); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<link rel="icon" href="data:,">
      <form method="post" action="/hop"><button>Send</button></form>
      <form method="post" action="/hop" target="_blank"><button>New tab</button></form>
      <a href="/nav" target="_blank">Elsewhere</a>
      <button onclick="fetch('/hop',{method:'POST'})">Fetch</button>
      <button onclick="new Worker('/w.js')">Worker</button>
      <button onclick="window.SharedWorker && new SharedWorker('/w.js')">Shared</button>
      <form method="post" action="/account/delete"><input name="q"><button>Confirm</button></form>
      <div role="button" onclick="fetch('/delete1')"><span aria-label="Delete">x</span></div>
      <form action="/go"><input name="r"><input type="image" alt="Delete" src="data:," formaction="/delete2"></form>
      <button onclick="this.remove()">Add item</button><button onclick="fetch('/delete3')">Delete account</button>`);
  });
  const url = await listen(app);
  t.after(() => { app.close(); other.close(); });
  const cwd = tmp();
  const run = await cli([url, '--actions', '40', '--no-video'], cwd);
  assert.strictEqual(outside, 0, run.text);
  assert.strictEqual(deletes, 0, run.text);
  assert.doesNotMatch(run.text, /Failed to fetch/);

  // A tampered results file must not get replay to press Delete.
  fs.writeFileSync(path.join(cwd, 'report', 'results.json'), JSON.stringify({ url, avoid: [], problems: [{ id: 1, type: 'x', detail: 'y',
    moves: [{ kind: 'click', selector: 'text=Delete account', label: 'Delete account', clicks: 2 }, { kind: 'click', selector: 'text=Delete account', label: 'Add item', clicks: 1 }] }] }));
  await cli(['replay', '1'], cwd);
  assert.strictEqual(deletes, 0);
});
