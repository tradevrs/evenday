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
    items: [], debts: [], tx: [], marks: {}, rules: {}, dismissed: [], savings: null, order: [], asks: []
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
  // A payment moved once keeps the id of its first date, so marks still find it.
  function occurrences(state, to) {
    return allOccurrences(state, addDays(to, 70)).filter(o => o.date <= to);
  }
  const movedTo = (x, d) => (x.moves && x.moves[d]) || d;
  function allOccurrences(state, to) {
    const out = [];
    const push = (item, kind, date, amount, essential) => {
      const id = item.id + '@' + date, mark = state.marks[id] || null;
      out.push({ id, itemId: item.id, name: item.name, kind, date: mark ? date : movedTo(item, date), essential, mark, match: item.match || null, level: item.level || null, check: item.check || null, amount: mark ? mark.amount : amount });
    };
    for (const it of state.items) {
      if (it.kind === 'budget') continue; // everyday spending has no due date
      let saved = it.saved || 0;
      for (const d of datesFor(it, to)) { push(it, it.kind, d, it.amount, !!it.essential); const o = out[out.length - 1]; if (saved && !o.mark) { o.saved = Math.min(saved, o.amount); saved = 0; } }
    }
    const target = orderDebts(liveDebts(state), state.strategy)[0];
    for (const debt of state.debts) {
      let left = debtBalance(state, debt);
      for (const d of datesFor({ start: debt.start, freq: 'monthly' }, to)) {
        if (state.marks[debt.id + '@' + d]) { push(debt, 'debt', d, 0, true); continue; }
        if (left <= 0) continue;
        const pay = Math.min(left, debt.min + (target && target.id === debt.id ? state.extra : 0));
        if (pay <= 0) continue; // nothing agreed yet
        left -= pay;
        push(debt, 'debt', d, pay, true);
      }
    }
    return out;
  }

  const KIND_RANK = o => (o.essential ? 0 : 1);
  // Payments already missed before today, as an amount someone typed in.
  function arrears(state, today) {
    const one = (x, kind, most) => ({ id: x.id + '@past', itemId: x.id, name: x.name, kind, date: today, essential: true, mark: null, past: true, match: x.match || null, level: x.level || null, amount: Math.min(x.behind || 0, most) });
    return [...state.debts.map(d => one(d, 'debt', debtBalance(state, d))), ...state.items.filter(i => i.kind === 'bill').map(i => one(i, 'bill', Infinity))].filter(o => o.amount > 0);
  }
  /* Order of importance. 1 is paid first. Unless someone chooses, late debts are 1, late bills 2, the rest 3. */
  const lateLevel = o => o.level || (o.kind === 'debt' ? 1 : 2);
  const placeOf = (state, id) => { const i = (state.order || []).indexOf(id); return i < 0 ? 1e6 : i; };
  function ranking(state, today) {
    const late = new Set([...arrears(state, today), ...occurrences(state, addDays(today, -1)).filter(o => !o.mark && o.kind !== 'income')].map(o => o.itemId));
    const live = new Set(liveDebts(state).map(d => d.id));
    return [...state.debts.filter(d => live.has(d.id)).map(d => ({ ...d, kind: 'debt', amount: d.min })), ...state.items.filter(i => i.kind === 'bill')]
      .map(x => ({ id: x.id, name: x.name, kind: x.kind, amount: x.amount, freq: x.freq || 'monthly', late: late.has(x.id), chosen: !!x.level, essential: x.kind === 'debt' || !!x.essential, level: x.level || (late.has(x.id) ? (x.kind === 'debt' ? 1 : 2) : 3) }))
      .sort((a, b) => a.level - b.level || placeOf(state, a.id) - placeOf(state, b.id) || b.late - a.late || KIND_RANK(a) - KIND_RANK(b) || b.amount - a.amount);
  }
  function setLevel(state, id, level) { const s = structuredClone(state); s.items.concat(s.debts).find(x => x.id === id).level = level; return s; }
  function moveUp(state, id, today) {
    const s = structuredClone(state), list = ranking(s, today), i = list.findIndex(x => x.id === id);
    if (i > 0 && list[i - 1].level === list[i].level) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; s.order = list.map(x => x.id); }
    return s;
  }
  const byUrgency = (a, b) => a.date.localeCompare(b.date) || (a.level || 3) - (b.level || 3) || KIND_RANK(a) - KIND_RANK(b) || b.amount - a.amount;

  // What to pay, sorted by urgency. Late essentials come before other late items.
  function agenda(state, today, horizon = 35) {
    const open = occurrences(state, addDays(today, horizon)).filter(o => !o.mark);
    const pay = open.filter(o => o.kind !== 'income');
    const late = [...arrears(state, today), ...pay.filter(o => o.date < today)]
      .sort((a, b) => lateLevel(a) - lateLevel(b) || placeOf(state, a.itemId) - placeOf(state, b.itemId) || KIND_RANK(a) - KIND_RANK(b) || a.date.localeCompare(b.date));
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
    // Old missed amounts are shown apart: they have no agreed date, and would hide what this month looks like.
    const pays = [...a.late, ...a.today, ...a.week, ...a.later].filter(o => !o.past), behind = sum(a.late.filter(o => o.past), o => o.amount);
    const end = next ? next.date : addDays(today, horizon + 1);
    const before = pays.filter(o => o.date < end || (next && next.date === today && o.date <= today));
    const net = o => o.amount - (o.saved || 0); // the rest is already in savings
    const due = sum(before, net), aside = sum(pots(state, today), p => p.now);
    const days = next ? Math.max(1, daysBetween(today, next.date)) : horizon, everyday = Math.round(sum(state.items.filter(i => i.kind === 'budget'), i => perMonth(i)) * 12 / 365 * days);
    const res = { balance: start, next, due, aside, behind, everyday, dueCount: before.length, days, free: null, short: null };
    if (start === null) return res;
    res.free = start - due - aside - everyday;
    let run = start;
    const flow = [...pays.map(o => ({ d: o.date < today ? today : o.date, v: -net(o), o })), ...incomes.map(o => ({ d: o.date, v: o.amount, o }))]
      .sort((x, y) => x.d.localeCompare(y.d) || y.v - x.v);
    for (const f of flow) { run += f.v; if (run < 0 && f.v < 0) { res.short = { date: f.d, amount: -run, name: f.o.name }; break; } }
    return res;
  }

  const byId = (s, id) => s.items.concat(s.debts).find(x => x.id === id);
  // The next payment that isn't paid yet, late ones first.
  const nextOpen = (state, id, today) => occurrences(state, addMonths(today, 13)).filter(o => o.itemId === id && !o.mark && o.amount > 0).sort((a, b) => a.date.localeCompare(b.date)).find(o => o.date >= today) || null;
  // Move one payment, or that one and all later ones. Anything missed before it is kept as an amount behind.
  function moveDue(state, o, date, all) {
    const s = structuredClone(state), x = byId(s, o.itemId), first = o.id.split('@')[1];
    x.check = x.check === 'date' ? null : x.check || null;
    if (!all) { x.moves = { ...(x.moves || {}), [first]: date }; if (date === first) delete x.moves[first]; return s; }
    if (o.kind !== 'income') x.behind = (x.behind || 0) + sum(allOccurrences(state, first).filter(p => p.itemId === x.id && !p.mark && p.id.split('@')[1] < first), p => p.amount);
    x.start = date; x.moves = {};
    return s;
  }

  /* Payment plans. Nothing counts as due until the other side has agreed. */
  function planEnd(balance, apr, monthly, start) {
    let left = balance, n = 0, interest = 0;
    while (left > 0 && n < 600) { const i = Math.round(left * apr / 1200); interest += i; left += i; left -= Math.min(left, monthly); n++; }
    return left > 0 ? null : { payments: n, interest, last: addMonths(start, n - 1) };
  }
  function setPlan(state, id, plan, newId, today, now) {
    const s = structuredClone(state); let d = s.debts.find(d => d.id === id);
    if (!d) { // missed payments on a regular bill become a debt of their own
      const i = s.items.find(i => i.id === id);
      d = { id: newId(), name: i.name + ', missed payments', balance: i.behind, behind: i.behind, apr: 0, min: 0, level: i.level || null, start: plan.start, balanceDate: today, balanceAt: now };
      i.behind = 0; s.debts.push(d);
    }
    if (plan.agreed) { Object.assign(d, { min: plan.monthly, start: plan.start, moves: {}, behind: 0, offer: null, agreed: today }); }
    else d.offer = { monthly: plan.monthly, start: plan.start };
    return s;
  }

  /* Saving up for bills that don't come every month */
  const savesUp = i => i.kind === 'bill' && ['yearly', 'quarterly', 'once'].includes(i.freq) && i.aside !== false;
  function pots(state, today) {
    const month = today.slice(0, 7), out = [];
    for (const i of state.items.filter(savesUp)) {
      const date = datesFor(i, addMonths(today, i.freq === 'once' ? 120 : 13)).filter(d => !state.marks[i.id + '@' + d]).map(d => movedTo(i, d)).find(d => d >= today);
      if (!date) continue;
      const saved = i.saved || 0, put = i.put && i.put.month === month ? i.put.amount : 0;
      const months = Math.max(1, (+date.slice(0, 4) - +today.slice(0, 4)) * 12 + +date.slice(5, 7) - +today.slice(5, 7));
      const need = Math.max(0, i.amount - (saved - put)), monthly = Math.min(need, Math.ceil(need / months / 100) * 100);
      out.push({ id: i.id, name: i.name, date, amount: i.amount, saved, months, monthly, now: Math.max(0, Math.min(monthly - put, i.amount - saved)) });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  const allocated = state => sum(state.items, i => i.saved || 0);
  function putAside(state, id, amount, today, newId, now) {
    const s = structuredClone(state), i = s.items.find(x => x.id === id), month = today.slice(0, 7);
    s.savings = { amount: (s.savings ? s.savings.amount : allocated(s)) + amount, date: today };
    i.saved = (i.saved || 0) + amount;
    i.put = { month, amount: (i.put && i.put.month === month ? i.put.amount : 0) + amount };
    s.tx.push({ id: newId(), date: today, desc: 'To savings · ' + i.name, amount: -amount, cat: 'Transfer', src: 'bank', link: null, at: now });
    return s;
  }
  // Takes what was saved for a bill out of savings when that bill is paid. Changes `s`.
  function usePot(s, id, amount) {
    const i = s.items.find(x => x.id === id), used = i ? Math.min(i.saved || 0, amount) : 0;
    if (used) { i.saved -= used; if (s.savings) s.savings.amount -= used; }
    return used;
  }
  function pay(state, o, amount, today, newId, now) {
    const s = structuredClone(state);
    if (o.past) {
      const x = s.debts.concat(s.items).find(x => x.id === o.itemId); x.behind = Math.max(0, (x.behind || 0) - amount);
      s.marks[`${o.itemId}@past-${now}`] = { date: today, amount, income: false, tx: null, at: now };
      return s;
    }
    const m = s.marks[o.id] = { date: today, amount, income: o.kind === 'income', tx: null, at: now }, used = o.kind === 'bill' ? usePot(s, o.itemId, amount) : 0;
    if (used) { m.pot = used; m.potTx = newId(); s.tx.push({ id: m.potTx, date: today, desc: 'From savings · ' + o.name, amount: used, cat: 'Transfer', src: 'bank', link: null, at: now }); }
    return s;
  }
  function unpay(state, id) {
    const s = structuredClone(state), m = s.marks[id]; if (!m) return s;
    const t = m.tx && s.tx.find(t => t.id === m.tx); if (t) t.link = null;
    if (m.pot) { const i = s.items.find(x => id.startsWith(x.id + '@')); if (i) i.saved = (i.saved || 0) + m.pot; if (s.savings) s.savings.amount += m.pot; s.tx = s.tx.filter(t => t.id !== m.potTx); }
    delete s.marks[id]; return s;
  }

  // What something costs or brings in per month on average.
  const PER_MONTH = { monthly: 1, weekly: 52 / 12, biweekly: 26 / 12, quarterly: 1 / 3, yearly: 1 / 12, once: 0 };
  const perMonth = i => i.amount * (PER_MONTH[i.freq] ?? 1);
  function plan(state) {
    const of = k => state.items.filter(i => i.kind === k), total = l => Math.round(sum(l, perMonth)), debts = liveDebts(state);
    const p = { income: of('income'), bills: of('bill'), everyday: of('budget'), debts };
    Object.assign(p, { in: total(p.income), billsOut: total(p.bills), everydayOut: total(p.everyday), debtsOut: sum(debts, d => Math.min(d.min, d.balance)), owed: sum(debts, d => d.balance), missed: sum(p.bills, i => i.behind || 0) });
    p.out = p.billsOut + p.everydayOut + p.debtsOut; p.left = p.in - p.out;
    return p;
  }

  /* Payoff plan. Minimums first, extra to one target, freed payments roll over. */
  function payoff(debts, extra, strategy) {
    const d = debts.map(x => ({ id: x.id, name: x.name, balance: x.balance, apr: x.apr, min: x.min, done: null }));
    const pool = sum(d, x => x.min) + extra;
    const growing = d.filter(x => x.balance > 0 && x.apr > 0 && Math.round(x.balance * x.apr / 1200) >= x.min)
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
    'compra pago tarjeta recibo con de del la el en adeudo domiciliacion transferencia carte paiement achat prelevement cb du le kartenzahlung lastschrift mej mevr dhr mme').split(' '));
  function payee(desc) {
    // Anything after ' · ' is the message sent with a payment, which changes from month to month.
    const words = plain(desc.split(' · ')[0]).replace(/[^a-z\u00c0-\uffff]+/g, ' ').trim().split(' ').filter(w => w.length > 1);
    const useful = words.filter(w => !NOISE.has(w));
    return (useful.length ? useful : words).slice(0, 3).join(' ');
  }

  const KEYWORDS = [
    ['Transfer', /\b(own account|between accounts|internal transfer|traspaso|savings transfer|card repayment|credit card payment|pago tarjeta credito)\b/],
    ['Income', /\b(salary|payroll|wages|nomina|salaire|gehalt|lohn|pension)\b/, 1],
    ['Housing', /\b(rent|mortgage|landlord|alquiler|hipoteca|loyer|miete|renta|huur)\b/],
    ['Utilities', /\b(electric\w*|energy|water|gas|power|internet|broadband|fibra|telecom\w*|mobile|vodafone|orange|movistar|telefonica|telcel|o2|t mobile|verizon|luz|agua|strom|edf|iberdrola|endesa|engie|luminus|proximus|telenet|fluvius|eneco|ivarem)\b/],
    ['Insurance', /\b(insurance|seguro\w*|assurance|versicherung|allianz|axa|mapfre)\b/],
    ['Debt payment', /\b(loan|prestamo|credito|kredit|pret|klarna|financing|instal?ments?)\b/],
    ['Subscriptions', /\b(netflix|spotify|disney|hbo|prime video|youtube|icloud|apple com bill|google one|gym|gimnasio|fitness)\b/],
    ['Groceries', /\b(super\w*|grocer\w*|market|mercado\w*|lidl|aldi|carrefour|tesco|sainsbury\w*|walmart|costco|kroger|mercadona|dia|eroski|soriana|oxxo|rewe|edeka|migros|coop|auchan|leclerc|albert heijn|colruyt|delhaize|crf|markt)\b/],
    ['Eating out', /\b(restaurant\w*|cafe\w*|coffee|bar|pizz\w*|burger\w*|mcdonald\w*|starbucks|uber eats|deliveroo|glovo|just eat|doordash|rappi|bakery|panaderia)\b/],
    ['Transport', /\b(uber|bolt|taxi|metro|train|rail|renfe|bus|transit|fuel|petrol|gasolin\w*|shell|repsol|bp|parking|lyft|sncf|tinq|q8|esso|dats|totalenergies|nmbs|sncb|de lijn)\b/],
    ['Health', /\b(pharmac\w*|farmacia|\w*dental|dentist\w*|doctor|clinic\w*|hospital|apotheke)\b/],
    ['Fees', /\b(fee|fees|commission|comision|overdraft|interest charge)\b/],
    ['Cash', /\b(atm|cash|cajero|withdrawal|retrait|geldautomat)\b/],
    ['Shopping', /\b(amazon|ebay|ikea|zara|h m|primark|decathlon|mercado libre|shein|zalando|el corte ingles|bol com|action)\b/]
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
      fresh.push({ ...l, src, cat: (state.rules || {})[payee(l.desc)] || l.hint || categorise(l.desc, l.amount, state.rules), link: null, replaces: null });
      const added = fresh[fresh.length - 1]; if (added.cat === 'Other' && l.weak) added.cat = l.weak;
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
    for (const [id, m] of looseMarks(state)) if (id.includes('@past-')) { const x = state.debts.concat(state.items).find(x => id.startsWith(x.id + '@')); if (x) open.push({ id, name: x.name, match: x.match || null, kind: state.debts.includes(x) ? 'debt' : 'bill', date: m.date, amount: m.amount, mark: m }); }
    const pairs = [];
    fresh.forEach((l, i) => open.forEach(o => {
      if ((o.kind === 'income') !== (l.amount > 0)) return;
      const gap = Math.abs(daysBetween(o.date, l.date)), off = Math.abs(Math.abs(l.amount) - o.amount) / Math.max(1, o.amount);
      const known = !!o.match && o.match === payee(l.desc), named = known || nameMatches(o.name, l.desc);
      if (named && off <= (known ? .6 : .3) && gap <= 10) pairs.push({ i, o, score: gap });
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
      if (l.link) {
        const was = s.marks[l.link], m = s.marks[l.link] = { date: l.date, amount: Math.abs(l.amount), income: l.amount > 0, tx: id, at: now };
        if (was && was.pot) Object.assign(m, { pot: was.pot, potTx: was.potTx || null });
        else if (!was && l.amount < 0) { const used = usePot(s, l.link.split('@')[0], m.amount); if (used) Object.assign(m, { pot: used, potTx: null }); }
      }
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
      if (state.items.some(i => (i.kind === 'income') === income && (i.match === payee(last.desc) || nameMatches(i.name, last.desc))) || (!income && state.debts.some(d => nameMatches(d.name, last.desc)))) continue;
      const base = { start: last.date, freq };
      const start = datesFor(base, addDays(today, 60)).find(d => d > last.date);
      const name = payee(last.desc).replace(/^./, c => c.toUpperCase());
      out.push({ key, name, kind: income ? 'income' : 'bill', amount: Math.abs(last.amount), freq, start, seen: l.length, essential: ['Housing', 'Utilities', 'Insurance'].includes(last.cat), cat: last.cat });
    }
    return out.sort((a, b) => b.amount - a.amount);
  }

  /* Sorting imported payments. The person decides what repeats; this only groups and orders them. */
  const SHOPS = ['Groceries', 'Eating out', 'Transport', 'Shopping', 'Cash', 'Fees'];
  const sortKey = t => (t.amount > 0 ? '+' : '-') + payee(t.desc);
  const nextDate = (last, freq, today) => datesFor({ start: last, freq }, addMonths(today, 13)).find(d => d > last && d >= today);
  function groupOf(list, key) {
    const l = [...list].sort((a, b) => a.date.localeCompare(b.date)), last = l[l.length - 1], income = last.amount > 0;
    const gaps = l.slice(1).map((t, i) => daysBetween(l[i].date, t.date)), all = (lo, hi) => gaps.length > 1 && gaps.every(g => g >= lo && g <= hi);
    const [name, note = ''] = last.desc.split(' · ');
    return { key, payee: key.slice(1), name, note, kind: income ? 'income' : 'bill', list: l, last: last.date, amount: Math.abs(last.amount), cat: last.cat, freq: all(6, 8) ? 'weekly' : all(13, 15) ? 'biweekly' : 'monthly', shop: !income && SHOPS.includes(last.cat) };
  }
  function toSort(state) {
    const groups = {};
    for (const t of state.tx) if (t.imported && countsAsCash(t) && !t.link) (groups[sortKey(t)] ||= []).push(t);
    return Object.entries(groups).map(([k, l]) => groupOf(l, k)).filter(g => !state.dismissed.includes(g.key)
      && !state.items.some(i => (i.kind === 'income') === (g.kind === 'income') && (i.match === g.payee || nameMatches(i.name, g.name)))
      && !(g.kind === 'bill' && state.debts.some(d => nameMatches(d.name, g.name))))
      .sort((a, b) => a.shop - b.shop || (a.kind === 'income') - (b.kind === 'income') || b.amount - a.amount);
  }
  const groupFor = (state, tx) => groupOf(state.tx.filter(t => t.src !== 'card' && sortKey(t) === sortKey(tx)), sortKey(tx));
  // choices: [{ group, choice: 'once' | 'own' | 'repeat', name, amount, freq, start }]
  function applySort(state, choices, newId) {
    const s = structuredClone(state);
    for (const c of choices) {
      const g = c.group;
      s.dismissed = s.dismissed.filter(k => k !== g.key);
      if (c.choice === 'once') s.dismissed.push(g.key);
      else if (c.choice === 'own') { s.rules[g.payee] = 'Transfer'; for (const t of s.tx) if (!t.link && payee(t.desc) === g.payee) t.cat = 'Transfer'; }
      else {
        const v = { name: c.name, amount: c.amount, freq: c.freq, start: c.start, kind: g.kind, match: g.payee }, old = s.items.find(i => i.match === g.payee && i.kind === g.kind);
        if (old) Object.assign(old, v); else s.items.push({ id: newId(), ...v, essential: ['Housing', 'Utilities', 'Insurance'].includes(g.cat) });
      }
    }
    return s;
  }

  return { nextOpen, moveDue, planEnd, setPlan, plan, perMonth, arrears, ranking, setLevel, moveUp, lateLevel, pots, savesUp, allocated, putAside, pay, unpay, toSort, groupFor, applySort, nextDate, addDays, addMonths, daysBetween, monthStart, monthEnd, datesFor, emptyState, debtBalance, liveDebts, orderDebts, occurrences, agenda, monthSummary, balanceNow, runway, payoff, payee, categorise, CATEGORIES, reviewImport, applyImport, findRegulars, countsAsCash };
});
