import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();

const arm64Apk = path.join(__dirname, 'WhatsChat-arm64.apk');
const arm32Apk = path.join(__dirname, 'WhatsChat-32bit.apk');
const logoFile = path.join(__dirname, 'logo.png');

app.get('/logo.png', (_req, res) => {
  if (!fs.existsSync(logoFile)) {
    return res.status(404).send('Logo not found.');
  }
  return res.sendFile(logoFile);
});

app.get('/WhatsChat.apk', (_req, res) => {
  if (!fs.existsSync(arm64Apk)) {
    return res.status(404).send('APK not found.');
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  return res.download(arm64Apk, 'WhatsChat.apk');
});

app.get('/WhatsChat-32bit.apk', (_req, res) => {
  if (!fs.existsSync(arm32Apk)) {
    return res.status(404).send('APK not found.');
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  return res.download(arm32Apk, 'WhatsChat-32bit.apk');
});

app.get('/apk-auth', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>WhatsChat · XOG Sign In</title>
  <link rel="icon" type="image/png" href="/logo.png" />
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #000000; color: #ffffff; display: flex; min-height: 100dvh; align-items: center; justify-content: center; padding: 20px; box-sizing: border-box; }
    .card { background: #09090b; border: 1px solid #27272a; max-width: 400px; width: 100%; border-radius: 20px; padding: 28px; box-shadow: 0 12px 32px rgba(0,0,0,.6); text-align: center; }
    .logo { width: 76px; height: 76px; border-radius: 18px; background: #ffffff; display: inline-flex; align-items: center; justify-content: center; overflow: hidden; margin-bottom: 14px; padding: 6px; box-sizing: border-box; }
    .logo img { width: 100%; height: 100%; object-fit: contain; }
    h1 { margin: 0 0 8px; font-size: 22px; color: #ffffff; font-weight: 800; letter-spacing: -0.4px; }
    p { color: #a1a1aa; font-size: 14px; line-height: 1.5; margin: 0 0 18px; }
    .btn { display: block; width: 100%; box-sizing: border-box; background: #ffffff; color: #000000; border: none; text-decoration: none; font-weight: 700; font-size: 15.5px; padding: 14px 18px; border-radius: 999px; cursor: pointer; }
    .btn:disabled { opacity: 0.6; }
    .err { margin-top: 12px; color: #fca5a5; font-size: 13px; background: #27272a; border: 1px solid #3f3f46; padding: 10px; border-radius: 10px; display: none; word-break: break-word; }
    #returnWrap { display: none; margin-top: 14px; }
    .credit { position: fixed; right: 10px; bottom: 4px; font-size: 9.5px; color: #a1a1aa; opacity: 0.55; pointer-events: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo"><img src="/logo.png" alt="XOG" /></div>
    <h1>Sign in to WhatsChat</h1>
    <p id="statusMsg">Continue with Google to sign into your XOG WhatsChat Android app.</p>
    <button id="loginBtn" class="btn" type="button">Continue with Google</button>
    <div id="returnWrap">
      <a id="returnLink" class="btn" href="#">Open WhatsChat App</a>
    </div>
    <div id="errBox" class="err"></div>
  </div>
  <div class="credit">made with arsh saifi</div>
  <script type="module">
    import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
    import { getAuth, GoogleAuthProvider, signInWithPopup } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';

    const app = initializeApp({
      apiKey: "AIzaSyAkZJpHGtupGS32amn3_hGEvP_UlJpD01c",
      appId: "1:352485274709:web:097593aacd2f7caa1510dc",
      authDomain: "the-space-glczw.firebaseapp.com",
      messagingSenderId: "352485274709",
      projectId: "the-space-glczw",
      storageBucket: "the-space-glczw.firebasestorage.app"
    });
    const auth = getAuth(app);
    const btn = document.getElementById('loginBtn');
    const errBox = document.getElementById('errBox');
    const statusMsg = document.getElementById('statusMsg');
    const returnWrap = document.getElementById('returnWrap');
    const returnLink = document.getElementById('returnLink');

    btn.addEventListener('click', async () => {
      errBox.style.display = 'none';
      btn.disabled = true;
      btn.textContent = 'Signing in...';
      try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const result = await signInWithPopup(auth, provider);
        const cred = GoogleAuthProvider.credentialFromResult(result);
        const idToken = cred && cred.idToken ? cred.idToken : '';
        const accessToken = cred && cred.accessToken ? cred.accessToken : '';
        if (!idToken && !accessToken) {
          throw new Error('Could not obtain Google sign-in token.');
        }
        const deepLink = 'whatschat://auth?idToken=' + encodeURIComponent(idToken) + '&accessToken=' + encodeURIComponent(accessToken);
        btn.style.display = 'none';
        statusMsg.textContent = 'Signed in! Returning to WhatsChat...';
        returnLink.href = deepLink;
        returnWrap.style.display = 'block';
        window.location.href = deepLink;
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Continue with Google';
        errBox.textContent = err && err.message ? err.message : String(err);
        errBox.style.display = 'block';
      }
    });
  </script>
</body>
</html>`);
});

app.get('*', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>WhatsChat · XOG APK</title>
  <link rel="icon" type="image/png" href="/logo.png" />
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #000000; color: #ffffff; display: flex; min-height: 100dvh; align-items: center; justify-content: center; padding: 20px; box-sizing: border-box; }
    .card { background: #09090b; border: 1px solid #27272a; max-width: 420px; width: 100%; border-radius: 22px; padding: 28px; box-shadow: 0 12px 32px rgba(0,0,0,.6); text-align: center; }
    .logo { width: 80px; height: 80px; border-radius: 20px; background: #ffffff; display: inline-flex; align-items: center; justify-content: center; overflow: hidden; margin-bottom: 14px; padding: 6px; box-sizing: border-box; }
    .logo img { width: 100%; height: 100%; object-fit: contain; }
    h1 { margin: 0 0 8px; font-size: 24px; color: #ffffff; font-weight: 800; letter-spacing: -0.4px; }
    p { color: #a1a1aa; font-size: 14px; line-height: 1.5; margin: 0 0 20px; }
    .btn { display: block; width: 100%; box-sizing: border-box; background: #ffffff; color: #000000; text-decoration: none; font-weight: 700; font-size: 15.5px; padding: 14px 18px; border-radius: 999px; margin-bottom: 10px; }
    .btn-sec { display: block; width: 100%; box-sizing: border-box; border: 1px solid #27272a; color: #ffffff; background: #141417; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 16px; border-radius: 999px; margin-bottom: 10px; }
    .steps { text-align: left; margin-top: 18px; padding-top: 14px; border-top: 1px solid #27272a; font-size: 13px; color: #a1a1aa; line-height: 1.65; }
    .steps strong { color: #ffffff; }
    .credit { position: fixed; right: 10px; bottom: 4px; font-size: 9.5px; color: #a1a1aa; opacity: 0.55; pointer-events: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo"><img src="/logo.png" alt="XOG" /></div>
    <h1>WhatsChat · XOG <span style="font-size:13px;font-weight:600;opacity:0.7;">v2.0.0</span></h1>
    <p>XOG v2.0.0 Black &amp; White — CameraX photos &amp; video, 20 MB docs, hold-to-record voice notes, FCM push, offline SQLite cache, WebSocket typing, Gemini AI, biometric PIN lock, QR &amp; group admin tools.</p>
    <a class="btn" href="/WhatsChat.apk" download="WhatsChat.apk">Download WhatsChat.apk (v2.0.0 · 64-bit)</a>
    <a class="btn-sec" href="/WhatsChat-32bit.apk" download="WhatsChat-32bit.apk">Older 32-bit Phone APK (v2.0.0)</a>
    <a class="btn-sec" href="https://whatschat-352485274709.asia-east1.run.app">Open Web Version</a>
    <div class="steps">
      <strong>Phone par install kaise karein:</strong><br/>
      1. Upar <em>Download WhatsChat.apk</em> par tap karein.<br/>
      2. Download complete hone par file kholkar <em>Update / Install</em> tap karein.<br/>
      3. Phone OTP, Email ya Google se Sign In karein, aur Settings tab mein DP, Privacy, PIN &amp; Phone Number save karein.
    </div>
  </div>
  <div class="credit">made with arsh saifi</div>
</body>
</html>`);
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => {
  console.log(`APK host running at http://localhost:${port}`);
});
