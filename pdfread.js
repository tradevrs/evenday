/* Reads bank statement PDFs. Everything happens on the device.
   `rows` puts the words on a page back into lines; `analyse` turns lines into payments and checks them against the statement's own totals. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./csv.js'));
  else root.PdfRead = make(root.Statement);
})(typeof self !== 'undefined' ? self : this, function (Statement) {
  const MONEY = /^[-+−–]?\s?(?:\d{1,3}(?:[. \u00a0]\d{3})+|\d+),\d\d$|^[-+−–]?\s?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d\d$/;
  const DATE = /^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}$/;
  const WHO = /^(?:van|naar|ten gunste van|de|à|vers|en faveur de|from|to|von|an)\s*:\s*(.+)$/i;
  const SHOP = /^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s*-\s*\d{1,2}[.:h]\d\d\s*(?:uur|heures?|h)?\s*-\s*(.+)$/i;
  const NOTE = /^(?:mededeling|communication|message|mitteilung)\s*:\s*(.*)$/i;
  const LABEL = /^[^:]{2,30}:/;

  // items: [{ text, x, y, w }] for one page, y going up the page.
  function rows(items) {
    const out = [];
    for (const i of [...items].filter(i => i.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
      let r = out[out.length - 1];
      if (!r || r.y - i.y > 1.2) out.push(r = { y: i.y, cells: [] });
      r.cells.push({ x: i.x, end: i.x + i.w, text: i.text });
    }
    for (const r of out) {
      const cells = [];
      for (const c of r.cells.sort((a, b) => a.x - b.x)) {
        const p = cells[cells.length - 1];
        if (p && c.x - p.end < 5 && !DATE.test(p.text.trim())) { p.text += (c.x - p.end > 1 ? ' ' : '') + c.text; p.end = c.end; } else cells.push({ ...c });
      }
      r.cells = cells.map(c => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() }));
    }
    return out;
  }

  // The figure printed under a heading such as "Nieuw saldo".
  function under(page, re) {
    for (const [i, r] of page.entries()) for (const c of r.cells) if (re.test(c.text))
      for (const s of page.slice(i, i + 4)) if (r.y - s.y < 25) { const v = s.cells.find(k => k !== c && MONEY.test(k.text) && Math.abs(k.end - c.end) < 12); if (v) return v.text; }
    return null;
  }

  const human = s => /[a-z]{3}/i.test(s) && !/\d{5}/.test(s) && !/[a-z0-9]{16}/i.test(s) && s.length <= 60;
  function describe(title, detail, extra) {
    const find = re => { for (const d of detail) { const m = d.match(re); if (m) return m[1].trim(); } return ''; };
    if (/^(kostenafrekening|décompte de frais|decompte de frais)/i.test(title)) return { desc: 'Bank costs', hint: 'Fees' };
    const who = (find(WHO) || find(SHOP) || detail.find(d => !LABEL.test(d)) || title).replace(/\s+-\s+[A-Z]{2}\d{2}[A-Z0-9 ]{8,}$/, '');
    const said = [find(NOTE), extra || ''].find(human) || '';
    const hint = /^(geldopneming|retrait)/i.test(title) ? 'Cash' : /tankbeurt|carburant/i.test(title) ? 'Transport' : null;
    return { desc: Statement.hideNumbers(who) + (said ? ' · ' + Statement.hideNumbers(said) : ''), hint, weak: /^domicili/i.test(title) ? 'Subscriptions' : null };
  }

  function analyse(pages) {
    if (!pages.some(p => p.length)) return { error: 'This PDF has no readable text. It may be a scan or a photo. Download the statement from your bank’s app or website instead.' };
    const found = [], extras = {}; let noteFor = null;
    for (const page of pages) {
      let t = null, lastY = 0;
      for (const r of page) {
        const [first, ...rest] = r.cells, end = r.cells[r.cells.length - 1], annex = first.text.match(/^(?:verrichting|opération) (\d+) (?:van|du) /i);
        if (DATE.test(first.text) && rest.length > 1 && MONEY.test(end.text)) {
          found.push(t = { date: first.text, x: rest[0].x, limit: rest[0].x + (end.x - rest[0].x) * .6, title: rest[0].text, detail: [], raw: end.text }); lastY = r.y; continue;
        }
        if (annex) noteFor = annex[1];
        const said = !t && noteFor && first.text.match(NOTE); if (said) extras[noteFor] = said[1];
        if (!t) continue;
        if (lastY - r.y > 24) { t = null; continue; }
        const c = r.cells.find(c => c.x >= t.x - 4 && c.x < t.limit);
        if (c) { t.detail.push(c.text); lastY = r.y; }
      }
    }
    const top = pages[0], open = under(top, /^(vorig saldo|ancien solde|solde précédent|previous balance|opening balance)/i), close = under(top, /^(nieuw saldo|nouveau solde|new balance|closing balance)/i);
    const dec = Statement.decimalMark(found.map(f => f.raw).concat(open || [], close || []));
    const lines = [];
    for (const f of found) {
      const date = Statement.parseDate(f.date, 'dmy'), amount = Statement.parseAmount(f.raw, dec);
      if (!date || !amount) continue;
      const no = (f.detail.join(' ').match(/(?:verrichting|opération) (\d+)/i) || [])[1];
      lines.push({ date, amount, ...describe(f.title, f.detail, extras[no]) });
    }
    if (!lines.length) return { error: 'I couldn’t find any payments in this PDF. Evenday knows the ING Belgium layout best. A CSV file from your bank will work too.' };
    const from = open && Statement.parseAmount(open, dec), to = close && Statement.parseAmount(close, dec);
    const checked = open && close ? from + lines.reduce((t, l) => t + l.amount, 0) === to : null;
    let last = lines.reduce((m, l) => l.date > m ? l.date : m, '');
    const period = top.map(r => r.cells.map(c => c.text).join(' ').match(/(\d\d\/\d\d\/\d{4})\D+(\d\d\/\d\d\/\d{4})/)).find(Boolean);
    if (period) { const d = Statement.parseDate(period[2], 'dmy'); if (d && d > last) last = d; }
    return { pdf: true, headers: [], orderSure: true, checked, lines, balance: close ? { date: last, amount: to } : null };
  }
  const toLines = (a, kind) => ({ lines: a.lines, skipped: 0, flip: false, allIn: false, balance: kind === 'bank' && a.checked !== false ? a.balance : null });

  // Loads Mozilla's PDF.js, which is stored next to the app, only when a PDF is opened.
  async function read(buffer) {
    let lib;
    try { lib = await import('./pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs'; }
    catch { return { error: 'The PDF reader couldn’t load. Check your connection and try again.' }; }
    let task;
    try {
      task = lib.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false });
      const doc = await task.promise, pages = [];
      for (let n = 1; n <= Math.min(doc.numPages, 200); n++) {
        const page = await doc.getPage(n), text = await page.getTextContent();
        pages.push(rows(text.items.filter(i => i.str).map(i => ({ text: i.str, x: i.transform[4], y: i.transform[5], w: i.width }))));
      }
      return analyse(pages);
    } catch (e) {
      return { error: e && e.name === 'PasswordException' ? 'This PDF is locked with a password. Save a copy without one, then choose that.' : 'This PDF couldn’t be read. Download it again from your bank, or use a CSV file.' };
    } finally { if (task) task.destroy().catch(() => {}); }
  }
  return { rows, analyse, toLines, read };
});
