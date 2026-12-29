# WhatsChat · XOG `v2.0.0`

A modern, Black & White messaging application built with **React/Vite + TypeScript**, **Express + WebSocket (`ws`) + Gemini AI (`@google/genai`)**, **Cloud Firestore**, and a native **Flutter / Kotlin Android App**.

## Live Links
- **Web App & Backend:** https://whatschat-352485274709.asia-east1.run.app
- **Android APK Download Portal (`v2.0.0`):** https://whatschat-apk-352485274709.asia-east1.run.app

## Key Features
- **Real-Time Messaging:** Instant optimistic sends, offline queue & auto-retry, SQLite + IndexedDB persistent cache, WebSocket typing indicators, read/delivered receipts, replies, edits, delete for everyone/me, reactions (`reactions.<uid>`), starring, pin/archive/mute, message search, and multi-select bulk delete.
- **Camera, Gallery & File Sharing:** Native Android CameraX photo/video capture (front/rear/flash), multi-select gallery with preview captions, up to `20 MB` (65-chunk) document sharing (`PDF, DOC, DOCX, PPT, PPTX, XLS, XLSX, TXT, ZIP`), native download & open, and GPS location sharing.
- **Voice & Audio:** Hold-to-record and hands-free voice notes with waveform playback and `1x` / `1.5x` / `2x` speed controls.
- **Gemini AI Integration:** Server-side `@google/genai` backend (`/api/ai/status`, `/api/ai/assist`) with daily per-user quota tracking in server-only `/ai_quotas`, dedicated AI chat view, summarization, smart replies, translation, grammar fixes, and image/document analysis.
- **Security, Privacy & Groups:** Hardened Firestore security rules (default-deny root fallback, blocked-user enforcement, admin/leave protections, WebRTC call state machine), up to 100-member groups with admin permissions, two-step PIN / biometric app lock, QR profile sharing, chat backup/export, and account deletion.

## Setup
### Web & Backend
```bash
npm install
npm run typecheck
npm run build
# Optional: set GEMINI_API_KEY in environment to enable live Gemini AI
npm start
```

### Android (Flutter)
```bash
cd android_app
flutter pub get
flutter analyze
flutter test
# Configure your own signing keystore before building release APKs
flutter build apk --release --split-per-abi
```

*made with arsh saifi*
