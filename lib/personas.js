// Each personality is a different kind of awkward user.
const JUNK = ['', '   ', 'banana banana banana', '🍌🔥💀', "O'Brien", '<b>bold</b>', '-1', '0',
  '99999999999999999999', 'null', 'undefined', 'test@@example..com', 'مرحبا', '31/02/2026', 'SAVE5'];
const LONG = ['a'.repeat(2000), 'Shall I compare thee to a phone number? '.repeat(40), 'line one\nline two\nline three', '🍌'.repeat(300), "Robert'); --"];

// weights: how often each kind of move happens. clicks: how many times in a row.
const PERSONAS = {
  toddler:  { name: 'The Toddler',        about: 'taps everything', doing: 'tapping everything',              back: 0.03, reload: 0.02, clicks: [1, 1, 2, 3], text: JUNK, prefer: 'click' },
  impatient:{ name: 'The Impatient One',  about: 'clicks six times, hits Enter', doing: 'clicking six times and hitting Enter', back: 0.03, reload: 0.06, clicks: [2, 6, 6],    text: JUNK, prefer: 'click', enter: 0.6 },
  poet:     { name: 'The Poet',           about: 'types far too much', doing: 'typing far too much',           back: 0.01, reload: 0.01, clicks: [1],          text: LONG.concat(JUNK), prefer: 'type', enter: 0.3 },
  wanderer: { name: 'The Wanderer',       about: 'goes back and reloads', doing: 'going back and reloading',        back: 0.2,  reload: 0.1,  clicks: [1, 2],       text: JUNK, prefer: 'link' },
};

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

module.exports = { PERSONAS, rng };
