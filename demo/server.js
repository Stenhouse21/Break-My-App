// A deliberately buggy shop. Do not copy this code.
const http = require('http');
let charges = 0;

const page = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Demo shop</title>
<link rel="icon" href="data:,">
<nav><a href="/">Shop</a> <a href="/help">Help</a> <a href="/signin">Sign in</a> <a href="/account">My account</a></nav>${body}`;

const home = page(`<h1>Checkout</h1>
<img src="/shoes.png" alt="Shoes" width="80" height="60">
<form id="f">
  <p><label>Name <input name="name"></label></p>
  <p><label>Phone <input name="phone"></label></p>
  <button>Pay £20</button>
</form>
<p><label>Coupon <input id="c"></label> <button type="button" id="apply">Apply</button></p>
<p><button type="button" id="rate">Rate us</button> <button type="button" id="del">Delete my account</button></p>
<p id="out"></p>
<script>
  // Bug 1: the button stays enabled, so every extra click charges again.
  f.onsubmit = async (e) => {
    e.preventDefault();
    const r = await fetch('/pay', { method: 'POST', body: new URLSearchParams(new FormData(f)) });
    out.textContent = await r.text();
  };
  // Bug 2: unknown coupons crash the script.
  apply.onclick = () => { const deals = { SAVE5: { off: 5 } }; out.textContent = deals[c.value].off; };
  // Bug 4: an error is logged and the visitor sees nothing.
  rate.onclick = () => console.error('Rating service is not set up');
  // Fake users should leave this alone.
  del.onclick = () => fetch('/delete', { method: 'POST' });
</script>`);

const signin = page(`<h1>Sign in</h1><form method="post" action="/signin"><p><label>Email <input name="email"></label></p><button>Sign in</button></form>`);
const account = page(`<h1>My account</h1><button id="inv">Download invoice</button>
<script>inv.onclick = () => fetch('/invoice');</script>`);

function createServer() {
  return http.createServer((req, res) => {
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }); res.end(body); };
    const signedIn = /(^|; )demo=yes/.test(req.headers.cookie || '');
    let body = '';
    req.on('data', (d) => { if (body.length < 100000) body += d; });
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/pay') {
        const phone = new URLSearchParams(body).get('phone') || '';
        // Bug 3: the server assumes the phone number is digits.
        if (/[^0-9 +]/.test(phone)) return send(500, 'Server error');
        return setTimeout(() => send(200, 'Charged! Total charges: ' + ++charges), 600);
      }
      if (req.method === 'POST' && req.url === '/signin') {
        res.writeHead(303, { 'set-cookie': 'demo=yes; Path=/; HttpOnly', location: '/account' });
        return res.end();
      }
      if (req.method === 'POST' && req.url === '/delete') return send(200, 'Deleted');
      const path = req.url.split('?')[0];
      if (path === '/') return send(200, home);
      if (path === '/signin') return send(200, signin);
      if (path === '/account') return signedIn ? send(200, account) : send(403, page('<p>Please sign in.</p>'));
      // Bug 6: invoices fail, but only signed-in users can get this far.
      if (path === '/invoice') return send(signedIn ? 500 : 403, 'No invoice');
      // Bug 5: the Help link and the shoe picture point at nothing.
      send(404, page('<p>Not found</p>'));
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, '127.0.0.1', () => console.log(`Demo shop: http://localhost:${port}`));
}
module.exports = { createServer };
