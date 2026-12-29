// Turns what happened into a score, a results file and a web page.
const fs = require('fs');
const path = require('path');
const { PERSONAS } = require('./personas');
const { sentence } = require('./browser');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// How much each kind of problem is likely to hurt.
const SEVERITY = { 'Could not load app': 'High', 'Server error': 'High', 'Duplicate submit': 'High', 'JavaScript crash': 'Medium', 'Console error': 'Low', 'Broken link or missing file': 'Low' };
const RANK = { High: 0, Medium: 1, Low: 2 };

// First thing to try for each kind of problem.
const TIPS = {
  'JavaScript crash': 'Open the browser console, repeat the steps, and check for a missing value on the line it names.',
  'Console error': 'Find where this message is logged. Show the visitor something useful if the action failed.',
  'Server error': 'Check your server log at this address. Validate the input and reply with a clear 400 message instead of crashing.',
  'Broken link or missing file': 'Fix the address, add the missing page or file, or remove the link.',
  'Duplicate submit': 'Disable the button while the request is running, and have the server ignore repeats.',
  'Could not load app': 'Check that the address opens in your own browser.',
};

function summarise(users) {
  const map = new Map();
  for (const f of users.flatMap((u) => u.findings)) {
    const key = f.type + f.detail;
    const g = map.get(key);
    if (!g) map.set(key, { ...f, count: 1 });
    else {
      g.count++;
      // Keep the shortest way to make it happen.
      if (f.moves.length < g.moves.length) Object.assign(g, f, { count: g.count });
    }
  }
  const actions = users.reduce((n, u) => n + u.actions, 0);
  const troubled = users.reduce((n, u) => n + u.troubled, 0);
  const problems = [...map.values()]
    .sort((a, b) => RANK[SEVERITY[a.type]] - RANK[SEVERITY[b.type]])
    .map((p, i) => ({ id: i + 1, severity: SEVERITY[p.type], ...p }));
  // Share of moves that caused no trouble. No moves means no score.
  const score = actions ? Math.floor((100 * (actions - troubled)) / actions) : null;
  return { problems, actions, survived: actions - troubled, score, skipped: [...new Set(users.flatMap((u) => u.skipped))], blocked: [...new Set(users.flatMap((u) => u.blocked || []))] };
}

function write(dir, opts, users, sum) {
  fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify({
    version: 2, url: opts.url, seed: opts.seed, phone: opts.phone, slow: opts.slow, login: !!opts.storageState, avoid: opts.extra, also: opts.also,
    score: sum.score, problems: sum.problems,
  }, null, 2));
  // Ready to paste into a GitHub issue.
  fs.writeFileSync(path.join(dir, 'issues.md'), sum.problems.map((p) => `## [${p.severity}] ${p.type}

\`\`\`
${p.detail.replace(/```/g, "'''")}
\`\`\`

Steps:
${p.moves.map((m, i) => `${i + 1}. ${sentence(m).replace(/[<>@`]/g, ' ')}`).join('\n') || '1. Open the start page'}

Suggested first check: ${TIPS[p.type]}
`).join('\n') || 'No problems found.\n');
  const film = (n) => users[n - 1].video;
  const problems = sum.problems.map((p) => `<section><h2>${p.id}. ${esc(p.type)} <small>${p.severity} · ${p.count}x</small></h2>
<p><code>${esc(p.detail)}</code></p>
${p.shot && fs.existsSync(path.join(dir, p.shot)) ? `<p><img src="${esc(p.shot)}" alt="Screen when it broke" style="max-width:100%;max-height:360px;border:1px solid #ddd"></p>` : ''}
<p><strong>Try this:</strong> ${esc(TIPS[p.type] || '')}</p>
<p>Found by ${esc(PERSONAS[p.persona].name)}.${film(p.user) ? ` <a href="${esc(film(p.user))}#t=${p.at}">Watch from ${p.at}s</a>` : ''}
Replay: <code>node bin/break-my-app.js replay ${p.id}</code></p>
<details><summary>Steps (${p.moves.length})</summary><ol>${p.moves.map((m) => `<li>${esc(sentence(m))}</li>`).join('')}</ol></details></section>`).join('');
  const films = users.map((u) => u.video
    ? `<h3>${esc(PERSONAS[u.persona].name)}</h3><p>${esc(PERSONAS[u.persona].about)}</p><video controls preload="metadata" src="${esc(u.video)}"></video>` : '').join('');
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Break My App report</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 16px;color:#111014}
.score{background:#111014;color:#fff;border-radius:16px;padding:24px;text-align:center}.score b{display:block;font-size:72px;color:#ff6a3d;line-height:1.1}
section{border-top:2px solid #eee}code{overflow-wrap:anywhere;background:#f3f2f5;padding:1px 4px}video{max-width:100%;max-height:520px}</style>
<div class="score">Survival score<b>${sum.score === null ? 'n/a' : sum.score + '%'}</b>${sum.survived} of ${sum.actions} moves caused no trouble</div>
<p>${esc(opts.url)} · seed ${opts.seed}${opts.phone ? ' · phone screen' : ''}${opts.slow ? ' · slow network' : ''} · ${sum.problems.length} problem(s)</p>
${sum.skipped.length ? `<p>Left alone on purpose: ${esc(sum.skipped.join(', '))}</p>` : ''}
${sum.blocked.length ? `<p>Blocked for safety and not counted: ${esc(sum.blocked.join(', '))}. For your own local API, add --also with its address.</p>` : ''}
${problems || '<p>Nothing broke in this run. That is not proof there are no bugs.</p>'}<h2>Replays</h2>${films || '<p>No video.</p>'}</html>`);
}

module.exports = { summarise, write, TIPS };
