// Opens a fenced-in browser, performs single moves and listens for trouble.
const { mayTouch, isLocal } = require('./safety');

const DESKTOP = { width: 1000, height: 700 };
const PHONE = { width: 390, height: 844 };
const TARGETS = 'input:visible, textarea:visible, select:visible, button:visible, a[href]:visible, [role=button]:visible, summary:visible';

async function openSession(browser, opts, video) {
  const size = opts.phone ? PHONE : DESKTOP;
  const context = await browser.newContext({
    viewport: size,
    isMobile: !!opts.phone,
    hasTouch: !!opts.phone,
    serviceWorkers: 'block', // they would get around the fence below
    ...(opts.storageState ? { storageState: opts.storageState } : {}),
    ...(video ? { recordVideo: { dir: video, size } } : {}),
  });
  // Every address the browser was stopped from reaching.
  const blocked = new Map();
  const refused = (url, method, navigation) => {
    const risky = navigation || !['GET', 'HEAD', 'OPTIONS'].includes(method);
    if (!risky || mayTouch(url, opts.url, opts.also)) return false;
    blocked.set(`${method} ${url.split('?')[0]}`, Date.now());
    return true;
  };
  await context.route('**/*', async (route) => {
    const r = route.request();
    if (refused(r.url(), r.method(), r.isNavigationRequest())) return route.abort().catch(() => {});
    if (opts.slow) await new Promise((done) => setTimeout(done, 800));
    return route.continue().catch(() => {});
  });
  await context.routeWebSocket(/.*/, (ws) => {
    if (mayTouch(ws.url(), opts.url, opts.also)) ws.connectToServer();
    else ws.close();
  });
  // One tab only, and no shared workers: both would get around the fence.
  await context.addInitScript(() => {
    delete window.SharedWorker;
    window.open = () => null;
    const stay = (e) => {
      const el = e.submitter || (e.target.closest && e.target.closest('a, area, form'));
      if (el?.hasAttribute('formtarget')) el.setAttribute('formtarget', '_self');
      for (const n of [el, e.target]) if (n?.setAttribute && /^(A|AREA|FORM)$/.test(n.tagName)) n.setAttribute('target', '_self');
    };
    for (const type of ['click', 'auxclick', 'submit']) window.addEventListener(type, stay, true);
  });
  const page = await context.newPage();
  context.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  // Playwright's routing never sees redirects, so check every hop with the browser itself.
  const cdp = await context.newCDPSession(page);
  cdp.on('Fetch.requestPaused', (e) => {
    const stop = refused(e.request.url, e.request.method, e.resourceType === 'Document');
    cdp.send(stop ? 'Fetch.failRequest' : 'Fetch.continueRequest',
      stop ? { requestId: e.requestId, errorReason: 'BlockedByClient' } : { requestId: e.requestId }).catch(() => {});
  });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  return { context, page, blocked };
}

// Calls report(type, detail) whenever something goes wrong.
function watch(page, target, report, blocked = new Map(), also = []) {
  // Errors caused by our own fence are not the app's fault.
  const ours = (text) => /failed to fetch|networkerror|network error|load failed|ERR_BLOCKED|ERR_FAILED/i.test(text)
    && [...blocked.values()].some((at) => Date.now() - at < 3000);
  page.on('pageerror', (e) => { if (!ours(e.message)) report('JavaScript crash', e.message); });
  page.on('console', (m) => {
    // Failed downloads are reported from the response instead.
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource') && !ours(m.text())) report('Console error', m.text());
  });
  page.on('response', (r) => {
    if (!mayTouch(r.url(), target, also)) return;
    const where = `${r.status()} ${r.request().method()} ${r.url()}`;
    if (r.status() >= 500) report('Server error', where);
    else if (r.status() === 404 && !r.url().endsWith('/favicon.ico')) report('Broken link or missing file', where);
  });
  const recent = new Map();
  page.on('request', (r) => {
    if (r.method() !== 'POST' || !mayTouch(r.url(), target, also)) return;
    const key = r.url() + ' ' + (r.postData() || '');
    if (Date.now() - (recent.get(key) || 0) < 1000) report('Duplicate submit', `Same POST sent twice within 1s: ${r.url()}`);
    recent.set(key, Date.now());
  });
}

