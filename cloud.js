/* Firestore, without a login. Only used when config.js holds a Firebase config.
   Everything lives under links/{code}/, where the code comes from the private link. firestore.rules refuses any other code. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./sync.js'));
  else root.Cloud = make(root.Sync);
})(typeof self !== 'undefined' ? self : this, function (Sync) {
  const VERSION = '13.5.1', URL = `https://www.gstatic.com/firebasejs/${VERSION}/firebase-`;
  const loadSdk = async () => {
    const [app, fs] = await Promise.all(['app', 'firestore'].map(n => import(URL + n + '.js')));
    return { ...app, ...fs };
  };

  /* on: { state(state|null when nothing is saved yet), status({pending, offline}), error(kind, error) } */
  function create(sdk, config, key, on) {
    const db = sdk.initializeFirestore(sdk.initializeApp(config), { localCache: sdk.persistentLocalCache({ tabManager: sdk.persistentMultipleTabManager() }) });
    let stops = [], seen = {}, waiting = 0, timer = null;

    function emit() {
      clearTimeout(timer);
      // One change can touch several collections, so wait a moment and read them together.
      timer = setTimeout(() => {
        if (!Sync.KINDS.every(k => seen[k])) return;
        const offline = Sync.KINDS.some(k => seen[k].fromCache);
        on.status({ pending: waiting > 0 || Sync.KINDS.some(k => seen[k].pending), offline });
        if (!seen.settings.docs.main) return offline ? on.error('unreachable') : on.state(null);
        on.state(Sync.assemble(Object.fromEntries(Sync.KINDS.map(k => [k, seen[k].docs]))));
      }, 80);
    }
    const stop = () => { stops.forEach(f => f()); stops = []; seen = {}; clearTimeout(timer); };
    function listen() {
      stop();
      let failed = false;
      for (const kind of Sync.KINDS) stops.push(sdk.onSnapshot(sdk.collection(db, 'links', key, kind), { includeMetadataChanges: true }, snap => {
        const docs = {}; snap.forEach(d => { docs[d.id] = d.data(); });
        seen[kind] = { docs, fromCache: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites }; emit();
      }, e => { if (failed) return; failed = true; stop(); on.error(e.code === 'permission-denied' ? 'denied' : 'read', e); }));
    }
    listen();

    return {
      retry: listen,
      async write(list) {
        waiting++; emit();
        try {
          await Promise.all(Sync.writes(list).map(docs => {
            const b = sdk.writeBatch(db);
            for (const d of docs) {
              const ref = sdk.doc(db, 'links', key, ...d.path);
              if (!d.data) b.delete(ref); else if (d.fields) b.set(ref, d.data, { mergeFields: d.fields }); else b.set(ref, d.data);
            }
            return b.commit();
          }));
        } catch (e) { on.error('write', e); }
        finally { waiting--; emit(); }
      }
    };
  }
  return { create, loadSdk, VERSION };
});
