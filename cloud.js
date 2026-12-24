/* Google sign-in and Firestore. Only used when config.js holds a Firebase config.
   Data lives under users/{your id}/, or users/{home}/ when several accounts share the same figures, and firestore.rules decides who may read it. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./sync.js'));
  else root.Cloud = make(root.Sync);
})(typeof self !== 'undefined' ? self : this, function (Sync) {
  const VERSION = '13.5.1', URL = `https://www.gstatic.com/firebasejs/${VERSION}/firebase-`;
  const loadSdk = async () => {
    const [app, auth, fs] = await Promise.all(['app', 'auth', 'firestore'].map(n => import(URL + n + '.js')));
    return { ...app, ...auth, ...fs };
  };

  /* on: { user(user|null), state(state|null when the account is empty), status({pending, offline}), error(kind, error) } */
  function create(sdk, config, keepOffline, on, home = null) {
    const app = sdk.initializeApp(config), auth = sdk.getAuth(app);
    let db = null, uid = null, stops = [], seen = {}, waiting = 0, timer = null;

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
      db ||= sdk.initializeFirestore(app, { localCache: keepOffline() ? sdk.persistentLocalCache({ tabManager: sdk.persistentMultipleTabManager() }) : sdk.memoryLocalCache() });
      let failed = false;
      for (const kind of Sync.KINDS) stops.push(sdk.onSnapshot(sdk.collection(db, 'users', uid, kind), { includeMetadataChanges: true }, snap => {
        const docs = {}; snap.forEach(d => { docs[d.id] = d.data(); });
        seen[kind] = { docs, fromCache: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites }; emit();
      }, e => { if (failed) return; failed = true; stop(); on.error(e.code === 'permission-denied' ? 'denied' : 'read', e); }));
    }
    sdk.onAuthStateChanged(auth, u => { stop(); uid = u ? home || u.uid : null; on.user(u ? { uid: u.uid, email: u.email } : null); if (u) listen(); });

    return {
      signIn() { const p = new sdk.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return sdk.signInWithPopup(auth, p); },
      retry: listen,
      async write(list) {
        waiting++; emit();
        try {
          await Promise.all(Sync.writes(list).map(docs => {
            const b = sdk.writeBatch(db);
            for (const d of docs) {
              const ref = sdk.doc(db, 'users', uid, ...d.path);
              if (!d.data) b.delete(ref); else if (d.fields) b.set(ref, d.data, { mergeFields: d.fields }); else b.set(ref, d.data);
            }
            return b.commit();
          }));
        } catch (e) { on.error('write', e); }
        finally { waiting--; emit(); }
      },
      async signOut() {
        stop(); await sdk.signOut(auth);
        // Leave no copy behind on this device.
        let clean = true;
        if (db) { await sdk.terminate(db); await sdk.clearIndexedDbPersistence(db).catch(() => { clean = false; }); db = null; }
        return clean;
      }
    };
  }
  return { create, loadSdk, VERSION };
});
