# EduNova Live Class System — Deployment, Scaling & Operations Guide

## 1. Environment Variables (`.env`)
Copy `.env.example` to `.env` (or configure via AI Studio **Settings > Secrets**):

- `GEMINI_API_KEY`: Server-side key powering AI Tutor, AI Automatic Lecture Notes (`POST /api/notes/generate`), and AI Smart Whiteboard (`POST /api/notes/smart-board`).
- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`: **LiveKit SFU** server credentials (powers 100+ concurrent live classrooms with adaptive streaming, simulcast, dynacast, and **built-in TURN/TLS** — no separate TURN server required).
- `TURN_SERVER_URLS`, `TURN_SERVER_USERNAME`, `TURN_SERVER_CREDENTIAL`: Optional — only needed if running without LiveKit.
- `ADMIN_ACCESS_CODE`: Required server-side secret for Admin Console login (no hardcoded default; never expose in frontend `VITE_*` variables). Teachers sign in strictly using unique hashed assignment codes issued by Admin.

## 2. Database & Rules Deployment
- Firestore Database ID is configured in `firebase-applet-config.json`.
- Review and harden `firestore.rules` before broad public launch — especially replacing open `liveClasses` / `lectureNotes` rules with Firebase Auth custom-claim checks once teachers and admins sign in via Firebase Auth UIDs instead of server-code sessions.
- Deploy rules with: `firebase deploy --only firestore:rules`

## 3. Scaling to 100+ Concurrent Students (SFU Architecture)
EduNova automatically connects classrooms via **LiveKit SFU** whenever `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are set on the server (with automatic fallback to the built-in WebRTC engine if unset):
1. Deploy a LiveKit SFU cluster (or managed LiveKit Cloud).
2. Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` on the server (Settings → Secrets).
3. No separate `coturn` / TURN server setup is required — LiveKit provides its own built-in TURN relay.
4. Move recording storage from local `/public/uploads/live_recordings` to private object storage (Google Cloud Storage / S3) with signed short-lived playback URLs and lifecycle retention rules.
5. Run staggered load tests at 10, 25, 50, and 100 concurrent participants measuring audio latency, board sync latency, server CPU, and memory.

## 4. Recording Storage & Cost Planning (per 2-hour lecture)
- Audio only: ~90 MB
- Low quality (240p–360p): ~450 MB
- Standard quality (480p): ~900 MB
- High quality (720p): ~1.8 GB

## 5. Verification & Recovery Checklist
- Verify `GET /api/health` returns `ok: true` with expected `aiConfigured`, `sfuConfigured`, and storage usage.
- Test Google Sign-In on both dev and shared domains, confirming `ais-dev-*` and `ais-pre-*` appear in Firebase Authentication **Authorized Domains**.
- Test microphone/camera release after leaving or ending class on Android Chrome and iOS Safari.
- Test whiteboard read-only enforcement for students and teacher undo/redo/page sync.
- Verify AI Lecture Notes remain `AI Generated • Pending Review` until explicitly approved by the teacher.
- Schedule regular Firestore exports and recording bucket backups; test restore quarterly.
