// A deliberately buggy shop. Do not copy this code.
const http = require('http');
let charges = 0;

const page = `<!doctype html><meta charset="utf-8"><title>Demo shop</title>
<h1>Checkout</h1>
<form id="f">
  <p><label>Name <input name="name"></label></p>
  <p><label>Phone <input name="phone"></label></p>
  <button>Pay £20</button>
</form>
<p><label>Coupon <input id="c"></label> <button type="button" id="apply">Apply</button></p>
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
</script>`;

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/pay') {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const phone = new URLSearchParams(body).get('phone') || '';
      // Bug 3: the server assumes the phone number is digits.
      if (/[^0-9 +]/.test(phone)) { res.writeHead(500); return res.end('Server error'); }
      setTimeout(() => res.end('Charged! Total charges: ' + ++charges), 600);
    });
    return;
  }
  if (req.url !== '/') { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(page);
}).listen(3000, '127.0.0.1', () => console.log('Demo shop: http://localhost:3000'));
