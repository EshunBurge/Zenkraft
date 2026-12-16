/* Storage adapter.
 * Default: localStorage on this device (works offline, no account).
 * Optional: Firebase (anonymous sign-in + Firestore) when window.ZENKRAFT_FIREBASE is set in firebase-config.js.
 * Only the learner's own plans and progress are stored. No scores are ever compared with anyone else.
 */
(function () {
  "use strict";
  var KEY = "zenkraft:v1";

  function readLocal() {
    try { return JSON.parse(localStorage.getItem(KEY)) || { spaces: [] }; }
    catch (e) { return { spaces: [] }; }
  }
  function writeLocal(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* storage may be unavailable; app still works */ }
  }

  var cloud = null; // { save(data), load() }

  function initFirebase() {
    var cfg = window.ZENKRAFT_FIREBASE;
    if (!cfg) return Promise.resolve();
    var base = "https://www.gstatic.com/firebasejs/10.12.2/";
    return Promise.all([
      import(base + "firebase-app.js"),
      import(base + "firebase-auth.js"),
      import(base + "firebase-firestore.js")
    ]).then(function (m) {
      var app = m[0].initializeApp(cfg), auth = m[1].getAuth(app), db = m[2].getFirestore(app);
      return m[1].signInAnonymously(auth).then(function (cred) {
        var ref = m[2].doc(db, "learners", cred.user.uid);
        cloud = {
          save: function (data) { return m[2].setDoc(ref, { data: JSON.stringify(data), updated: Date.now() }); },
          load: function () { return m[2].getDoc(ref).then(function (s) { return s.exists() ? JSON.parse(s.data().data) : null; }); }
        };
      });
    }).catch(function () { cloud = null; });
  }

  window.ZenStore = {
    data: readLocal(),
    ready: function () {
      var self = this;
      return initFirebase().then(function () {
        if (!cloud) return;
        return cloud.load().then(function (remote) {
          if (remote && remote.spaces && remote.spaces.length >= self.data.spaces.length) { self.data = remote; writeLocal(remote); }
        });
      }).catch(function () {});
    },
    save: function () {
      writeLocal(this.data);
      if (cloud) cloud.save(this.data).catch(function () {});
    }
  };
})();