// Facts about an element, including a selector that replay can use later.
const describe = (el) => el.evaluate((n) => {
  const parts = [];
  for (let e = n; e && e.nodeType === 1; e = e.parentElement) {
    if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; }
    let i = 1;
    for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
    parts.unshift(`${e.tagName.toLowerCase()}:nth-of-type(${i})`);
  }
  // Everything that names this element, including what is inside it.
  const names = (e) => {
    const all = [e, ...e.querySelectorAll('*')];
    return [e.innerText, /^(submit|button|reset)$/.test(e.type) ? e.value : '',
      ...all.flatMap((x) => [x.getAttribute('aria-label'), x.getAttribute('title'), x.getAttribute('alt'), x.getAttribute('href'),
        x.getAttribute('formaction'), x.tagName.toLowerCase() === 'title' ? x.textContent : '',
        ...(x.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => document.getElementById(id)?.textContent)]),
    ].filter(Boolean).join(' ');
  };
  const submits = (e) => (e.tagName === 'BUTTON' && e.type === 'submit') || (e.tagName === 'INPUT' && /^(submit|image)$/.test(e.type));
  const form = n.form || n.closest('form');
  const action = (f) => f?.getAttribute('action') || '';
  return {
    selector: parts.join(' > '),
    tag: n.tagName,
    type: n.type || '',
    label: (n.innerText || n.getAttribute('aria-label') || n.name || n.id || n.value || n.tagName).trim().replace(/\s+/g, ' ').slice(0, 40),
    words: [names(n), n.name, n.id, submits(n) && !n.getAttribute('formaction') ? action(n.form) : ''].join(' '),
    // What pressing Enter here could set off.
    formWords: form ? [action(form), ...[...document.querySelectorAll('button, input')].filter((e) => e.form === form && submits(e)).map(names)].join(' ') : '',
  };
}, null, { timeout: 800 });

const flat = (s) => String(s).toLowerCase().replace(/[-_\s]+/g, ' ');
const avoided = (words, list) => list.some((a) => flat(words).includes(flat(a)));

const TEXTLESS = ['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'];
const isTyped = (info) => info.tag === 'TEXTAREA' || (info.tag === 'INPUT' && !TEXTLESS.includes(info.type));

// Perform one recorded move. Used both by the fake users and by replay.
// The element is checked again just before it is used, because pages change.
async function perform(page, move, target, avoid) {
  const t = { timeout: 800 };
  if (move.kind === 'back') await page.goBack({ timeout: 3000 });
  else if (move.kind === 'reload') await page.reload({ timeout: 5000 });
  else if (move.kind === 'home') await page.goto(target);
  else {
    const el = await page.locator(move.selector).first().elementHandle(t);
    const check = async () => {
      const now = await describe(el);
      if (now.label !== move.label || avoided(now.words, avoid)) throw new Error('not the same element, or one to avoid');
      return now;
    };
    const info = await check();
    if (move.kind === 'type') {
      await el.fill(move.value, t);
      if (move.enter && !avoided((await check()).formWords, avoid)) await el.press('Enter', t);
    } else if (move.kind === 'select' && info.tag === 'SELECT') await el.selectOption({ index: move.index }, t);
    else if (move.kind === 'click') for (let i = 0; i < move.clicks; i++) { if (i) await check(); await el.click({ ...t, noWaitAfter: true }); }
  }
}

function sentence(move) {
  if (move.kind === 'back') return 'press Back';
  if (move.kind === 'reload') return 'reload the page';
  if (move.kind === 'home') return 'go to the start page';
  if (move.kind === 'type') return `type ${JSON.stringify(move.value.slice(0, 30))} into ${move.label}${move.enter ? ' and press Enter' : ''}`;
  if (move.kind === 'select') return `choose an option in ${move.label}`;
  return `click "${move.label}" x${move.clicks}`;
}

module.exports = { openSession, watch, describe, avoided, isTyped, perform, sentence, TARGETS, isLocal };
