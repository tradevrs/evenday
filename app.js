/* Evenday screens. Figures stay in this browser unless config.js is filled in and you sign in. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s), app = $('#app'), sheet = $('#sheet');
  const KEY = 'evenday:v1', DEMO = 'evenday:demo';
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let today = localDay();

  /* Storage in this browser. When signed in, saving goes through `account` instead. */
  const store = {
    load: k => { try { const s = JSON.parse(localStorage.getItem(k)); return s && s.version === 1 ? { ...Core.emptyState(), ...s } : null; } catch { return null; } },
    save: (k, s) => localStorage.setItem(k, JSON.stringify(s)),
    clear: k => localStorage.removeItem(k)
  };
  let demo = !!store.load(DEMO), S = demo ? store.load(DEMO) : store.load(KEY);
  const LOOKS = { tide: ['Tide', '#cfe4e7', '#2c6e7a', '#f6c795'], sage: ['Sage', '#d5e5d2', '#44704f', '#f3cf8d'], heather: ['Heather', '#dfd8ec', '#67578a', '#f5c3ae'] };
  const DESK = { tide: '#edf4f5', sage: '#f0f5ef', heather: '#f4f2f8' };
  let look; try { look = localStorage.getItem('evenday:look'); } catch { /* storage blocked */ } if (!LOOKS[look]) look = 'tide';
  const wear = l => { look = l; document.documentElement.dataset.look = l; $('meta[name=theme-color]').content = DESK[l]; }; wear(look);
  let tab = 'now', month = today.slice(0, 7), day = null, money = 'plan', extraTry = null, stratTry = null, draft = null, before = null;
  // Account sync. `phase` stays 'off' while config.js is empty.
  const flag = { get: k => { try { return localStorage.getItem(k) === '1'; } catch { return false; } }, set: (k, v) => { try { v ? localStorage.setItem(k, '1') : localStorage.removeItem(k); } catch { /* storage blocked */ } } };
  const A = { phase: 'off', cloud: null, user: null, live: false, status: { pending: false, offline: false } };

  /* Words and numbers */
  const cash = (c, o = {}) => {
    const v = c / 100, f = { minimumFractionDigits: o.round || c % 100 === 0 ? 0 : 2, maximumFractionDigits: o.round ? 0 : 2 };
    try { return new Intl.NumberFormat(undefined, S && S.currency ? { ...f, style: 'currency', currency: S.currency, currencyDisplay: 'narrowSymbol' } : f).format(v); }
    catch { return new Intl.NumberFormat(undefined, f).format(v); }
  };
  const dt = (d, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(new Date(d + 'T00:00:00Z'));
  const shortDate = d => dt(d, { weekday: 'short', day: 'numeric', month: 'short' }), monthName = m => dt(m + '-01', { month: 'long', year: 'numeric' });
  const whole = c => Math.floor(c / 100) * 100; // never round spending money up
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const FREQ = { monthly: 'Every month', weekly: 'Every week', biweekly: 'Every two weeks', quarterly: 'Every three months', yearly: 'Every year', once: 'Just once' };
  const readMoney = s => { const v = Statement.parseAmount(s, Statement.decimalMark([s])); return v === null ? null : v; };
  const plainMoney = c => c == null ? '' : (c / 100).toFixed(c % 100 ? 2 : 0);

  const LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 35a18 18 0 0 1 36 0z" fill="var(--sun)" stroke="var(--sun)" stroke-width="3" stroke-linejoin="round"/><rect x="6" y="42" width="52" height="8" rx="4" fill="var(--brand)"/></svg>';
  const PLUS = '<svg width="26" height="26" viewBox="0 0 26 26" stroke="#fff" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M13 4v18M4 13h18"/></svg>';

  function commit(next, message, undo = true) {
    const old = S;
    if (!persist(old, next)) return false;
    S = next; before = undo ? Sync.changes(next, old) : null; render(); if (message) toast(message, undo); return true;
  }
  function persist(old, next) {
    if (A.live && !demo) { A.cloud.write(Sync.changes(old, next)); return true; }
    try { store.save(demo ? DEMO : KEY, next); return true; }
    catch { toast('Not saved: this browser is out of space or blocks storage.'); return false; }
  }
  const edit = f => { const s = structuredClone(S); f(s); return s; };
  let toastTimer;
  function toast(text, undo) {
    $('#toast').innerHTML = `<div><span>${esc(text)}</span>${undo && before ? '<button data-act="undo">Undo</button>' : ''}</div>`;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').innerHTML = ''; }, 7000);
  }

  /* Pieces */
  function whenLabel(o) {
    if (o.past) return '<span class="when lt">Behind</span>';
    const g = Core.daysBetween(today, o.date);
    if (g < 0) return `<span class="when lt">${o.kind === 'income' ? 'Expected ' + plural(-g, 'day') + ' ago' : plural(-g, 'day') + ' late'}</span>`;
    if (o.check) return '<span class="when"><mark>Date to check</mark></span>';
    const t = g === 0 ? 'Today' : g === 1 ? 'Tomorrow' : shortDate(o.date);
    return `<span class="when">${g <= 7 && o.kind !== 'income' ? `<mark>${t}</mark>` : t}</span>`;
  }
  const dueRow = (o, num) => `<div class="row">${num ? `<span class="num">${num}</span>` : ''}<button class="what" data-act="${o.mark ? 'open' : 'due'}" data-id="${o.mark ? o.itemId : o.id}"><b>${esc(o.name)}</b>${o.mark ? `<span class="when">${o.kind === 'income' ? 'Arrived' : 'Paid'} ${shortDate(o.mark.date)}</span>` : whenLabel(o)}</button>
    <span class="amt n ${o.kind === 'income' ? 'in' : ''}">${o.kind === 'income' ? '+' : ''}${cash(o.amount)}${o.saved ? `<small class="soft">${cash(o.saved)} saved</small>` : ''}</span>
    <button class="tick ${o.mark ? 'done' : ''}" data-act="${o.mark ? 'unpay' : 'pay'}" data-id="${o.id}" aria-label="${o.mark ? 'Undo' : o.kind === 'income' ? 'Mark as arrived' : 'Mark as paid'}: ${esc(o.name)}">${o.mark ? 'Undo' : o.kind === 'income' ? 'Got it' : 'Mark paid'}</button></div>`;
  const group = (title, list) => list.length ? `<section><h2>${title}<span class="n">${cash(list.reduce((t, o) => t + o.amount, 0))}</span></h2>${list.map(o => dueRow(o)).join('')}</section>` : '';
  const txRow = t => `<div class="row"><button class="what" data-act="tx" data-id="${t.id}"><b>${esc(t.desc)}</b><span class="when">${shortDate(t.date)}, ${esc(t.cat)}${t.src === 'card' ? ', on card' : ''}</span></button><span class="amt n ${t.amount > 0 ? 'in' : ''}">${t.amount > 0 ? '+' : '−'}${cash(Math.abs(t.amount))}</span></div>`;
  const flow = m => `<div class="flow"><div><small>In</small><b class="n">${cash(m.received, { round: 1 })}</b><small>${m.expected ? cash(m.expected, { round: 1 }) + ' to come' : 'nothing more due'}</small></div>
    <div><small>Out</small><b class="n">${cash(m.spent, { round: 1 })}</b><small>so far</small></div><div><small>Still to pay</small><b class="n">${cash(m.toPay, { round: 1 })}</b><small>this month</small></div></div>`;

  function nowView() {
    const r = Core.runway(S, today), a = Core.agenda(S, today), unsorted = Core.toSort(S).length, suggestions = unsorted ? [] : Core.findRegulars(S, today);
    const until = r.next ? (r.next.date === today ? 'before today’s income' : `until ${esc(r.next.name)}, ${shortDate(r.next.date)}`) : 'for the next five weeks';
    const pots = Core.pots(S, today).filter(p => p.now), first = payFirst(a.late, r.balance), setup = setupCard();
    const daily = r.free > 0 ? ` That’s about ${cash(whole(r.free / r.days), { round: 1 })} a day for ${plural(r.days, 'day')}.` : '';
    const hero = r.balance === null
      ? `<div class="hero"><div class="soft">To pay ${until}</div><div class="big n">${cash(r.due, { round: 1 })}</div><p class="soft">Add your bank balance to see what’s left after this.</p><button class="btn fill" data-act="balance">Add balance</button></div>`
      : `<div class="hero"><div class="soft">${r.free < 0 ? "Not enough" : "Free to spend"} ${until}</div><div class="big n">${cash(whole(r.free), { round: 1 })}</div>
        <div class="soft">${r.dueCount ? `After ${plural(r.dueCount, 'payment')} of ${cash(r.due)}${r.aside ? ` and ${cash(r.aside)} to put aside` : ''}.${r.everyday ? ` ${cash(r.everyday, { round: 1 })} is kept for everyday spending.` : ''}` : (S.debts.length || S.items.some(i => i.kind === 'bill') ? 'Nothing to pay before then.' : 'No bills added yet, so this is your whole balance.')}${daily}${r.behind ? ` The ${cash(r.behind)} you’re behind on isn’t taken off.` : ''}</div><button data-act="balance">Balance now ${cash(r.balance)}${Core.daysBetween(S.balance.date, today) > 2 ? `, worked out from ${shortDate(S.balance.date)}` : ''}</button></div>`;
    const nothing = !S.items.length && !S.debts.length;
    return hero + (r.short ? `<div class="alert" role="alert"><b>${cash(r.short.amount)} short on ${shortDate(r.short.date)}</b><br>${esc(r.short.name)} is the payment that runs over. Money that hasn’t arrived on time isn’t counted.</div>` : '')
      + flow(Core.monthSummary(S, today.slice(0, 7), today))
      + first + asksCard(false) + setup
      + (unsorted && !setup ? `<section><h2>Which payments repeat?</h2><p class="soft">${plural(unsorted, 'name')} from your statements still to sort. Regular ones then show up here before they’re due.</p><button class="btn alt" data-act="sort" style="margin:12px 0 10px">Sort them</button></section>` : '')
      + (suggestions.length ? `<section><h2>Looks regular</h2>${suggestions.slice(0, 6).map((s, i) => `<div class="row"><div class="what"><b>${esc(s.name)}</b><span class="when">${FREQ[s.freq]}, seen ${s.seen} times</span><br><button class="when" data-act="dismiss" data-i="${i}" style="min-height:36px;text-decoration:underline">Not regular</button></div><span class="amt n ${s.kind === 'income' ? 'in' : ''}">${s.kind === 'income' ? '+' : ''}${cash(s.amount)}</span><button class="tick" data-act="accept" data-i="${i}" aria-label="Add ${esc(s.name)} as regular">Add</button></div>`).join('')}</section>` : '')
      + group('Today', a.today) + group('Next 7 days', a.week)
      + (pots.length ? `<section><h2>Put aside this month<span class="n">${cash(pots.reduce((t, p) => t + p.now, 0))}</span></h2>${pots.map(p => `<div class="row"><button class="what" data-act="open" data-id="${p.id}"><b>${esc(p.name)}</b><span class="when">${cash(p.amount)} due ${dt(p.date, { day: 'numeric', month: 'short', year: 'numeric' })}</span></button><span class="amt n">${cash(p.now)}</span><button class="tick" data-act="aside" data-id="${p.id}" aria-label="Put money aside for ${esc(p.name)}">Put aside</button></div>`).join('')}</section>` : '') + group('Later', a.later)
      + (a.income.length ? `<section><h2>Coming in</h2>${a.income.map(o => dueRow(o)).join('')}</section>` : '')
      + (nothing && !suggestions.length && !unsorted && !setup ? '<section><h2>Nothing planned yet</h2><p class="empty">Add rent, bills, debts and your income, or import a statement and Evenday will look for them.</p><button class="btn" data-act="add">Add something</button></section>' : '');
  }

  // Everything late, in the order chosen. The balance line is plain addition, down the list.
  function payFirst(late, balance) {
    if (!late.length) return '';
    let left = balance ?? 0, covers = 0; for (const o of late) { const need = o.amount - (o.saved || 0); if (need > left) break; left -= need; covers++; }
    return `<section><h2>Pay first<span class="n">${cash(late.reduce((t, o) => t + o.amount, 0))}</span></h2>${balance === null ? '' : `<p class="soft small" style="padding-bottom:10px">${covers === late.length ? 'Your balance covers all of these.' : covers ? `Your balance covers the first ${covers === 1 ? 'one' : covers} in this order.` : 'Your balance doesn’t cover the first one in full.'}</p>`}
      ${late.map((o, i) => dueRow(o, i + 1)).join('')}<button class="btn alt" data-act="order" style="margin:8px 0 10px">Change the order</button></section>`;
  }
  function setupCard() {
    if (demo || S.dismissed.includes('setup')) return '';
    const steps = [['Import a bank statement', S.tx.some(t => t.imported), 'import'], ['Say which payments repeat', S.tx.some(t => t.imported) && !Core.toSort(S).length, 'sort'], ['Add debts, and what you’re behind on', S.debts.length > 0, 'new', 'debt'],
      ['Add yearly bills, such as car tax and insurance', S.items.some(i => i.freq === 'yearly' && i.kind === 'bill'), 'new', 'yearly'], ['Add your savings balance', !!S.savings, 'savings'], ['Choose what gets paid first', S.order.length > 0 || S.items.concat(S.debts).some(x => x.level), 'order']];
    const done = steps.filter(s => s[1]).length; if (done === steps.length) return '';
    return `<section><h2>Set up Evenday<span class="n">${done} of ${steps.length}</span></h2>${steps.map(([t, ok, act, k]) => `<button class="stepline" data-act="${act}" ${k ? `data-k="${k}"` : ''}><i class="${ok ? 'ok' : ''}" aria-hidden="true">${ok ? '✓' : ''}</i><span>${t}${ok ? '<span class="sr">, done</span>' : ''}</span></button>`).join('')}<button class="stepline soft" data-act="hide-setup">Hide this list</button></section>`;
  }
  /* Questions left for the person, kept with their figures: { id, q, hint, a, act, ref } */
  function asksCard(full) {
    const open = S.asks.filter(k => !k.a), done = S.asks.filter(k => k.a); if (!open.length && !(full && done.length)) return '';
    const line = k => `<button class="stepline" data-act="ask" data-id="${k.id}"><i class="${k.a ? 'ok' : ''}" aria-hidden="true">${k.a ? '✓' : ''}</i><span>${esc(k.q)}${k.a ? `<br><small class="soft">${esc(k.a)}</small>` : ''}</span></button>`;
    return `<section><h2>Questions for you<span class="n">${open.length ? `${open.length} left` : 'All answered'}</span></h2>${full ? open.map(line).join('') : `<p class="soft">Short answers are fine. Skip any you don’t know yet.</p><button class="btn alt" data-act="asks" style="margin:12px 0 10px">Answer them</button>`}
      ${full && done.length ? `<details><summary>Answered (${done.length})</summary>${done.map(line).join('')}</details>` : ''}</section>`;
  }
  function askSheet(id) {
    const k = S.asks.find(k => k.id === id); if (!k) return;
    draft = { form: 'ask', id }; const left = S.asks.filter(x => !x.a && x.id !== id).length;
    open('Your answer', `<p style="font-weight:600">${esc(k.q)}</p>${k.hint ? `<p class="soft" style="margin-top:6px">${esc(k.hint)}</p>` : ''}<label>Answer<textarea id="f-text" rows="3" maxlength="600">${esc(k.a || '')}</textarea></label>${ERR}<button class="btn" data-act="save">${left ? 'Save and go to the next' : 'Save'}</button>${k.act ? `<button class="btn alt" data-act="${esc(k.act)}" data-id="${esc(k.ref || '')}">Fill it in directly instead</button>` : ''}${left ? '<button class="btn alt" data-act="ask-skip">Skip for now</button>' : ''}`);
  }
  // The next open question after this one, going round once.
  function nextAsk(id) { const i = S.asks.findIndex(k => k.id === id), l = [...S.asks.slice(i + 1), ...S.asks.slice(0, i)].find(k => !k.a); l ? askSheet(l.id) : close(); }
  function savingsView() {
    const pots = Core.pots(S, today), given = Core.allocated(S), total = S.savings ? S.savings.amount : null, free = total === null ? null : total - given;
    return `<div class="hero"><div class="soft">In savings</div><div class="big n">${total === null ? '–' : cash(total, { round: 1 })}</div><div class="soft">${total === null ? 'Add your savings balance, then see what each part of it is for.' : free < 0 ? `${cash(-free)} more is set aside below than is in the account.` : `${cash(given)} is set aside below. ${cash(free)} isn’t for anything yet.`}</div><button data-act="savings">${total === null ? 'Add savings balance' : 'Update balance'}</button></div>
      <section><h2>What it’s for</h2>${pots.map(p => `<div class="pot"><button class="what" data-act="open" data-id="${p.id}"><span class="line"><b>${esc(p.name)}</b><b class="n">${cash(p.saved)} of ${cash(p.amount)}</b></span><span class="track"><i style="width:${Math.min(100, p.saved / p.amount * 100).toFixed(1)}%"></i></span><span class="when">Due ${dt(p.date, { day: 'numeric', month: 'short', year: 'numeric' })}. ${p.saved >= p.amount ? 'All saved.' : `${cash(p.monthly)} a month from now gets you there${p.now ? '' : ', and this month is done'}.`}</span></button>${p.saved >= p.amount ? '' : `<button class="tick" data-act="aside" data-id="${p.id}" aria-label="Put money aside for ${esc(p.name)}">Put aside</button>`}</div>`).join('') || '<p class="empty">Add bills that come once a year or every few months, such as car insurance and taxes. Evenday works out how much to put aside each month.</p>'}
      <button class="btn alt" data-act="new" data-k="yearly" style="margin:10px 0">Add a yearly bill</button></section>`;
  }

  function monthView() {
    const first = month + '-01', end = Core.monthEnd(first), all = Core.occurrences(S, end).filter(o => o.date >= first);
    const by = {}; for (const o of all) (by[o.date] ||= []).push(o);
    const lead = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7; let cells = '';
    for (let d = first; d <= end; d = Core.addDays(d, 1)) {
      const list = by[d] || [], label = `${shortDate(d)}${list.length ? ', ' + plural(list.length, 'item') : ''}${list.some(o => !o.mark && o.date < today && o.kind !== 'income') ? ', late' : ''}`;
      cells += `<button data-act="day" data-d="${d}" class="${d === today ? 'now' : ''}" aria-pressed="${d === day}" aria-label="${label}">${+d.slice(8)}<span class="dots">${list.slice(0, 3).map(o => `<i class="dot ${!o.mark && o.date < today && o.kind !== 'income' ? 'late' : o.kind}" ${o.mark ? 'style="opacity:.35"' : ''}></i>`).join('')}</span></button>`;
    }
    const spent = day ? S.tx.filter(t => t.date === day && !t.link) : [];
    const show = (day ? by[day] || [] : all).sort((x, y) => x.date.localeCompare(y.date));
    return `<section><div class="mon"><button data-act="mon" data-n="-1" aria-label="Previous month">‹</button><h1>${monthName(month)}</h1><button data-act="mon" data-n="1" aria-label="Next month">›</button></div>
      <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<span class="h">${d}</span>`).join('')}${'<span></span>'.repeat(lead)}${cells}</div>
      <div class="key"><span><i class="dot"></i>Bill</span><span><i class="dot debt"></i>Debt</span><span><i class="dot income"></i>Income</span><span><i class="dot late"></i>Late</span></div></section>
      ${flow(Core.monthSummary(S, month, today))}
      <section><h2>${day ? shortDate(day) : 'Whole month'}</h2>${show.map(o => dueRow(o)).join('') || (spent.length ? '' : '<p class="empty">Nothing planned.</p>')}${spent.map(txRow).join('')}</section>`;
  }

  function moneyView() {
    const seg = `<div class="seg"><button data-act="money" data-v="plan" aria-pressed="${money === 'plan'}">Plan</button><button data-act="money" data-v="activity" aria-pressed="${money === 'activity'}">Activity</button><button data-act="money" data-v="savings" aria-pressed="${money === 'savings'}">Savings</button></div>`;
    if (money === 'savings') return `<section class="bare">${seg}</section>${savingsView()}`;
    if (money === 'plan') return `<section class="bare">${seg}</section>${planView()}`;
    const tx = S.tx.filter(t => t.date.slice(0, 7) === month).sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at), cats = {};
    for (const t of tx) if (t.amount < 0 && t.cat !== 'Transfer') cats[t.cat] = (cats[t.cat] || 0) - t.amount;
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1]), max = top.length ? top[0][1] : 1;
    return `<section class="bare">${seg}<div class="mon"><button data-act="mon" data-n="-1" aria-label="Previous month">‹</button><h1>${monthName(month)}</h1><button data-act="mon" data-n="1" aria-label="Next month">›</button></div></section>
      ${top.length ? `<section class="bars"><h2>Where it went</h2>${top.map(([c, v]) => `<div style="padding:7px 0"><div style="display:flex;justify-content:space-between"><span>${esc(c)}</span><span class="n">${cash(v, { round: 1 })}</span></div><span class="bar" style="width:${(v / max * 100).toFixed(1)}%"></span></div>`).join('')}</section>` : ''}
      <section><h2>Activity</h2>${tx.map(txRow).join('') || '<p class="empty">Nothing recorded this month.</p>'}</section><section class="bare"><button class="btn" data-act="import">Import a statement</button></section>`;
  }

  function debtState(d) {
    const e = d.min && Core.planEnd(d.balance, d.apr, d.min, Core.nextOpen(S, d.id, today)?.date || today);
    return d.min ? `${cash(d.min)} a month${e ? `, done ${monthName(e.last.slice(0, 7))}` : ''}` : d.offer ? `<mark>Idea: ${cash(d.offer.monthly)} a month, not agreed</mark>` : '<mark>No payment plan yet</mark>';
  }
  // Everything entered so far, on one page.
  function planView() {
    const p = Core.plan(S), r = { round: 1 }, n = f => S.items.filter(f).length;
    const row = (i, sign = '') => `<div class="row"><button class="what" data-act="open" data-id="${i.id}"><b>${esc(i.name)}</b><span class="when">${i.freq === 'monthly' ? 'Every month' : `${cash(i.amount)} ${FREQ[i.freq].toLowerCase()}`}${i.behind ? ` <span class="when lt">${cash(i.behind)} behind</span>` : ''}${i.check ? ' <mark>Date to check</mark>' : ''}</span></button><span class="amt n ${sign ? 'in' : ''}">${i.freq === 'once' ? cash(i.amount) : sign + cash(Core.perMonth(i), i.freq === 'monthly' ? {} : r)}</span></div>`;
    const part = (title, total, list, empty, k, add) => `<section><h2>${title}<span class="n">${total}</span></h2>${list || `<p class="empty">${empty}</p>`}<button class="btn alt" data-act="new" data-k="${k}" style="margin:8px 0 10px">${add}</button></section>`;
    const by = l => [...l].sort((a, b) => Core.perMonth(b) - Core.perMonth(a)), unsorted = Core.toSort(S).length;
    const todo = [!p.income.length && ['Which income comes every month', unsorted ? 'sort' : 'new', 'income'], ...S.items.filter(i => i.check).map(i => [`When ${esc(i.name)} is due`, 'date', i.id]), ...p.debts.filter(d => d.check === 'details').map(d => [`Check the details of ${esc(d.name)}`, 'open', d.id]), ...p.debts.filter(d => !d.min).map(d => [`${d.offer ? 'Get an answer on the' : 'Ask for a'} payment plan: ${esc(d.name)}`, 'plan', d.id]),
      !n(i => i.kind === 'bill' && i.freq === 'yearly') && ['Yearly bills, such as car tax and insurance', 'new', 'yearly'], !S.savings && ['What’s in savings', 'savings']].filter(Boolean);
    return `<div class="hero"><div class="soft">${p.in ? (p.left < 0 ? 'Short each month' : 'Left each month') : 'Going out each month'}</div><div class="big n">${cash(p.in ? Math.abs(p.left) : p.out, r)}</div><div class="soft">${p.in ? `${cash(p.in, r)} in, ${cash(p.out, r)} out.` : 'Add your income to see what’s left.'}${p.owed + p.missed ? ` You owe ${cash(p.owed + p.missed)} on top.` : ''}</div></div>
      ${asksCard(true)}
      ${todo.length ? `<section><h2>Still missing<span class="n">${todo.length}</span></h2>${todo.map(([t, act, k]) => `<button class="stepline" data-act="${act}" ${k ? `data-k="${k}" data-id="${k}"` : ''}><i aria-hidden="true"></i><span>${t}</span></button>`).join('')}</section>` : ''}
      ${part('Money in', p.in ? cash(p.in, r) + ' a month' : '', by(p.income).map(i => row(i, '+')).join(''), 'Nothing yet.', 'income', 'Add income')}
      ${part('Bills', cash(p.billsOut, r) + ' a month', by(p.bills).map(i => row(i)).join(''), 'Nothing yet.', 'bill', 'Add a bill')}
      ${part('Everyday spending', cash(p.everydayOut, r) + ' a month', by(p.everyday).map(i => row(i)).join(''), 'Fuel, food and other things without a due date.', 'budget', 'Add everyday spending')}
      ${part('Debts', cash(p.owed) + ' owed', p.debts.map(d => `<div class="row"><button class="what" data-act="open" data-id="${d.id}"><b>${esc(d.name)}</b><span class="when">${debtState(d)}${d.behind ? ` <span class="when lt">${cash(Math.min(d.behind, d.balance))} behind</span>` : ''}${d.check === 'details' ? ' <mark>Details to check</mark>' : ''}</span></button><span class="amt n">${cash(d.balance)}</span>${d.agreed ? '' : `<button class="tick" data-act="plan" data-id="${d.id}" aria-label="Payment plan for ${esc(d.name)}">Plan</button>`}</div>`).join(''), 'Nothing yet.', 'debt', 'Add a debt')}
      <section class="bare"><button class="btn alt" data-act="order">Choose what gets paid first</button></section>`;
  }

  function debtsView() {
    const debts = Core.liveDebts(S);
    if (!S.debts.length) return '<section><h1>Debts</h1><p class="empty" style="border:0">Add each debt with its balance, interest rate and minimum payment. You’ll get a payoff date and an order to pay them in.</p><button class="btn" data-act="new" data-k="debt">Add a debt</button></section>';
    if (!debts.length) return '<section><h1>All debts paid</h1><p class="empty" style="border:0">You’re even.</p></section>';
    const extra = extraTry ?? S.extra, strat = stratTry ?? S.strategy;
    const p = Core.payoff(debts, extra, strat), saved = Core.payoff(debts, S.extra, S.strategy), changed = extra !== S.extra || strat !== S.strategy;
    const due = Core.occurrences(S, Core.addDays(today, 62)).filter(o => o.kind === 'debt' && !o.mark).map(o => o.date < today ? today : o.date).sort()[0] || today;
    const at = i => Core.addMonths(due.slice(0, 7) + '-01', i).slice(0, 7), my = m => dt(m + '-01', { month: 'short', year: 'numeric' });
    const growing = p.growing.map(g => `<div class="note err"><b>${esc(g.name)} isn’t shrinking on its minimum</b><br>It adds about ${cash(g.interest)} interest a month and the minimum is ${cash(g.min)}. Paying more than the interest is what brings it down.</div>`).join('');
    const diff = !changed || p.never || saved.never ? '' : [saved.months - p.months ? `${plural(Math.abs(saved.months - p.months), 'month')} ${saved.months > p.months ? 'sooner' : 'later'}` : 'Same date', `${cash(Math.abs(saved.interest - p.interest), { round: 1 })} ${p.interest <= saved.interest ? 'less' : 'more'} interest`].join(', ');
    const order = Core.orderDebts(debts, strat), show = p.rows.map((r, i) => ({ ...r, i })).filter(r => r.i < 3 || r.cleared.length);
    return `<section><div class="soft">${p.never ? 'Debt-free date' : 'Debt-free by'}</div><h1 style="font-size:34px">${!p.months && !p.growing.length && p.never ? 'Not set yet' : p.never ? 'Not on these payments' : monthName(at(p.months - 1))}</h1>
      <div class="soft">${cash(debts.reduce((t, d) => t + d.balance, 0))} owed${p.never ? '' : `, about ${cash(p.interest, { round: 1 })} interest to go`}</div>${growing}
      <div class="step"><button data-act="extra" data-n="-1" aria-label="Pay less extra">−</button><div><b class="n">${cash(extra)} extra a month</b><br><small class="soft">${diff || 'On top of the minimums'}</small></div><button data-act="extra" data-n="1" aria-label="Pay more extra">+</button></div>
      <div class="seg"><button data-act="strat" data-v="rate" aria-pressed="${strat === 'rate'}">Highest rate first</button><button data-act="strat" data-v="small" aria-pressed="${strat === 'small'}">Smallest first</button></div>
      ${changed ? '<button class="btn" data-act="useplan">Use this plan</button>' : ''}</section>
      <section><h2>Your debts</h2>${order.map((d, i) => `<div class="row"><button class="what" data-act="open" data-id="${d.id}"><b>${esc(d.name)}</b><span class="when">${d.min ? `${d.apr}%, minimum ${cash(d.min)}` : d.offer ? `Idea: ${cash(d.offer.monthly)} a month, not agreed` : 'No payment plan yet'}${d.behind ? `, ${cash(d.behind)} behind` : ''}${i === 0 && extra ? ', gets the extra' : ''}${p.done[d.id] ? `<br>Gone ${my(at(p.done[d.id] - 1))}` : ''}</span></button><span class="amt n">${cash(d.balance)}</span></div>`).join('')}</section>
      ${p.never ? '' : `<section><h2>Month by month</h2><div class="scroll"><table><tr><th>Month</th>${order.map(d => `<th>${esc(d.name.length > 10 ? d.name.slice(0, 9) + '…' : d.name)}</th>`).join('')}<th>Owed</th></tr>${show.map((r, k) => `${k && r.i - show[k - 1].i > 1 ? `<tr><td colspan="${order.length + 2}" class="soft" style="text-align:left">${plural(r.i - show[k - 1].i - 1, 'month')} between</td></tr>` : ''}<tr class="${r.cleared.length ? 'clr' : ''}"><td>${my(at(r.i))}</td>${order.map(d => `<td class="n">${r.cleared.includes(d.id) ? 'Paid off' : r.pay[d.id] ? cash(r.pay[d.id], { round: 1 }) : ''}</td>`).join('')}<td class="n">${cash(r.owed, { round: 1 })}</td></tr>`).join('')}</table></div>
      <p class="soft small" style="padding-top:12px">An estimate. Update balances from your statements to keep it close. Not financial advice.</p></section>`}`;
  }

  function welcome() {
    app.innerHTML = `<div class="top"><div class="brand">${LOGO}<span class="word">Evenday</span></div></div><div class="welcome"><h1>Know what to pay <mark>next</mark></h1>
      <p>See what comes in, what goes out and what’s due, most urgent first. ${A.phase === 'off' ? 'Your figures stay in this browser and are never sent anywhere.' : 'Your figures stay in this browser unless you sign in to sync them.'}</p>
      <button class="btn" data-act="start-import">Start with a bank statement</button><button class="btn alt" data-act="start">Type it in myself</button><button class="btn alt" data-act="demo">Look around with sample figures</button>${A.phase === 'off' ? '' : `<div style="margin-top:20px">${signInParts}</div>`}</div>`;
  }

  function render() {
    today = localDay();
    if (!demo && !A.live) { const v = accountView(); if (v) { app.innerHTML = v(); return; } }
    if (!S) return welcome();
    const views = { now: nowView, month: monthView, money: moneyView, debts: debtsView };
    const t = (id, label) => `<button data-act="tab" data-v="${id}" ${tab === id ? 'aria-current="page"' : ''}><span>${label}</span></button>`;
    app.innerHTML = `<header class="top">${LOGO}<span class="word">Evenday</span><button data-act="settings">Settings</button></header>${demo ? '<div class="demo"><span>Sample figures, all made up</span><button data-act="leave-demo">Use my own</button></div>' : ''}<div id="sync" role="status" class="sync"></div><main>${views[tab]()}</main>
      <nav class="tabs">${t('now', 'Now')}${t('month', 'Month')}<button class="add" data-act="add" aria-label="Add or import">${PLUS}</button>${t('money', 'Money')}${t('debts', 'Debts')}</nav>`;
    banner();
  }

  /* Account screens */
  const SIGNIN = {
    'auth/popup-closed-by-user': '', 'auth/cancelled-popup-request': '', 'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups for this page and try again.',
    'auth/unauthorized-domain': 'This web address isn’t on the allowed list in Firebase yet. See step 4 in SETUP.md.', 'auth/operation-not-allowed': 'Google sign-in isn’t switched on in Firebase yet. See step 3 in SETUP.md.',
    'auth/network-request-failed': 'No connection. Try again when you’re online.'
  };
  function accountView() {
    const page = (h, p, b) => `<div class="top"><div class="brand">${LOGO}<span class="word">Evenday</span></div></div><div class="welcome"><h1>${h}</h1><p>${p}</p>${b}</div>`;
    const out = '<button class="btn alt" data-act="signout">Sign out</button>', again = '<button class="btn" data-act="retry">Try again</button>', local = '<button class="btn alt" data-act="use-local">Use only this browser for now</button>';
    return {
      loading: () => page('Opening your figures', 'Getting the latest from your account.', local),
      denied: () => page('This account can’t open the figures yet', 'If this is your own account, paste this user ID into the Firestore rules (step 6 in SETUP.md), publish them, then try again.', `<div class="note" style="overflow-wrap:anywhere;user-select:all">${esc(A.user.uid)}</div><button class="btn" data-act="copy-id" style="margin-top:14px">Copy user ID</button><button class="btn alt" data-act="retry">Try again</button>${out}`),
      unreachable: () => page('Can’t reach your account', 'Nothing is lost. Check your connection and try again.', again + local),
      choose: () => page('Your account is empty', 'Bring over the figures already in this browser, or start with nothing.', `<button class="btn" data-act="copy-up">Copy this browser’s figures</button><button class="btn alt" data-act="fresh-up">Start empty</button>${out}`)
    }[A.phase];
  }
  const accountSettings = () => {
    if (A.phase === 'off' || demo) return '';
    if (A.live) return `<h2 style="margin-top:28px">Account</h2><p class="soft small">Signed in as ${esc(A.user.email || 'your Google account')}. ${A.status.pending ? 'Some changes are still being saved.' : 'Changes sync to your other devices.'}</p>${store.load(KEY) ? '<button class="btn alt" data-act="drop-local">Remove the older copy in this browser</button>' : ''}<button class="btn alt" data-act="signout">Sign out</button>`;
    return `<h2 style="margin-top:28px">Sync between devices</h2>${signInParts}`;
  };
  const signInParts = '<label class="check"><input type="checkbox" id="f-own">This is my own device. Keep a copy for offline use</label><button class="btn alt" data-act="signin" style="margin-top:8px">Sign in with Google</button>';

  function fill(state) { A.filling = true; A.phase = 'loading'; render(); A.cloud.write(Sync.changes(null, state)); }
  function startAccount() {
    const config = window.EVENDAY_FIREBASE;
    if (!config || !config.apiKey) return;
    A.phase = flag.get('evenday:account') && !demo ? 'loading' : 'signedout';
    Cloud.loadSdk().then(sdk => {
      A.cloud = Cloud.create(sdk, config, () => flag.get('evenday:offline'), {
        user(u) {
          A.user = u; before = null; $('#toast').innerHTML = '';
          if (u) { flag.set('evenday:account', true); if (demo) { store.clear(DEMO); demo = false; } A.phase = 'loading'; if (sheet.open) close(); }
          else { flag.set('evenday:account', false); if (A.live) S = store.load(KEY); A.live = false; A.phase = 'signedout'; }
          render();
        },
        state(s) {
          if (A.phase === 'paused') return;
          if (!s) {
            if (A.phase === 'choose' || A.filling) return;
            if (Sync.hasFigures(store.load(KEY))) { A.phase = 'choose'; return render(); }
            return fill(Core.emptyState());
          }
          A.filling = false;
          const same = A.live && !Sync.changes(S, s).length; A.state = s; A.live = true; A.phase = 'ready';
          if (demo || same) return;
          S = s; if (sheet.open) A.stale = true; else render();
        },
        status(v) { const was = A.status; A.status = v; if (A.live && !demo && (was.pending !== v.pending || was.offline !== v.offline)) banner(); },
        error(kind, e) {
          console.warn('Evenday account:', kind, e && e.code);
          if (kind === 'write' && A.filling) { A.filling = false; A.phase = 'choose'; render(); }
          if (kind === 'write') return toast('That change wasn’t saved to your account. Check it and try again.');
          if (A.phase === 'paused' || (kind === 'unreachable' && A.live)) return;
          A.live = false; A.phase = kind === 'denied' ? 'denied' : 'unreachable'; if (sheet.open) close(); render();
        }
      }, window.EVENDAY_HOME || null);
    }).catch(() => { A.phase = A.phase === 'loading' ? 'unreachable' : 'failed'; render(); });
  }
  let bannerTimer;
  function banner() {
    clearTimeout(bannerTimer);
    // Short saves shouldn't flash a message.
    bannerTimer = setTimeout(() => { const b = $('#sync'); if (b) b.textContent = !A.live || demo ? '' : A.status.pending ? (flag.get('evenday:offline') ? 'Waiting for a connection. Changes are kept on this device.' : 'Not saved to your account yet. Keep this page open.') : A.status.offline ? 'Offline. Showing the last figures.' : ''; }, 1500);
  }
  addEventListener('beforeunload', e => { if (A.live && A.status.pending && !flag.get('evenday:offline')) e.preventDefault(); });

  /* Sheets */
  function open(title, html) { sheet.innerHTML = `<div class="sh"><header><h1 id="sheet-title">${title}</h1><button data-act="close">Close</button></header>${html}</div>`; if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }
  const close = () => sheet.close();
  sheet.addEventListener('close', () => { draft = null; if (A.stale) { A.stale = false; render(); } });
  const field = (id, label, value = '', attrs = '') => `<label>${label}<input id="${id}" value="${esc(value)}" ${attrs}></label>`;
  const select = (id, label, list, value) => `<label>${label}<select id="${id}">${list.map(([v, t]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const moneyField = (id, label, v, big) => field(id, label, plainMoney(v), `inputmode="decimal" autocomplete="off" ${big ? 'class="money"' : ''}`);
  const val = id => $('#' + id).value.trim();
  const problem = text => { $('#form-error').innerHTML = `<div class="note err" role="alert">${esc(text)}</div>`; };
  const ERR = '<div id="form-error"></div>', catList = Core.CATEGORIES.map(c => [c, c]);

  const addMenu = () => open('Add', `<div class="menu"><button data-act="new" data-k="spend">Money spent<small>Groceries, lunch, a one-off</small></button><button data-act="new" data-k="got">Money received<small>A one-off, not your regular pay</small></button><button data-act="import">Bank statement<small>Import a PDF or CSV file from your bank</small></button><button data-act="new" data-k="bill">Regular bill<small>Rent, power, phone, or one future payment</small></button><button data-act="new" data-k="income">Regular income<small>Pay, pension, benefits</small></button><button data-act="new" data-k="budget">Everyday spending<small>An amount a week or month for fuel, food and so on</small></button><button data-act="new" data-k="debt">Debt<small>Card, loan or instalments</small></button></div>`);

  function txForm(k) {
    draft = { form: 'tx', k };
    open(k === 'got' ? 'Money received' : 'Money spent', `${moneyField('f-amount', 'Amount', null, 1)}${field('f-name', k === 'got' ? 'From <small>(optional)</small>' : 'What for <small>(optional)</small>', '', 'maxlength="80"')}${k === 'got' ? '' : select('f-cat', 'Category', catList.filter(c => !['Income', 'Transfer'].includes(c[0])), 'Groceries')}${field('f-date', 'Date', today, `type="date" max="${today}"`)}${ERR}<button class="btn" data-act="save">Save</button>`);
    $('#f-amount').focus();
  }
  function itemForm(k, it, freq = 'monthly') {
    const more = k === 'bill' && (it?.behind || it?.saved || (it?.freq || freq) !== 'monthly');
    draft = { form: 'item', k, id: it && it.id };
    open(it ? 'Edit ' + esc(it.name) : k === 'income' ? 'Regular income' : 'Regular bill', `${field('f-name', 'Name', it?.name, 'maxlength="60"')}${moneyField('f-amount', 'Amount', it?.amount)}${select('f-freq', 'How often', Object.entries(FREQ), it?.freq || freq)}
      ${it ? dateLine(it) : field('f-date', k === 'income' ? 'Next date it arrives' : 'Next date it’s due', today, 'type="date"')}${k === 'bill' ? `<label class="check"><input type="checkbox" id="f-ess" ${it?.essential ? 'checked' : ''}>Essential, such as rent or power</label><details ${more ? 'open' : ''}><summary>Behind on it, or saving up?</summary>${moneyField('f-behind', 'Behind by <small>(missed payments, not the next one)</small>', it?.behind || null)}<label class="check"><input type="checkbox" id="f-aside" ${it?.aside === false ? '' : 'checked'}>Put money aside each month, if it’s not a monthly bill</label>${moneyField('f-saved', 'Already in savings for this', it?.saved || null)}</details>` : ''}${ERR}<button class="btn" data-act="save">Save</button>${it ? '<button class="btn bad" data-act="remove">Remove</button>' : ''}`);
  }
  function dateLine(x) {
    const o = Core.nextOpen(S, x.id, today); if (!o) return '';
    return `<div class="note" style="display:flex;align-items:center;gap:10px"><span style="flex:1">${o.kind === 'income' ? 'Next arrives' : 'Next due'} <b>${shortDate(o.date)}</b>${x.check === 'date' ? '<br><small>Not sure yet</small>' : ''}</span><button type="button" class="tick" style="background:#fff" data-act="date" data-id="${o.id}">Change date</button></div>`;
  }
  function dateSheet(id) {
    const o = id.includes('@') ? findOcc(id) : Core.nextOpen(S, id, today); if (!o) return;
    const x = S.items.concat(S.debts).find(x => x.id === o.itemId), once = x.freq === 'once';
    draft = { form: 'date', o };
    open('Change the date', `<p class="soft">${esc(o.name)}, ${cash(o.amount)}. Now ${o.kind === 'income' ? 'expected' : 'due'} ${shortDate(o.date)}.</p>${field('f-date', 'New date', o.date, 'type="date"')}${once ? '' : `<label class="check"><input type="radio" name="f-all" value="1" ${x.check === 'date' ? 'checked' : ''}>This one and all later ones</label><label class="check"><input type="radio" name="f-all" value="" ${x.check === 'date' ? '' : 'checked'}>Only this one</label>`}${ERR}<button class="btn" data-act="save">Save date</button>`);
  }
  function dueSheet(id) {
    const past = Core.arrears(S, today).find(o => o.id === id), o = past || findOcc(id); if (!o) return;
    draft = { form: 'due' };
    open(esc(o.name), `<p class="soft">${cash(o.amount)}, ${past ? 'behind' : `${o.kind === 'income' ? 'expected' : 'due'} ${shortDate(o.date)}`}</p><button class="btn" data-act="pay" data-id="${o.id}" data-shut="1">${o.kind === 'income' ? 'It arrived' : past ? 'I paid some or all of it' : 'Mark paid'}</button>${past ? `<button class="btn alt" data-act="plan" data-id="${o.itemId}">Pay it off in parts</button>` : `<button class="btn alt" data-act="date" data-id="${o.id}">Change the date</button>`}<button class="btn alt" data-act="open" data-id="${o.itemId}">Edit details</button>`);
  }
  /* A payment plan can be worked out first and marked as agreed later. */
  function planSheet(id) {
    const d = Core.liveDebts(S).find(d => d.id === id), i = S.items.find(i => i.id === id), owed = d ? d.balance : i?.behind; if (!owed) return;
    const now = d?.offer || (d?.min ? { monthly: d.min, start: Core.nextOpen(S, d.id, today)?.date } : null);
    draft = { form: 'plan', id, owed, apr: d?.apr || 0 };
    open(d?.agreed ? 'Change the payment plan' : 'Payment plan', `<p class="soft">${esc(d ? d.name : i.name)}: ${cash(owed)} owed. Try an amount to see how long it takes.</p><div class="two">${moneyField('p-month', 'Pay each month', now?.monthly || null)}${field('p-date', 'First payment', now?.start || Core.addMonths(today, 1).slice(0, 7) + '-01', 'type="date"')}</div>
      <div class="note" id="p-out" role="status"></div><label class="check"><input type="checkbox" id="p-ok" ${d?.agreed ? 'checked' : ''}>They’ve agreed to this</label><p class="soft small">Until it’s agreed, it’s saved as an idea and nothing counts as due.</p>${ERR}<button class="btn" data-act="save">Save</button>`);
    planTry();
  }
  function planTry() {
    const m = readMoney(val('p-month')), start = val('p-date'), e = m > 0 && start ? Core.planEnd(draft.owed, draft.apr, m, start) : null;
    $('#p-out').textContent = !(m > 0) ? 'Type a monthly amount.' : !start ? 'Choose the first payment date.' : !e ? 'This amount doesn’t cover the interest.' : `${plural(e.payments, 'payment')}, the last in ${monthName(e.last.slice(0, 7))}.${e.interest ? ` About ${cash(e.interest)} interest.` : ''}`;
  }

  function debtForm(d) {
    draft = { form: 'debt', id: d && d.id };
    open(d ? 'Edit ' + esc(d.name) : 'Add a debt', `${field('f-name', 'Nickname <small>(no card or account numbers)</small>', d?.name, 'maxlength="40"')}${moneyField('f-amount', 'Balance owed now', d ? Core.debtBalance(S, d) : null)}<div class="two">${field('f-apr', 'Yearly interest %', d?.apr ?? '', 'inputmode="decimal"')}${moneyField('f-min', 'Minimum a month', d?.min || null)}</div>
      ${d ? (d.min ? dateLine(d) : '') : field('f-date', 'Next payment date', today, 'type="date"')}<p class="soft small" style="margin-top:8px">Leave interest and the monthly amount empty if you don’t know them or nothing is agreed yet.</p>${moneyField('f-behind', 'Behind by <small>(missed payments, not the next one)</small>', d?.behind || null)}${field('f-note', 'Notes <small>(who to call, what was said)</small>', d?.note, 'maxlength="200"')}${d ? `<label class="check"><input type="checkbox" id="f-sure" ${d.check === 'details' ? '' : 'checked'}>I’ve checked these details</label>` : ''}${ERR}<button class="btn" data-act="save">Save</button>${d ? `<button class="btn alt" data-act="plan" data-id="${d.id}">${d.agreed ? 'Change the payment plan' : 'Payment plan'}</button>` : ''}${d ? '<button class="btn bad" data-act="remove">Remove</button>' : ''}`);
  }
  function budgetForm(b) {
    draft = { form: 'budget', id: b && b.id };
    open(b ? 'Edit ' + esc(b.name) : 'Everyday spending', `<p class="soft">For things without a due date, like fuel or food. The amount is kept back from what’s free to spend.</p>${field('f-name', 'Name', b?.name, 'maxlength="60"')}<div class="two">${moneyField('f-amount', 'Amount', b?.amount)}${select('f-freq', 'How often', [['weekly', 'Every week'], ['monthly', 'Every month']], b?.freq || 'weekly')}</div>${ERR}<button class="btn" data-act="save">Save</button>${b ? '<button class="btn bad" data-act="remove">Remove</button>' : ''}`);
  }
  function paySheet(o) { draft = { form: 'past', o }; open('Pay what’s behind', `<p class="soft">${esc(o.name)}: ${cash(o.amount)} behind. Type what you paid. The rest stays on your list.</p>${moneyField('f-amount', 'Paid', o.amount, 1)}${ERR}<button class="btn" data-act="save">Save</button>`); }
  function asideForm(id) {
    const p = Core.pots(S, today).find(p => p.id === id); if (!p) return;
    draft = { form: 'aside', id };
    open('Put money aside', `<p class="soft">For ${esc(p.name)}, ${cash(p.amount)} due ${shortDate(p.date)}. Move this from your bank account to savings yourself, then save it here.</p>${moneyField('f-amount', 'Amount', p.now || Math.min(p.monthly, p.amount - p.saved), 1)}${ERR}<button class="btn" data-act="save">I moved it</button>`);
  }
  function savingsForm() { draft = { form: 'savings' }; open('Savings balance', `<p class="soft">What’s in your savings account right now. This isn’t counted in what’s free to spend.</p>${moneyField('f-amount', 'Balance', S.savings?.amount, 1)}${ERR}<button class="btn" data-act="save">Save</button>`); }
  function orderSheet() {
    const list = Core.ranking(S, today); draft = { form: 'order' };
    const HEAD = { 1: 'Priority 1: pay first', 2: 'Priority 2: pay next', 3: 'Priority 3: after that' };
    open('What gets paid first', `<p class="soft">Until you choose, debts you’re late on are 1, late bills are 2 and everything else is 3.</p>${!list.length ? '<p class="empty">Add bills or debts first.</p>' : [1, 2, 3].map(l => { const at = list.filter(x => x.level === l); return `<h2 style="margin-top:20px">${HEAD[l]}</h2>${at.map((x, i) => `<div class="pick"><div class="row"><div class="what"><b>${esc(x.name)}</b><span class="when">${x.late ? '<span class="when lt">Late</span> ' : ''}${cash(x.amount)}, ${FREQ[x.freq].toLowerCase()}</span></div>${i ? `<button class="tick" data-act="up" data-id="${x.id}" aria-label="Move ${esc(x.name)} up">Move up</button>` : ''}</div>
      <div class="seg" role="group" aria-label="Priority of ${esc(x.name)}">${[1, 2, 3].map(n => `<button data-act="level" data-id="${x.id}" data-v="${n}" aria-pressed="${n === l}">${n}</button>`).join('')}</div></div>`).join('') || '<p class="empty">Nothing here.</p>'}`; }).join('')}<button class="btn" data-act="close">Done</button>`);
  }
  const again = (f) => { const y = sheet.scrollTop; f(); sheet.scrollTop = y; };

  function txEdit(t) {
    draft = { form: 'txedit', id: t.id };
    const linked = t.link && [...S.items, ...S.debts].find(i => i.id === t.link.split('@')[0]);
    open(esc(t.desc), `<p class="soft">${shortDate(t.date)}, ${t.amount > 0 ? 'in' : 'out'} ${cash(Math.abs(t.amount))}${t.imported ? ', from a statement' : ''}</p>${select('f-cat', 'Category', catList, t.cat)}<label class="check"><input type="checkbox" id="f-rule" checked>Use for the same payee from now on</label>
      ${linked ? `<div class="note">Counted as payment for ${esc(linked.name)}.</div><button class="btn alt" data-act="unlink">Not for ${esc(linked.name)}</button>` : t.src === 'card' ? '' : '<button class="btn alt" data-act="repeat">Repeats, or own account?</button>'}<button class="btn" data-act="save">Save</button><button class="btn bad" data-act="remove">Delete</button>`);
  }
  function balanceForm() { draft = { form: 'balance' }; open('Bank balance', `<p class="soft">What your account shows right now. Payments you record after this are taken off for you.</p>${moneyField('f-amount', 'Balance', Core.balanceNow(S), 1)}<label class="check"><input type="checkbox" id="f-neg" ${Core.balanceNow(S) < 0 ? 'checked' : ''}>Overdrawn</label>${ERR}<button class="btn" data-act="save">Save</button>`); if (Core.balanceNow(S) < 0) $('#f-amount').value = plainMoney(-Core.balanceNow(S)); }
  const CURR = [['', 'Not set'], ...['EUR', 'USD', 'GBP', 'MXN', 'CAD', 'AUD', 'CHF', 'COP', 'ARS', 'CLP', 'PEN', 'BRL', 'SEK', 'NOK', 'DKK', 'PLN', 'JPY', 'INR'].map(c => [c, c])];
  function settings() {
    draft = { form: 'settings' };
    open('Settings', `${select('f-cur', 'Currency', CURR, S.currency)}<label style="margin-bottom:0">Colours</label><div class="looks">${Object.entries(LOOKS).map(([k, [n, ...c]]) => `<button data-act="look" data-v="${k}" aria-pressed="${k === look}"><i>${c.map(x => `<b style="background:${x}"></b>`).join('')}</i>${n}</button>`).join('')}</div>${select('f-order', 'Dates in statements, when unclear', [['dmy', 'Day first: 31/01'], ['mdy', 'Month first: 01/31']], S.dateOrder)}<button class="btn" data-act="save">Save</button>
      ${accountSettings()}<h2 style="margin-top:28px">Backup</h2><p class="soft small">${A.live && !demo ? '' : 'Your figures live only in this browser. '}Save a backup now and then, and keep the file private.</p><button class="btn alt" data-act="backup">Download backup</button><button class="btn alt" data-act="restore">Restore a backup</button><button class="btn bad" data-act="erase">Erase everything${A.live && !demo ? '' : ' here'}</button>`);
  }

  function save() {
    const f = draft.form, name = $('#f-name') && val('f-name'), amount = $('#f-amount') && readMoney(val('f-amount')), date = $('#f-date') && val('f-date');
    if (f === 'balance') { if (amount === null) return problem('Type the balance as a number.'); const v = $('#f-neg').checked ? -Math.abs(amount) : amount; if (commit(edit(s => { s.balance = { amount: v, date: today, at: Date.now() }; }), 'Balance saved')) close(); return; }
    if (f === 'settings') { if (commit(edit(s => { s.currency = val('f-cur'); s.dateOrder = val('f-order'); }), 'Settings saved', false)) close(); return; }
    if (f === 'txedit') { const cat = val('f-cat'), rule = $('#f-rule').checked; if (commit(edit(s => { const t = s.tx.find(t => t.id === draft.id); if (!t) return; const p = Core.payee(t.desc); t.cat = cat; if (rule && p) { s.rules[p] = cat; for (const x of s.tx) if (Core.payee(x.desc) === p) x.cat = cat; } }), 'Category saved')) close(); return; }
    if (f === 'ask') { const a = val('f-text'), id = draft.id; if (!a) return problem('Type an answer, or skip it.'); if (commit(edit(s => { const k = s.asks.find(k => k.id === id); if (k) k.a = a; }), 'Answer saved', false)) nextAsk(id); return; }
    if (f === 'date') { if (!date) return problem('Choose a date.'); const all = sheet.querySelector('[name=f-all]:checked')?.value === '1' || !sheet.querySelector('[name=f-all]'); if (commit(Core.moveDue(S, draft.o, date, all), 'Date changed')) close(); return; }
    if (f === 'plan') {
      const monthly = readMoney(val('p-month')), start = val('p-date'), agreed = $('#p-ok').checked;
      if (!(monthly > 0)) return problem('Type what you’d pay each month.'); if (!start) return problem('Choose the first payment date.');
      if (!Core.planEnd(draft.owed, draft.apr, monthly, start)) return problem('This amount doesn’t cover the interest, so the debt would never be paid off.');
      if (commit(Core.setPlan(S, draft.id, { monthly: Math.min(monthly, draft.owed), start, agreed }, newId, today, Date.now()), agreed ? 'Payment plan started' : 'Idea saved')) close(); return;
    }
    if (f === 'savings') { if (amount === null || amount < 0) return problem('Type the balance as a number.'); if (commit(edit(s => { s.savings = { amount, date: today }; }), 'Savings saved')) close(); return; }
    if (!amount || amount < 0) return problem('Type an amount above zero.');
    if (f === 'budget') { if (!name) return problem('Give it a name.'); if (commit(edit(s => { const v = { name, amount, freq: val('f-freq'), kind: 'budget' }, o = s.items.find(i => i.id === draft.id); if (o) Object.assign(o, v); else s.items.push({ id: newId(), ...v }); }), 'Saved')) close(); return; }
    if (f === 'past') { if (amount > draft.o.amount) return problem(`That’s more than the ${cash(draft.o.amount)} you’re behind.`); if (commit(Core.pay(S, draft.o, amount, today, newId, Date.now()), 'Payment saved')) close(); return; }
    if (f === 'aside') { if (commit(Core.putAside(S, draft.id, amount, today, newId, Date.now()), `${cash(amount)} put aside`)) close(); return; }
    const extraMoney = id => !$('#' + id) || !val(id) ? 0 : readMoney(val(id)), behind = extraMoney('f-behind'), saved = extraMoney('f-saved');
    if (behind === null || behind < 0) return problem('Type what you’re behind by as a number, or leave it empty.');
    if (saved === null || saved < 0) return problem('Type what’s saved as a number, or leave it empty.');
    if (!date && !draft.id) return problem('Choose a date.');
    let next;
    if (f === 'tx') { const got = draft.k === 'got', cat = got ? 'Income' : val('f-cat'); next = edit(s => s.tx.push({ id: newId(), date, desc: name || (got ? 'Money received' : cat), amount: got ? amount : -amount, cat, src: 'bank', link: null, at: Date.now() })); }
    else if (!name) return problem('Give it a name.');
    else if (f === 'item') next = edit(s => { const v = { name, amount, freq: val('f-freq'), ...(date ? { start: date } : {}), kind: draft.k, essential: !!$('#f-ess')?.checked, ...(draft.k === 'bill' ? { behind, saved, aside: $('#f-aside').checked } : {}) }; const o = s.items.find(i => i.id === draft.id); if (o) Object.assign(o, v); else s.items.push({ id: newId(), ...v }); });
    else {
      const aprText = val('f-apr').replace(',', '.'), apr = Number(aprText), min = val('f-min') ? readMoney(val('f-min')) : 0;
      if (!(apr >= 0 && apr < 1000)) return problem('Type the yearly interest rate as a number, or leave it empty.');
      if (min === null || min < 0) return problem('Type the monthly payment as a number, or leave it empty.');
      next = edit(s => { const v = { name, balance: amount, apr, min, behind, note: val('f-note'), check: $('#f-sure') && !$('#f-sure').checked ? 'details' : null, ...(date ? { start: date } : {}), balanceDate: today, balanceAt: Date.now() }, o = s.debts.find(d => d.id === draft.id); if (o) { if (Core.debtBalance(S, o) === amount) { delete v.balance; delete v.balanceDate; delete v.balanceAt; } Object.assign(o, v); } else s.debts.push({ id: newId(), ...v }); });
    }
    if (commit(next, 'Saved')) close();
  }
  function remove() {
    const id = draft.id, isTx = draft.form === 'txedit';
    if (commit(edit(s => {
      if (isTx) { const t = s.tx.find(t => t.id === id); if (!t) return; if (t.link) delete s.marks[t.link]; s.tx = s.tx.filter(x => x !== t); return; }
      s.items = s.items.filter(i => i.id !== id); s.debts = s.debts.filter(d => d.id !== id);
      for (const [k, m] of Object.entries(s.marks)) if (k.startsWith(id + '@')) {
        // Money already paid stays in your history.
        if (!m.tx) s.tx.push({ id: newId(), date: m.date, desc: S.items.concat(S.debts).find(i => i.id === id).name, amount: m.income ? m.amount : -m.amount, cat: m.income ? 'Income' : 'Other', src: 'bank', link: null, at: m.at });
        delete s.marks[k];
      }
      for (const t of s.tx) if (t.link && t.link.startsWith(id + '@')) t.link = null;
    }), 'Removed')) close();
  }

  /* Statement import */
  function importStart(note = '') {
    draft = { form: 'import', kind: draft?.kind || 'bank' };
    open('Import a statement', `${note}<p class="soft">In your bank’s website or app, download your statement as a PDF or CSV. After adding it, you choose which payments repeat.</p>
      <div class="seg"><button data-act="kind" data-v="bank" aria-pressed="${draft.kind === 'bank'}">Bank account</button><button data-act="kind" data-v="card" aria-pressed="${draft.kind === 'card'}">Credit card</button></div>
      <button class="btn" data-act="choose">Choose PDF or CSV</button>${demo ? '<button class="btn alt" data-act="sample-csv">Try a sample statement</button>' : ''}<p class="soft small" style="margin-top:14px">${A.live && !demo ? 'The file is read on this device. The payments in it are saved to your account.' : 'The file is read on this device and isn’t uploaded.'} Long numbers, such as account or card numbers, are left out.</p>`);
  }
  async function readStatement(buffer) {
    const head = new Uint8Array(buffer.slice(0, 1024)), pdf = String.fromCharCode(...head).includes('%PDF-');
    if (!pdf) return readFile(Statement.decode(buffer));
    const kind = draft?.kind || 'bank', mine = draft = { form: 'reading', kind };
    open('Reading your statement', '<p class="soft" role="status">This takes a few seconds.</p>');
    const a = await PdfRead.read(buffer);
    if (draft !== mine) return; // closed or moved on meanwhile
    if (a.error) return importStart(`<div class="note err" role="alert">${esc(a.error)}</div>`);
    draft = { form: 'review', kind, a }; review();
  }
  function readFile(text) {
    const kind = draft?.kind || 'bank', a = Statement.analyse(text, S.dateOrder);
    if (a.error) return importStart(`<div class="note err" role="alert">${esc(a.error)}</div>`);
    draft = { form: 'review', kind, a }; review();
  }
  function review() {
    const { a, kind } = draft, r = (a.pdf ? PdfRead : Statement).toLines(a, kind), v = Core.reviewImport(S, r.lines, kind);
    Object.assign(draft, { r, v });
    const links = v.fresh.filter(l => l.link), inn = v.fresh.filter(l => l.amount > 0), out = v.fresh.filter(l => l.amount < 0), dates = r.lines.map(l => l.date).sort();
    const tot = l => cash(Math.abs(l.reduce((t, x) => t + x.amount, 0))), cols = a.headers.map((h, i) => [String(i), h || 'Column ' + (i + 1)]);
    const pick = (role, label, none) => `<label>${label}<select data-col="${role}">${none ? '<option value="-1">None</option>' : ''}${cols.map(([v, t]) => `<option value="${v}" ${a.cols[role] === +v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    const newBal = r.balance && (!S.balance || r.balance.date >= S.balance.date);
    open('Check before adding', `${!r.lines.length ? '<div class="note err" role="alert">No payments could be read. Check the columns below.</div>' : `<p><b>${plural(v.fresh.length, 'new line')}</b>, ${shortDate(dates[0])} to ${shortDate(dates[dates.length - 1])} ${dates[dates.length - 1].slice(0, 4)}</p><p class="soft">${kind === 'card' ? `${tot(out)} of purchases` : `${tot(inn)} in, ${tot(out)} out`}${v.duplicates ? `. ${v.duplicates} already added, so left out` : ''}${r.skipped ? `. ${plural(r.skipped, 'row')} without a date or amount skipped` : ''}.</p>`}
      ${!a.pdf ? '' : a.checked ? '<div class="note">All payments were read. They add up to the closing balance on the statement.</div>' : `<div class="note err">${a.checked === false ? 'These payments don’t add up to the closing balance, so some may be missing or wrong. The statement’s balance won’t be used.' : 'The statement’s balances couldn’t be found, so check these against your statement.'}</div>`}
      ${a.orderSure ? '' : `<label>These dates could be read two ways<select id="i-order"><option value="dmy" ${a.order === 'dmy' ? 'selected' : ''}>Day first</option><option value="mdy" ${a.order === 'mdy' ? 'selected' : ''}>Month first</option></select></label>`}
      ${r.allIn ? '<div class="note err">Every line reads as money in. If that’s wrong, swap in and out below.</div>' : ''}
      ${kind === 'card' ? '<div class="note">Card purchases show under “Where it went”. They aren’t counted in Out, because the money leaves when you pay the card.</div>' : ''}
      ${newBal ? `<div class="note">Balance on the statement: ${cash(r.balance.amount)}. This will be used as your balance.</div>` : ''}
      ${links.length ? `<h2 style="margin-top:20px">Pays these bills</h2>${links.map(l => `<label class="check"><input type="checkbox" data-link="${v.fresh.indexOf(l)}" checked><span>${esc(l.linkName)}, ${shortDate(l.linkDate)}<br><small>${esc(l.desc)}, ${cash(Math.abs(l.amount))}</small></span></label>`).join('')}` : ''}
      ${v.fresh.length ? `<h2 style="margin-top:20px">First lines</h2>${v.fresh.slice(0, 5).map(l => `<div class="row"><div class="what"><b>${esc(l.desc)}</b><span class="when">${shortDate(l.date)}, ${esc(l.cat)}</span></div><span class="amt n ${l.amount > 0 ? 'in' : ''}">${l.amount > 0 ? '+' : '−'}${cash(Math.abs(l.amount))}</span></div>`).join('')}` : ''}
      <button class="btn" data-act="do-import" ${v.fresh.length ? '' : 'disabled'}>${v.fresh.length ? `Add ${plural(v.fresh.length, 'line')}` : 'Nothing new to add'}</button>${a.pdf ? '' : `<button class="btn alt" data-act="flip">Swap in and out</button>
      <details style="margin-top:18px" ${r.lines.length ? '' : 'open'}><summary style="min-height:44px;font-weight:650;padding:10px 0;cursor:pointer">Columns look wrong?</summary>${pick('date', 'Date')}${pick('desc', 'Description', 1)}${pick('amount', 'Amount', 1)}${pick('debit', 'Money out', 1)}${pick('credit', 'Money in', 1)}${pick('balance', 'Balance', 1)}</details>`}`);
  }
  function doImport() {
    const { v, r } = draft, again = Core.reviewImport(S, r.lines, draft.kind);
    if (again.fresh.length !== v.fresh.length) { review(); return toast('Your figures changed on another device. Check the list again.'); }
    sheet.querySelectorAll('[data-link]').forEach(c => { if (!c.checked) { const l = v.fresh[+c.dataset.link]; l.link = null; } });
    const next = Core.applyImport(S, v, r.balance, newId, Date.now()), last = r.lines.reduce((m, l) => l.date > m ? l.date : m, '');
    month = last.slice(0, 7); day = null; tab = 'now';
    if (commit(next, `${plural(v.fresh.length, 'line')} added`)) { if (Core.toSort(S).length) sortSheet(); else close(); scrollTo(0, 0); }
  }

  /* One-time or regular: always the person's choice */
  function sortSheet(only) {
    const groups = only ? [only] : Core.toSort(S); if (!groups.length) return close();
    draft = { form: 'sort', groups, choice: {}, only: !!only };
    const row = (g, i) => `<div class="pick" data-g="${i}"><div class="row"><div class="what"><b>${esc(g.name)}</b><span class="when">${g.note ? esc(g.note) + '<br>' : ''}${g.list.length > 1 ? `${g.list.length} times, last ${shortDate(g.last)}` : shortDate(g.last)}</span></div><span class="amt n ${g.kind === 'income' ? 'in' : ''}">${g.kind === 'income' ? '+' : '−'}${cash(g.amount)}</span></div>
      <div class="seg" role="group" aria-label="${esc(g.name)}">${[['once', 'One-time'], ['repeat', 'Repeats'], ['own', 'Own account']].map(([v, t]) => `<button data-act="choice" data-v="${v}" aria-pressed="false">${t}</button>`).join('')}</div><div class="more"></div></div>`;
    const main = groups.map(row).filter((_, i) => only || !groups[i].shop), shops = groups.map(row).filter((_, i) => !only && groups[i].shop);
    open(only ? 'Does this repeat?' : 'Which of these repeat?', `<p class="soft">${only ? '' : 'Skip any you’re not sure about. They stay on your list for later. '}“Own account” is money moved between your own accounts, so it isn’t counted as spending or income.</p>${main.join('')}
      ${shops.length ? `<details ${main.length ? '' : 'open'}><summary>Shops, fuel, cash and fees (${shops.length})</summary>${shops.join('')}</details>` : ''}${ERR}<button class="btn" data-act="save-sort">Save</button>${only ? '' : '<button class="btn alt" data-act="save-sort" data-rest="1">Save, the rest are one-time</button>'}`);
  }
  function choose(b) {
    const box = b.closest('.pick'), i = +box.dataset.g, g = draft.groups[i], off = draft.choice[i] === b.dataset.v;
    if (off) delete draft.choice[i]; else draft.choice[i] = b.dataset.v;
    box.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', !off && x === b));
    box.querySelector('.more').innerHTML = draft.choice[i] !== 'repeat' ? '' : `${field(`r${i}-name`, 'Name', g.name.slice(0, 60), 'maxlength="60"')}<div class="two">${moneyField(`r${i}-amount`, 'Amount', g.amount)}${select(`r${i}-freq`, 'How often', Object.entries(FREQ).filter(([k]) => k !== 'once'), g.freq)}</div>${field(`r${i}-date`, g.kind === 'income' ? 'Next date it arrives' : 'Next date it’s due', Core.nextDate(g.last, g.freq, today), `type="date" min="${Core.addMonths(today, -1)}"`)}`;
  }
  function saveSort(rest) {
    const list = [];
    for (const [i, group] of draft.groups.entries()) {
      const choice = draft.choice[i] || (rest ? 'once' : null); if (!choice) continue;
      const c = { group, choice };
      if (choice === 'repeat') {
        Object.assign(c, { name: val(`r${i}-name`), amount: readMoney(val(`r${i}-amount`)), freq: val(`r${i}-freq`), start: val(`r${i}-date`) });
        const wrong = !c.name ? 'name' : !c.amount || c.amount < 0 ? 'amount' : !c.start ? 'date' : null;
        if (wrong) { problem(`${group.name}: ${{ name: 'give it a name', amount: 'type an amount above zero', date: 'choose the next date' }[wrong]}.`); $(`#r${i}-${wrong}`).focus(); return; }
      }
      list.push(c);
    }
    if (!list.length) return problem(draft.only ? 'Choose one of the three.' : 'Choose at least one, or close this and come back later.');
    if (commit(Core.applySort(S, list, newId), `${plural(list.length, 'name')} sorted`)) close();
  }
  function pickFile(accept, then) {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept;
    i.onchange = async () => { const f = i.files[0]; if (!f) return; if (f.size > 2e7) return toast('That file is too large to be a statement.'); then(await f.arrayBuffer()); };
    i.click();
  }

  /* Sample figures, dated around today */
  function sampleState() {
    const s = Core.emptyState(), d = n => Core.addDays(today, n), now = Date.now();
    const I = (name, amount, n, x = {}) => s.items.push({ id: newId(), name, amount, freq: 'monthly', start: d(n), kind: 'bill', essential: false, ...x });
    I('Pay', 240000, 14, { kind: 'income' }); I('Rent', 85000, 16, { essential: true }); I('Electricity', 14000, 4, { essential: true }); I('Mobile plan', 3500, 6); I('Insurance', 7500, 9, { essential: true }); I('Gym', 3000, -3); I('Car insurance', 60000, 100, { freq: 'yearly', essential: true, saved: 18000 }); s.savings = { amount: 45000, date: today };
    const B = (name, balance, apr, min, n) => s.debts.push({ id: newId(), name, balance, apr, min, start: d(n), balanceDate: today, balanceAt: now - 1 });
    B('Blue card', 320000, 24.9, 10000, 1); B('Car loan', 540000, 7.5, 16500, 6); B('Store credit', 70000, 12, 3500, 10); B('Phone instalment', 40000, 0, 4000, 13);
    s.extra = 18000; s.balance = { amount: 98000, date: today, at: now - 1 };
    [['Corner supermarket', 4820, 'Groceries', 1], ['Lunch', 900, 'Eating out', 2], ['Bus ticket', 240, 'Transport', 2], ['Corner supermarket', 6130, 'Groceries', 6], ['Pharmacy', 1290, 'Health', 8]].forEach(([desc, a, cat, n]) => s.tx.push({ id: newId(), date: d(-n), desc, amount: -a, cat, src: 'bank', link: null, at: now - 1 }));
    return s;
  }
  function sampleCsv() {
    const d = n => Core.addDays(today, n).split('-').reverse().join('/');
    return `Account;Sample 000000000000\n\nDate;Description;Money out;Money in;Balance\n${[[-61, 'STREAMBOX TV', '11,99', ''], [-46, 'PAYROLL SAMPLE CO', '', '2.400,00'], [-31, 'STREAMBOX TV', '11,99', ''], [-12, 'CORNER SUPERMARKET 0231', '52,75', ''], [-2, 'GYM CLUB DIRECT DEBIT', '30,00', ''], [-1, 'STREAMBOX TV', '11,99', ''], [0, 'CAFE CENTRAL', '6,40', '']].map(([n, t, o, i], k) => [d(n), t, o, i, k === 6 ? '943,60' : ''].join(';')).join('\n')}\n`;
  }

  const findOcc = id => Core.occurrences(S, Core.addDays(id.split('@')[1], 400)).find(o => o.id === id);
  const start = () => { S = Core.emptyState(); store.save(KEY, S); if (navigator.storage?.persist) navigator.storage.persist().catch(() => {}); render(); };
  const ACT = {
    start() { start(); addMenu(); }, 'start-import'() { start(); importStart(); },
    demo() { demo = true; S = sampleState(); store.save(DEMO, S); tab = 'now'; render(); },
    'leave-demo'() { store.clear(DEMO); demo = false; S = A.live ? A.state : store.load(KEY); before = null; tab = 'now'; $('#toast').innerHTML = ''; render(); },
    tab(b) { tab = b.dataset.v; extraTry = stratTry = null; day = null; if (tab === 'month') month = today.slice(0, 7); render(); scrollTo(0, 0); },
    add: addMenu, close, save, remove, settings, balance: balanceForm, import: () => importStart(),
    new(b) { const k = b.dataset.k; k === 'debt' ? debtForm() : k === 'budget' ? budgetForm() : k === 'yearly' ? itemForm('bill', null, 'yearly') : k === 'bill' || k === 'income' ? itemForm(k) : txForm(k); },
    open(b) { const it = S.items.find(i => i.id === b.dataset.id); it ? it.kind === 'budget' ? budgetForm(it) : itemForm(it.kind, it) : debtForm(S.debts.find(d => d.id === b.dataset.id)); },
    tx(b) { txEdit(S.tx.find(t => t.id === b.dataset.id)); },
    due(b) { dueSheet(b.dataset.id); }, date(b) { dateSheet(b.dataset.id); }, plan(b) { planSheet(b.dataset.id); },
    pay(b) { const past = Core.arrears(S, today).find(o => o.id === b.dataset.id); if (past) return paySheet(past); if (b.dataset.shut) close(); const o = findOcc(b.dataset.id); commit(Core.pay(S, o, o.amount, today, newId, Date.now()), `${o.name} marked as ${o.kind === 'income' ? 'arrived' : 'paid'}`); },
    unpay(b) { commit(Core.unpay(S, b.dataset.id), 'Back on the list'); },
    unlink() { const t = S.tx.find(t => t.id === draft.id); if (commit(Core.unpay(S, t.link), 'Back on the list')) close(); },
    undo() { if (!before) return; const next = Sync.apply(S, before); if (persist(S, next)) { S = next; before = null; $('#toast').innerHTML = ''; render(); } },
    day(b) { day = day === b.dataset.d ? null : b.dataset.d; render(); },
    mon(b) { month = Core.addMonths(month + '-01', +b.dataset.n).slice(0, 7); day = null; render(); },
    money(b) { money = b.dataset.v; render(); },
    extra(b) { const step = 1000 * (S.debts.reduce((t, d) => t + d.min, 0) > 500000 ? 10 : 1); extraTry = Math.max(0, (extraTry ?? S.extra) + step * b.dataset.n); render(); document.querySelector(`[data-act=extra][data-n="${b.dataset.n}"]`).focus(); },
    strat(b) { stratTry = b.dataset.v; render(); },
    useplan() { const e = extraTry ?? S.extra, t = stratTry ?? S.strategy; extraTry = stratTry = null; commit(edit(s => { s.extra = e; s.strategy = t; }), 'Plan updated'); },
    accept(b) { const g = Core.findRegulars(S, today)[b.dataset.i]; commit(edit(s => s.items.push({ id: newId(), name: g.name, amount: g.amount, freq: g.freq, start: g.start, kind: g.kind, essential: g.essential, match: g.key.slice(1) })), `${g.name} added`); },
    dismiss(b) { const g = Core.findRegulars(S, today)[b.dataset.i]; commit(edit(s => s.dismissed.push(g.key)), 'Hidden'); },
    kind(b) { draft.kind = b.dataset.v; importStart(); }, choose() { pickFile('.pdf,.csv,.txt,.tsv,application/pdf,text/csv,text/plain', readStatement); }, choice: choose, sort: () => sortSheet(), 'save-sort'(b) { saveSort(!!b.dataset.rest); },
    repeat() { const t = S.tx.find(t => t.id === draft.id); if (t) sortSheet(Core.groupFor(S, t)); }, 'sample-csv'() { readFile(sampleCsv()); },
    ask(b) { askSheet(b.dataset.id); }, 'ask-skip'() { nextAsk(draft.id); }, asks() { tab = 'money'; money = 'plan'; render(); scrollTo(0, 0); const k = S.asks.find(k => !k.a); if (k) askSheet(k.id); },
    order: orderSheet, savings: savingsForm, aside(b) { asideForm(b.dataset.id); }, 'hide-setup'() { commit(edit(s => s.dismissed.push('setup')), 'List hidden'); },
    level(b) { const { id, v } = b.dataset; if (commit(Core.setLevel(S, id, +v))) again(orderSheet); }, up(b) { if (commit(Core.moveUp(S, b.dataset.id, today))) again(orderSheet); },
    look(b) { wear(b.dataset.v); localStorage.setItem('evenday:look', look); sheet.querySelectorAll('.looks button').forEach(x => x.setAttribute('aria-pressed', x === b)); },
    flip() { draft.a.flip = !draft.r.flip; review(); }, 'do-import': doImport,
    backup() { const u = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' })), l = document.createElement('a'); l.href = u; l.download = `evenday-backup-${today}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 1e4); },
    restore() { pickFile('.json,application/json', buffer => { let s; try { s = JSON.parse(Statement.decode(buffer)); } catch { /* handled below */ } if (!s || s.version !== 1 || !Array.isArray(s.tx) || !Array.isArray(s.items) || !Array.isArray(s.debts)) return toast('That file isn’t an Evenday backup. Nothing changed.'); if (commit({ ...Core.emptyState(), ...s }, 'Backup restored')) close(); }); },
    erase() { draft = { form: 'erase' }; open('Erase everything?', `<p>This removes all figures from ${A.live && !demo ? 'your account, on every device,' : 'this browser'} and can’t be undone. Download a backup first if you might want them.</p><button class="btn bad" data-act="erase-yes">Erase everything</button><button class="btn alt" data-act="settings">Keep my figures</button>`); },
    'erase-yes'() {
      if (A.live && !demo) { if (commit(Core.emptyState(), 'Everything erased', false)) close(); return; }
      store.clear(demo ? DEMO : KEY); demo = false; S = A.live ? A.state : store.load(KEY); before = null; close(); render();
    },
    signin() {
      if ($('#f-own')) flag.set('evenday:offline', $('#f-own').checked);
      if (!A.cloud) return toast(A.phase === 'failed' ? 'Sign-in couldn’t load. Check your connection and reopen the app.' : 'Sign-in is still loading. Try again in a moment.');
      if (A.user) { close(); return ACT.retry(); }
      A.cloud.signIn().catch(e => { const m = SIGNIN[e.code]; if (m !== '') toast(m || `Sign-in didn’t work (${e.code || 'unknown reason'}).`); });
    },
    async signout() {
      if (A.status.pending) return toast('Some changes aren’t saved to your account yet. Wait for the connection, then sign out.');
      let clean; try { clean = await A.cloud.signOut(); } catch { return toast('Sign-out didn’t finish. Try again.'); }
      flag.set('evenday:account', false);
      if (!clean) return toast('Signed out, but an offline copy may remain because Evenday is open in another tab. Close it, then sign in and out again.'); location.reload();
    },
    retry() { A.phase = 'loading'; render(); A.cloud ? A.cloud.retry() : location.reload(); },
    'use-local'() { A.phase = 'paused'; S = store.load(KEY); render(); },
    'copy-up'() { fill(store.load(KEY)); },
    'fresh-up'() { fill(Core.emptyState()); },
    'copy-id'() { navigator.clipboard?.writeText(A.user.uid).then(() => toast('User ID copied'), () => toast('Couldn’t copy. Select the ID and copy it by hand.')); },
    'drop-local'() { store.clear(KEY); close(); toast('Old copy removed from this browser'); }
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && ACT[b.dataset.act]) ACT[b.dataset.act](b); else if (e.target === sheet) close(); });
  sheet.addEventListener('change', e => { if (e.target.dataset.col) { draft.a.cols[e.target.dataset.col] = +e.target.value; review(); } else if (e.target.id === 'i-order') { draft.a.order = e.target.value; review(); }
    else if (/^r\d+-date$/.test(e.target.id)) e.target.dataset.set = '1';
    else if (/^r\d+-freq$/.test(e.target.id)) { const i = e.target.id.match(/\d+/)[0], d = $(`#r${i}-date`); if (!d.dataset.set) d.value = Core.nextDate(draft.groups[i].last, e.target.value, today); }
    });
  sheet.addEventListener('input', e => { if (e.target.id === 'p-month' || e.target.id === 'p-date') planTry(); });
  sheet.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && sheet.querySelector('[data-act=save]')) { e.preventDefault(); save(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && localDay() !== today && !sheet.open) render(); });
  addEventListener('storage', e => { if ((demo || !A.live) && e.key === (demo ? DEMO : KEY) && !sheet.open) { S = store.load(e.key); before = null; render(); } });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  startAccount();
  render();
})();
