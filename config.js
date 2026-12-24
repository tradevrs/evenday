/* Leave this as null to keep everything in the browser only.
   To sync, paste the web config from your own Firebase project here (see SETUP.md), like:
   window.EVENDAY_FIREBASE = { apiKey: '...', authDomain: '...', projectId: '...', appId: '...' };
   This config is safe to publish. A service account key is not: never put one here. */
window.EVENDAY_FIREBASE = {
  apiKey: 'AIzaSyBcdxHSeMAUyB56ITZXEUnXZ-Ryso7GgQ4',
  authDomain: 'evenday-a3d77.firebaseapp.com',
  projectId: 'evenday-a3d77',
  appId: '1:209389878978:web:a730a01e748f25777fc55b'
};
/* The folder that every allowed account opens, so they all see the same figures. It grants nothing by itself:
   the rules in Firebase decide who gets in. Use null to give each account its own figures. */
window.EVENDAY_HOME = 'gMNARh58a4dmYNydaYxyruN4fb43';
