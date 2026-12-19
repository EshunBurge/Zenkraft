// Runtime configuration. Edit this file (or replace it at deploy time); no build step is involved.
//  apiBase  : "" when the static files and /api are served from the same origin (Vercel). On GitHub Pages or any
//             static host, set it to your Vercel deployment, e.g. "https://zenkraft.vercel.app", and add the
//             static site's origin to ALLOWED_ORIGINS on that deployment.
//  firebase : the web app config from Firebase console > Project settings > Your apps. Leave null to run in
//             on-device mode (accounts and data stay in this browser; AI features still need the API).
window.ZENKRAFT_CONFIG = {
  apiBase: "",
  firebase: null,
  // firebase: { apiKey: "...", authDomain: "...", projectId: "...", storageBucket: "...", appId: "..." },
};
