/* Reads bank statement CSV files. Everything happens on the device.
   Banks disagree on columns, separators, dates and signs, so this works them out and reports what it chose. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.Statement = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  function decode(buffer) {
    const b = new Uint8Array(buffer);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
    catch { return new TextDecoder('windows-1252').decode(b); }
  }

  function parse(text, delim) {
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
      else if (c === delim) { row.push(cell.trim()); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); cell = ''; if (row.some(x => x)) rows.push(row); row = []; }
      else cell += c;
    }
    row.push(cell.trim()); if (row.some(x => x)) rows.push(row);
    return rows;
  }
  function readRows(text) {
    text = text.replace(/^\ufeff/, '').replace(/^sep=.\r?\n/i, '');
    let best = null;
    for (const d of [',', ';', '\t', '|']) {
      const rows = parse(text, d), widths = {};
      for (const r of rows) if (r.length > 2) widths[r.length] = (widths[r.length] || 0) + 1;
      const score = Math.max(0, ...Object.values(widths));
      if (!best || score > best.score) best = { rows, score, delim: d };
    }
    return best;
  }

  const MONTHS = {};
  ['jan ene janv januar january enero janvier', 'feb fev fevr februar february febrero fevrier', 'mar mars marz mrz march marzo', 'apr abr avr april abril avril', 'may mai mayo', 'jun juin juni june junio',
    'jul juil juli july julio juillet', 'aug ago aout august agosto', 'sep sept september septiembre septembre', 'oct okt october octubre octobre oktober', 'nov november noviembre novembre', 'dec dic dez december diciembre decembre dezember']
    .forEach((l, i) => l.split(' ').forEach(w => { MONTHS[w] = i + 1; }));
  function dateParts(s) {
    s = String(s).trim();
    let m;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return { y: +m[1], m: +m[2], d: +m[3] };
    if ((m = s.match(/^(20\d\d)(\d\d)(\d\d)$/))) return { y: +m[1], m: +m[2], d: +m[3] };
    if ((m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/))) return { a: +m[1], b: +m[2], y: m[3].length === 2 ? 2000 + +m[3] : +m[3] };
    const p = plain(s);
    if ((m = p.match(/^(\d{1,2}) (?:de )?([a-z]+) (?:de )?(\d{4}|\d{2})\b/)) && MONTHS[m[2]]) return { y: m[3].length === 2 ? 2000 + +m[3] : +m[3], m: MONTHS[m[2]], d: +m[1] };
    if ((m = p.match(/^([a-z]+) (\d{1,2}) (\d{4})\b/)) && MONTHS[m[1]]) return { y: +m[3], m: MONTHS[m[1]], d: +m[2] };
    return null;
  }
  function parseDate(s, order) {
    const p = dateParts(s); if (!p) return null;
    const m = p.m || (order === 'mdy' ? p.a : p.b), d = p.d || (order === 'mdy' ? p.b : p.a);
    const t = new Date(Date.UTC(p.y, m - 1, d));
    if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return t.toISOString().slice(0, 10);
  }

  const looksNumber = s => /\d/.test(s) && /^[-+−–(]?\s*(?:[A-Z]{3}|[$€£¥₹]|R\$|kr|zł)?\s*[-+−–]?[\d.,'’\s\u00a0]+\s*(?:[A-Z]{3}|[$€£¥₹]|kr|zł)?\s*[-−)]?\s*(?:cr|dr)?$/i.test(String(s).trim()) && !dateParts(s);
  function decimalMark(values) {
    let dot = 0, comma = 0;
    for (const v of values) {
      const n = String(v).replace(/[^\d.,]/g, ''), i = Math.max(n.lastIndexOf('.'), n.lastIndexOf(','));
      if (i < 0) continue;
      const c = n[i], tail = n.length - i - 1, both = n.includes('.') && n.includes(',');
      const vote = both ? c : tail !== 3 ? c : n.split(c).length > 2 ? (c === '.' ? ',' : '.') : null;
      if (vote === '.') dot++; else if (vote === ',') comma++;
    }
    return comma > dot ? ',' : '.';
  }
  function parseAmount(s, dec) {
    const raw = String(s).trim(); if (!/\d/.test(raw)) return null;
    const neg = /^\(.*\)$/.test(raw) || /[-−–]/.test(raw) || /\bdr$/i.test(raw);
    let n = raw.replace(/[^\d.,]/g, '').replace(/^[.,]+(?=\d{3,})/, '');
    n = dec === ',' ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '');
    const v = Math.round(parseFloat(n) * 100);
    return Number.isFinite(v) ? (neg ? -v : v) : null;
  }

  const ROLES = [
    ['balance', /\b(balance|saldo|solde|kontostand)\b/],
    ['debit', /^(debit|debits|debit amount|amount debit\w*|money out|paid out|withdrawals?|withdrawal amount|out|cargos?|debe|retiros?|sorties|soll|ausgaben)\b/],
    ['credit', /^(credit|credits|credit amount|amount credit\w*|money in|paid in|deposits?|deposit amount|in|abonos?|haber|depositos?|entrees|haben|einnahmen)\b/],
    ['amount', /\b(amount|importe|monto|montant|betrag|value|valor|cantidad)\b/],
    ['type', /^(type|transaction type|debit credit|credit debit|cr dr|dr cr|af bij|indicator|direction|tipo)$/],
    ['date', /\b(date|fecha|datum|data|buchungstag|valuta|posted)\b/],
    ['desc', /\b(description|details?|payee|merchant|narrative|memo|name|particulars|concepto|descripcion|libelle|verwendungszweck|counterparty|beneficiary|reference|movimiento|omschrijving|empfanger|buchungstext)\b/]
  ];
  const roleOf = h => {
    const p = plain(h);
    if (/\b(number|iban|sort code|account|cuenta|kontonummer|currency|divisa|moneda)\b/.test(p) && !/\b(balance|saldo|name|amount|importe)\b/.test(p)) return null;
    if (/\b(value date|fecha valor|date valeur|valutadatum)\b/.test(p)) return 'date';
    return (ROLES.find(([, re]) => re.test(p)) || [null])[0];
  };

  function analyse(text, fallbackOrder = 'dmy') {
    const { rows, delim } = readRows(text);
    if (!rows.length) return { error: 'This file is empty.' };
    let head = -1, bestScore = 0;
    rows.slice(0, 40).forEach((r, i) => {
      const roles = new Set(r.map(roleOf).filter(Boolean));
      if (roles.has('date') && (roles.has('amount') || roles.has('debit') || roles.has('credit')) && roles.size > bestScore && !r.some(looksNumber)) { head = i; bestScore = roles.size; }
    });
    const body = rows.slice(head + 1), width = Math.max(...rows.map(r => r.length));
    const col = i => body.map(r => r[i] || '').filter(Boolean);
    const cols = { date: -1, desc: -1, amount: -1, debit: -1, credit: -1, type: -1, balance: -1 };
    if (head >= 0) rows[head].forEach((h, i) => { const r = roleOf(h); if (r && cols[r] < 0 && (r === 'type' || col(i).length)) cols[r] = i; });
    const share = (i, f) => { const c = col(i); return c.length ? c.filter(f).length / c.length : 0; };
    const free = () => [...Array(width).keys()].filter(i => !Object.values(cols).includes(i));
    if (cols.date < 0) cols.date = free().find(i => share(i, dateParts) > .7) ?? -1;
    if (cols.amount < 0 && cols.debit < 0 && cols.credit < 0) {
      const nums = free().filter(i => share(i, looksNumber) > .9 && col(i).length > body.length * .6);
      cols.amount = nums.find(i => col(i).some(v => /[-−(]/.test(v))) ?? nums[0] ?? -1;
      if (head < 0 && cols.balance < 0 && nums.length > 1) cols.balance = nums.find(i => i > cols.amount) ?? -1;
    }
    if (cols.desc < 0) cols.desc = free().filter(i => share(i, v => /[a-z]{3}/i.test(v)) > .5).sort((a, b) => col(b).join('').length - col(a).join('').length)[0] ?? -1;
    if (cols.date < 0 || (cols.amount < 0 && cols.debit < 0 && cols.credit < 0))
      return { error: "I couldn't find a date column and an amount column in this file. Check that it is the CSV version of the statement.", rows };

    const parts = col(cols.date).map(dateParts).filter(p => p && p.a);
    let order = fallbackOrder, orderSure = true;
    if (parts.some(p => p.a > 12)) order = 'dmy'; else if (parts.some(p => p.b > 12)) order = 'mdy'; else orderSure = !parts.length;
    const moneyCells = ['amount', 'debit', 'credit', 'balance'].flatMap(k => cols[k] < 0 ? [] : col(cols[k]));
    return { rows, head, cols, delim, order, orderSure, dec: decimalMark(moneyCells), headers: head >= 0 ? rows[head] : [...Array(width).keys()].map(i => 'Column ' + (i + 1)), flip: null };
  }

  // Long digit runs can be account or card numbers. They are never kept.
  const hideNumbers = s => s.replace(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,8}\b/g, '').replace(/[\d*xX•](?:[ -]?[\d*xX•]){7,}/g, '').replace(/\s{2,}/g, ' ').trim();

  function toLines(a, kind = 'bank') {
    const { cols, dec, order } = a, lines = []; let skipped = 0;
    for (const r of a.rows.slice(a.head + 1)) {
      const date = parseDate(r[cols.date] || '', order);
      let amount = null;
      if (cols.amount >= 0) amount = parseAmount(r[cols.amount] || '', dec);
      if (cols.amount < 0 || (amount === null && (cols.debit >= 0 || cols.credit >= 0))) {
        const out = cols.debit >= 0 ? parseAmount(r[cols.debit] || '', dec) : null, inn = cols.credit >= 0 ? parseAmount(r[cols.credit] || '', dec) : null;
        amount = out || inn ? Math.abs(inn || 0) - Math.abs(out || 0) : null;
      }
      if (!date || !amount) { skipped++; continue; }
      const desc = hideNumbers(cols.desc >= 0 ? r[cols.desc] || '' : '') || 'No description';
      lines.push({ date, amount, desc, type: cols.type >= 0 ? plain(r[cols.type] || '') : '', bal: cols.balance >= 0 ? parseAmount(r[cols.balance] || '', dec) : null });
    }
    if (cols.type >= 0 && lines.every(l => l.amount > 0))
      for (const l of lines) if (/^(d|dr|debit|debe|cargo|af|out|withdrawal|soll|s|purchase|payment)\b/.test(l.type)) l.amount = -l.amount;
    const plus = lines.filter(l => l.amount > 0).length;
    // Card statements often show purchases as positive numbers.
    const flip = a.flip ?? (kind === 'card' && plus > lines.length / 2);
    if (flip) for (const l of lines) l.amount = -l.amount;
    const allIn = kind === 'bank' && lines.length > 3 && lines.every(l => l.amount > 0);
    let balance = null;
    if (kind === 'bank' && lines.length && cols.balance >= 0) {
      const newestFirst = lines[0].date > lines[lines.length - 1].date;
      const last = lines.reduce((m, l) => l.date > m ? l.date : m, lines[0].date);
      const same = lines.filter(l => l.date === last && l.bal !== null);
      const pick = newestFirst ? same[0] : same[same.length - 1];
      if (pick) balance = { date: last, amount: pick.bal };
    }
    return { lines: lines.map(({ date, amount, desc }) => ({ date, amount, desc })), skipped, flip, allIn, balance };
  }

  return { decode, analyse, toLines, parseDate, parseAmount, decimalMark, hideNumbers };
});
