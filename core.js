/* Evenday calculations. Pure functions: no screen, no storage.
   Dates are 'YYYY-MM-DD' strings. Money is whole cents. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.Core = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const DAY = 864e5;
  const toMs = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  const fromMs = ms => new Date(ms).toISOString().slice(0, 10);
  const addDays = (d, n) => fromMs(toMs(d) + n * DAY);
  const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
  const pad = n => String(n).padStart(2, '0');
  const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

  // The day of month comes from the first date, so 31 becomes 28, 30, then 31 again.
  function addMonths(d, n) {
    const y0 = +d.slice(0, 4), m0 = +d.slice(5, 7) - 1 + n, day = +d.slice(8, 10);
    const y = y0 + Math.floor(m0 / 12), m = ((m0 % 12) + 12) % 12 + 1;
    return `${y}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
  }
  const monthStart = d => d.slice(0, 7) + '-01';
  const monthEnd = d => `${d.slice(0, 7)}-${pad(daysInMonth(+d.slice(0, 4), +d.slice(5, 7)))}`;

  const MONTH_STEP = { monthly: 1, quarterly: 3, yearly: 12 };
  const DAY_STEP = { weekly: 7, biweekly: 14 };
  function datesFor(item, to) {
    const out = [];
    for (let i = 0; i < 1500; i++) {
      const d = item.freq === 'once' ? item.start
        : DAY_STEP[item.freq] ? addDays(item.start, i * DAY_STEP[item.freq])
          : addMonths(item.start, i * (MONTH_STEP[item.freq] || 1));
      if (d > to) break;
      out.push(d);
      if (item.freq === 'once') break;
    }
    return out;
  }

  const emptyState = () => ({
    version: 1, currency: '', dateOrder: 'dmy', balance: null, extra: 0, strategy: 'rate',
    items: [], debts: [], tx: [], marks: {}, rules: {}, dismissed: []
  });

  function debtBalance(state, debt) {
    const paid = sum(Object.entries(state.marks).filter(([id, m]) =>
      id.startsWith(debt.id + '@') && m.date >= debt.balanceDate && m.at > debt.balanceAt), ([, m]) => m.amount);
    return Math.max(0, debt.balance - paid);
  }

  const orderDebts = (debts, strategy) => [...debts].sort(strategy === 'small'
    ? (a, b) => a.balance - b.balance || b.apr - a.apr
    : (a, b) => b.apr - a.apr || a.balance - b.balance);

  function liveDebts(state) {
    return state.debts.map(d => ({ ...d, balance: debtBalance(state, d) })).filter(d => d.balance > 0);
  }

  // Every payment and income from its first date to `to`, paid or not.
  function occurrences(state, to) {
    const out = [];
    const push = (item, kind, date, amount, essential) => {
      const id = item.id + '@' + date, mark = state.marks[id] || null;
      out.push({ id, itemId: item.id, name: item.name, kind, date, essential, mark, amount: mark ? mark.amount : amount });
    };
    for (const it of state.items) for (const d of datesFor(it, to)) push(it, it.kind, d, it.amount, !!it.essential);
    const target = orderDebts(liveDebts(state), state.strategy)[0];
    for (const debt of state.debts) {
      let left = debtBalance(state, debt);
      for (const d of datesFor({ start: debt.start, freq: 'monthly' }, to)) {
        if (state.marks[debt.id + '@' + d]) { push(debt, 'debt', d, 0, true); continue; }
        if (left <= 0) continue;
        const pay = Math.min(left, debt.min + (target && target.id === debt.id ? state.extra : 0));
        left -= pay;
        push(debt, 'debt', d, pay, true);
      }
    }
    return out;
  }

  const KIND_RANK = o => (o.essential ? 0 : 1);
  const byUrgency = (a, b) => a.date.localeCompare(b.date) || KIND_RANK(a) - KIND_RANK(b) || b.amount - a.amount;

  // What to pay, sorted by urgency. Late essentials come before other late items.
  function agenda(state, today, horizon = 35) {
    const open = occurrences(state, addDays(today, horizon)).filter(o => !o.mark);
    const pay = open.filter(o => o.kind !== 'income');
    const late = pay.filter(o => o.date < today)
      .sort((a, b) => KIND_RANK(a) - KIND_RANK(b) || a.date.localeCompare(b.date));
    const week = addDays(today, 7);
    return {
      late,
      today: pay.filter(o => o.date === today).sort(byUrgency),
      week: pay.filter(o => o.date > today && o.date <= week).sort(byUrgency),
      later: pay.filter(o => o.date > week).sort(byUrgency),
      income: open.filter(o => o.kind === 'income').sort(byUrgency)
    };
  }

  const countsAsCash = t => t.src !== 'card' && t.cat !== 'Transfer';
  const looseMarks = state => Object.entries(state.marks).filter(([, m]) => !m.tx);

  function monthSummary(state, month, today) {
    const inMonth = d => d.slice(0, 7) === month;
    const tx = state.tx.filter(t => inMonth(t.date) && countsAsCash(t));
    const marks = looseMarks(state).filter(([, m]) => inMonth(m.date));
    const open = occurrences(state, monthEnd(month + '-01')).filter(o => !o.mark);
    // Anything still unpaid from earlier months belongs to the current month's bill.
    const due = open.filter(o => inMonth(o.date) || (month === today.slice(0, 7) && o.date < today && o.kind !== 'income'));
    return {
      received: sum(tx.filter(t => t.amount > 0), t => t.amount) + sum(marks.filter(([, m]) => m.income), ([, m]) => m.amount),
      spent: -sum(tx.filter(t => t.amount < 0), t => t.amount) + sum(marks.filter(([, m]) => !m.income), ([, m]) => m.amount),
      expected: sum(due.filter(o => o.kind === 'income'), o => o.amount),
      toPay: sum(due.filter(o => o.kind !== 'income'), o => o.amount)
    };
  }

  // Balance you gave (or a statement gave), plus everything recorded since.
  function balanceNow(state) {
    const b = state.balance;
    if (!b) return null;
    const since = t => t.date > b.date || (t.date === b.date && t.at > b.at && !t.imported);
    return b.amount + sum(state.tx.filter(t => t.src !== 'card' && since(t)), t => t.amount)
      + sum(looseMarks(state).filter(([, m]) => m.date >= b.date && m.at > b.at), ([, m]) => m.income ? m.amount : -m.amount);
  }

  // Is there enough until the next income? Late income is not counted until it arrives.
  function runway(state, today, horizon = 35) {
    const start = balanceNow(state);
    const a = agenda(state, today, horizon);
    const incomes = a.income.filter(o => o.date >= today);
    const next = incomes[0] || null;
    const pays = [...a.late, ...a.today, ...a.week, ...a.later];
    const end = next ? next.date : addDays(today, horizon + 1);
    const before = pays.filter(o => o.date < end || (next && next.date === today && o.date <= today));
    const due = sum(before, o => o.amount);
    const res = { balance: start, next, due, dueCount: before.length, days: next ? Math.max(1, daysBetween(today, next.date)) : horizon, free: null, short: null };
    if (start === null) return res;
    res.free = start - due;
    let run = start;
    const flow = [...pays.map(o => ({ d: o.date < today ? today : o.date, v: -o.amount, o })), ...incomes.map(o => ({ d: o.date, v: o.amount, o }))]
      .sort((x, y) => x.d.localeCompare(y.d) || y.v - x.v);
    for (const f of flow) { run += f.v; if (run < 0 && f.v < 0) { res.short = { date: f.d, amount: -run, name: f.o.name }; break; } }
    return res;
  }

  /* Payoff plan. Minimums first, extra to one target, freed payments roll over. */
  function payoff(debts, extra, strategy) {
    const d = debts.map(x => ({ id: x.id, name: x.name, balance: x.balance, apr: x.apr, min: x.min, done: null }));
    const pool = sum(d, x => x.min) + extra;
    const growing = d.filter(x => x.balance > 0 && Math.round(x.balance * x.apr / 1200) >= x.min)
      .map(x => ({ id: x.id, name: x.name, interest: Math.round(x.balance * x.apr / 1200), min: x.min }));
    const rows = []; let interest = 0;
    while (d.some(x => x.balance > 0)) {
      if (rows.length >= 600) return { never: true, growing, rows: [], interest: 0, months: null, done: {} };
      for (const x of d) if (x.balance > 0) { const i = Math.round(x.balance * x.apr / 1200); x.balance += i; interest += i; }
      let left = pool; const pay = {};
      for (const x of d) { const p = Math.min(x.min, x.balance); x.balance -= p; left -= p; pay[x.id] = p; }
      for (const x of orderDebts(d.filter(x => x.balance > 0), strategy)) { const p = Math.min(left, x.balance); x.balance -= p; left -= p; pay[x.id] += p; }
      const cleared = d.filter(x => x.balance === 0 && x.done === null).map(x => { x.done = rows.length + 1; return x.id; });
      rows.push({ pay, owed: sum(d, x => x.balance), cleared });
    }
    return { never: false, growing, rows, interest, months: rows.length, done: Object.fromEntries(d.map(x => [x.id, x.done])) };
  }

  /* Statement lines */
  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const NOISE = new Set(('card payment purchase pos debit credit direct dd so sepa transfer to from the ref visa mastercard contactless online www com ' +
    'compra pago tarjeta recibo con de del la el en adeudo domiciliacion transferencia carte paiement achat prelevement cb du le kartenzahlung lastschrift').split(' '));
  function payee(desc) {
    const words = plain(desc).replace(/[^a-z\u00c0-\uffff]+/g, ' ').trim().split(' ').filter(w => w.length > 1);
    const useful = words.filter(w => !NOISE.has(w));
    return (useful.length ? useful : words).slice(0, 3).join(' ');
  }

  const KEYWORDS = [
    ['Transfer', /\b(own account|between accounts|internal transfer|traspaso|savings transfer|card repayment|credit card payment|pago tarjeta credito)\b/],
    ['Income', /\b(salary|payroll|wages|nomina|salaire|gehalt|lohn|pension)\b/, 1],
    ['Housing', /\b(rent|mortgage|landlord|alquiler|hipoteca|loyer|miete|renta)\b/],
    ['Utilities', /\b(electric\w*|energy|water|gas|power|internet|broadband|fibra|telecom\w*|mobile|vodafone|orange|movistar|telefonica|telcel|o2|t mobile|verizon|luz|agua|strom|edf|iberdrola|endesa)\b/],
    ['Insurance', /\b(insurance|seguro\w*|assurance|versicherung|allianz|axa|mapfre)\b/],
    ['Debt payment', /\b(loan|prestamo|credito|kredit|pret|klarna|financing|instal?ments?)\b/],
    ['Subscriptions', /\b(netflix|spotify|disney|hbo|prime video|youtube|icloud|apple com bill|google one|gym|gimnasio|fitness)\b/],
    ['Groceries', /\b(super\w*|grocer\w*|market|mercado\w*|lidl|aldi|carrefour|tesco|sainsbury\w*|walmart|costco|kroger|mercadona|dia|eroski|soriana|oxxo|rewe|edeka|migros|coop|auchan|leclerc)\b/],
    ['Eating out', /\b(restaurant\w*|cafe\w*|coffee|bar|pizz\w*|burger\w*|mcdonald\w*|starbucks|uber eats|deliveroo|glovo|just eat|doordash|rappi|bakery|panaderia)\b/],
    ['Transport', /\b(uber|bolt|taxi|metro|train|rail|renfe|bus|transit|fuel|petrol|gasolin\w*|shell|repsol|bp|parking|lyft|sncf)\b/],
    ['Health', /\b(pharmac\w*|farmacia|dental|dentist\w*|doctor|clinic\w*|hospital|apotheke)\b/],
    ['Fees', /\b(fee|fees|commission|comision|overdraft|interest charge)\b/],
    ['Cash', /\b(atm|cash|cajero|withdrawal|retrait|geldautomat)\b/],
    ['Shopping', /\b(amazon|ebay|ikea|zara|h m|primark|decathlon|mercado libre|shein|zalando|el corte ingles)\b/]
  ];
  const CATEGORIES = ['Groceries', 'Eating out', 'Transport', 'Housing', 'Utilities', 'Insurance', 'Subscriptions', 'Shopping', 'Health', 'Debt payment', 'Cash', 'Fees', 'Income', 'Transfer', 'Other'];
  function categorise(desc, amount, rules) {
    const p = payee(desc);
    if (rules && rules[p]) return rules[p];
    const text = plain(desc).replace(/[^a-z0-9]+/g, ' ');
    for (const [cat, re, incomeOnly] of KEYWORDS) if ((!incomeOnly || amount > 0) && re.test(text)) return cat;
    return amount > 0 ? 'Income' : 'Other';
  }

  const nameMatches = (name, desc) => {
    const d = ' ' + plain(desc).replace(/[^a-z0-9]+/g, ' ') + ' ';
    return plain(name).replace(/[^a-z0-9]+/g, ' ').split(' ').some(w => w.length > 2 && !NOISE.has(w) && !['bill', 'loan', 'plan'].includes(w) && d.includes(' ' + w));
  };

  const txKey = t => [t.src === 'card' ? 'card' : 'bank', t.date, t.amount, plain(t.desc).replace(/\s+/g, ' ').trim()].join('|');

  // Compare statement lines with what is already saved. Changes nothing.
  function reviewImport(state, lines, src) {
    const have = {};
    for (const t of state.tx) if (t.imported) { const k = txKey(t); have[k] = (have[k] || 0) + 1; }
    const fresh = []; let duplicates = 0;
    for (const l of lines) {
      const k = txKey({ ...l, src });
      if (have[k] > 0) { have[k]--; duplicates++; continue; }
      fresh.push({ ...l, src, cat: categorise(l.desc, l.amount, state.rules), link: null, replaces: null });
    }
    if (src === 'card') {
      for (const l of fresh) if (l.amount > 0) l.cat = 'Transfer'; // paying the card, or a refund
      return { fresh, duplicates };
    }
    const usedManual = new Set();
    for (const l of fresh) {
      const m = state.tx.find(t => !t.imported && !usedManual.has(t.id) && t.amount === l.amount && Math.abs(daysBetween(t.date, l.date)) <= 3);
      if (m) { usedManual.add(m.id); l.replaces = m.id; l.cat = m.cat; }
    }
    if (!fresh.length) return { fresh, duplicates };
    const last = fresh.reduce((a, l) => l.date > a ? l.date : a, fresh[0].date);
    const open = occurrences(state, addDays(last, 10)).filter(o => !o.mark || !o.mark.tx);
    const pairs = [];
    fresh.forEach((l, i) => open.forEach(o => {
      if ((o.kind === 'income') !== (l.amount > 0)) return;
      const gap = Math.abs(daysBetween(o.date, l.date)), off = Math.abs(Math.abs(l.amount) - o.amount) / Math.max(1, o.amount);
      const named = nameMatches(o.name, l.desc);
      if (named && off <= .3 && gap <= 10) pairs.push({ i, o, score: gap });
      else if (off <= .001 && gap <= 4) pairs.push({ i, o, score: 100 + gap });
    }));
    const used = new Set();
    for (const p of pairs.sort((a, b) => a.score - b.score)) {
      if (fresh[p.i].link || used.has(p.o.id)) continue;
      used.add(p.o.id);
      Object.assign(fresh[p.i], { link: p.o.id, linkName: p.o.name, linkDate: p.o.date });
      if (p.o.kind === 'debt') fresh[p.i].cat = 'Debt payment';
    }
    return { fresh, duplicates };
  }

  function applyImport(state, review, balance, newId, now) {
    const s = structuredClone(state);
    for (const l of review.fresh) {
      const id = newId(); let at = now;
      if (l.replaces) {
        const old = s.tx.find(t => t.id === l.replaces);
        if (old) { at = old.at; s.tx = s.tx.filter(t => t !== old); if (old.link && s.marks[old.link]) { s.marks[old.link].tx = id; l.link = old.link; } }
      }
      s.tx.push({ id, date: l.date, desc: l.desc, amount: l.amount, cat: l.cat, src: l.src, link: l.link || null, imported: true, at });
      if (l.link) s.marks[l.link] = { date: l.date, amount: Math.abs(l.amount), income: l.amount > 0, tx: id, at: now };
    }
    if (balance && (!s.balance || balance.date >= s.balance.date)) s.balance = { ...balance, at: now };
    return s;
  }

  // Look for payments that repeat, so they can be added with one tap.
  function findRegulars(state, today) {
    const groups = {};
    for (const t of state.tx) if (countsAsCash(t) && !t.link) (groups[(t.amount > 0 ? '+' : '-') + payee(t.desc)] ||= []).push(t);
    const out = [];
    for (const [key, list] of Object.entries(groups)) {
      if (state.dismissed.includes(key) || list.length < 2 || key.length < 3) continue;
      const l = [...list].sort((a, b) => a.date.localeCompare(b.date));
      const gaps = l.slice(1).map((t, i) => daysBetween(l[i].date, t.date));
      const all = (lo, hi) => gaps.every(g => g >= lo && g <= hi);
      const freq = all(26, 35) ? 'monthly' : l.length > 2 && all(6, 8) ? 'weekly' : l.length > 2 && all(13, 15) ? 'biweekly' : null;
      if (!freq) continue;
      const amounts = l.map(t => Math.abs(t.amount)), last = l[l.length - 1];
      if (Math.max(...amounts) > Math.min(...amounts) * 1.25) continue;
      if (daysBetween(last.date, today) > 45) continue;
      const income = last.amount > 0;
      if (state.items.some(i => (i.kind === 'income') === income && nameMatches(i.name, last.desc)) || (!income && state.debts.some(d => nameMatches(d.name, last.desc)))) continue;
      const base = { start: last.date, freq };
      const start = datesFor(base, addDays(today, 60)).find(d => d > last.date);
      const name = payee(last.desc).replace(/^./, c => c.toUpperCase());
      out.push({ key, name, kind: income ? 'income' : 'bill', amount: Math.abs(last.amount), freq, start, seen: l.length, essential: ['Housing', 'Utilities', 'Insurance'].includes(last.cat), cat: last.cat });
    }
    return out.sort((a, b) => b.amount - a.amount);
  }

  return { addDays, addMonths, daysBetween, monthStart, monthEnd, datesFor, emptyState, debtBalance, liveDebts, orderDebts, occurrences, agenda, monthSummary, balanceNow, runway, payoff, payee, categorise, CATEGORIES, reviewImport, applyImport, findRegulars, countsAsCash };
});
