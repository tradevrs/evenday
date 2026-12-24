/* Works out what changed between two versions of the figures, so only that is sent.
   Pure functions: no network, no screen. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./core.js'));
  else root.Sync = make(root.Core);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  const LISTS = ['tx', 'items', 'debts'], FIELDS = ['version', 'currency', 'dateOrder', 'balance', 'extra', 'strategy', 'rules', 'dismissed', 'savings', 'order', 'asks'];
  const KINDS = ['tx', 'items', 'debts', 'settings', 'marks'];
  const tidy = v => v === undefined ? null : JSON.parse(JSON.stringify(v));
  // Firestore returns keys in its own order, so compare with sorted keys.
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join() + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join() + '}' : JSON.stringify(v ?? null);
  const table = (s, kind) => !s ? {} : kind === 'marks' ? s.marks : kind === 'settings' ? Object.fromEntries(FIELDS.map(f => [f, s[f]])) : Object.fromEntries(s[kind].map(x => [x.id, x]));

  // From `a` to `b`. Pass null as `a` to get everything in `b`.
  function changes(a, b) {
    const out = [];
    for (const kind of KINDS) {
      const x = table(a, kind), y = table(b, kind);
      for (const id of Object.keys(y)) if (!(id in x) || canon(x[id]) !== canon(y[id])) out.push({ kind, id, data: tidy(y[id]) });
      if (kind !== 'settings') for (const id of Object.keys(x)) if (!(id in y)) out.push({ kind, id, data: null });
    }
    return out;
  }
  function apply(state, list) {
    const s = structuredClone(state);
    for (const { kind, id, data } of list) {
      if (kind === 'settings') s[id] = data;
      else if (kind === 'marks') { if (data) s.marks[id] = data; else delete s.marks[id]; }
      else { const i = s[kind].findIndex(x => x.id === id); if (!data) { if (i >= 0) s[kind].splice(i, 1); } else if (i >= 0) s[kind][i] = data; else s[kind].push(data); }
    }
    return s;
  }
  // One write per document. All settings share one document.
  function writes(list, size = 400) {
    const docs = list.filter(c => c.kind !== 'settings').map(c => ({ path: [c.kind, c.id], data: c.data }));
    const set = list.filter(c => c.kind === 'settings');
    if (set.length) docs.unshift({ path: ['settings', 'main'], data: Object.fromEntries(set.map(c => [c.id, c.data])), fields: set.map(c => c.id) });
    const out = []; for (let i = 0; i < docs.length; i += size) out.push(docs.slice(i, i + size));
    return out;
  }
  const assemble = t => ({ ...Core.emptyState(), ...(t.settings.main || {}), ...Object.fromEntries(LISTS.map(k => [k, Object.values(t[k])])), marks: { ...t.marks } });
  const hasFigures = s => !!s && (s.tx.length + s.items.length + s.debts.length > 0 || !!s.balance);
  return { KINDS, changes, apply, writes, assemble, hasFigures };
});
