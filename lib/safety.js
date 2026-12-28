// Rules that decide what Break My App is allowed to touch.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const PROOF_PATH = '/break-my-app.txt';
const STATE_DIR = '.break-my-app';

// Buttons and links that are left alone unless you pass --allow-destructive.
const DEFAULT_AVOID = ['delete', 'remove', 'destroy', 'deactivate', 'close account', 'log out', 'logout', 'sign out', 'signout', 'unsubscribe'];

const parse = (u) => { try { return new URL(u); } catch { return null; } };
const isLocal = (u) => { const p = parse(u); return !!p && /^https?:$/.test(p.protocol) && LOCAL.has(p.hostname); };

// May the browser load a page from, or send data to, this address?
// localhost, 127.0.0.1 and ::1 count as the same machine, but the port and scheme must match.
const origin = (u) => {
  const p = new URL(u);
  const scheme = p.protocol.replace(/^ws/, 'http');
  return `${scheme}//${LOCAL.has(p.hostname) ? 'localhost' : p.hostname}:${p.port}`;
};

// `also` lists extra local addresses, such as a separate API server.
function mayTouch(requestUrl, target, also = []) {
  if (!parse(requestUrl)) return false;
  if (origin(requestUrl) === origin(target)) return true;
  return isLocal(target) && isLocal(requestUrl) && also.some((a) => isLocal(a) && origin(a) === origin(requestUrl));
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

// Secrets live here, so the folder ignores itself in git.
function writeState(name, data) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(path.join(STATE_DIR, '.gitignore'), '*\n');
  fs.writeFileSync(path.join(STATE_DIR, name), JSON.stringify(data, null, 2), { mode: 0o600 });
}
const readState = (name, fallback) => readJson(path.join(STATE_DIR, name), fallback);

function proofCode(origin) {
  const codes = readState('codes.json', {});
  if (!codes[origin]) {
    codes[origin] = 'bma-' + crypto.randomBytes(16).toString('hex');
    writeState('codes.json', codes);
  }
  return codes[origin];
}

// Throws unless the target is local or proves that you control it.
async function assertAllowed(target) {
  const p = parse(target);
  if (!p || !/^https?:$/.test(p.protocol)) throw new Error('Give a full address, such as http://localhost:3000');
  if (isLocal(target)) return;
  if (p.protocol !== 'https:') throw new Error('Online sites must use https.');
  const code = readState('codes.json', {})[p.origin];
  const help = `Only test sites you own. Run: break-my-app verify ${p.origin}`;
  if (!code) throw new Error(`${p.origin} is not verified. ${help}`);
  let res;
  try {
    res = await fetch(p.origin + PROOF_PATH, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  } catch (e) {
    throw new Error(`Could not reach ${p.origin}${PROOF_PATH} (${e.cause?.code || e.name}).`);
  }
  if (res.status !== 200 || (await res.text()).trim() !== code) {
    throw new Error(`${p.origin}${PROOF_PATH} does not contain your code. ${help}`);
  }
}

module.exports = { DEFAULT_AVOID, PROOF_PATH, STATE_DIR, isLocal, mayTouch, assertAllowed, proofCode, readState, writeState };
