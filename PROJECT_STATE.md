# StudyFlow - Project State & Architecture

**Project**: StudyFlow (Mobile-first AI-powered Student–Teacher Study Platform)
**Last Updated**: 2026-10-22
**Database**: Firebase Cloud Firestore (`gen-lang-client-0225905077`, db: `ai-studio-0c28906d-4488-46d1-85ca-644f9e09a65b`)
**Auth**: Firebase Authentication (Google Auth + Role profile selector)
**Storage**: Firebase Cloud Storage & Local IndexedDB/Blob media persistence with preview & verification

---

## Autonomous UI/UX & 3D Transformation Master Loop Status

- [x] **UI-001**: Complete UI & Component Audit across Student, Teacher, and Admin flows
- [x] **UI-002**: Design Tokens & Typography Standardization (`Plus Jakarta Sans`, `JetBrains Mono`, zero-pill metadata, 60-30-10 color allocation)
- [x] **UI-003**: 3D Knowledge Universe Hero (`src/components/KnowledgeUniverse3D.tsx`) with Three.js PBR lighting, RoomEnvironment, orbiting subject satellites, and interactive raycasting
- [x] **UI-004**: Student Dashboard Overhaul (`src/components/StudentDashboard.tsx`) with "What should I study now?" hierarchy, Continue Learning progress, active doubt urgency alert, quick action cards, and AI composer
- [x] **UI-005**: Full Dedicated AI Tutor Workspace (`src/components/AITutorView.tsx`) with AI Doubt, 3D Flashcards with shuffle/restart/card flips, and interactive MCQ Quizzes with explanations and celebrations
- [x] **UI-006**: Teacher Command Center & Solution Studio (`src/components/TeacherDashboard.tsx` & `TeacherSolutionModal.tsx`) with webcam/mic recording, simulation fallback, step/formula formatting, and cloud persistence
- [x] **UI-007**: Student Solution Viewer & Question Lightbox (`src/components/DoubtDetailModal.tsx`) with verified faculty badge, HD video player, and helpful feedback loop
- [x] **UI-008**: Ask Doubt Modal Refinement (`src/components/AskDoubtModal.tsx`) with drag-and-drop question photo attachment and progress bar
- [x] **UI-009**: Study Notes & 3D Cell Anatomy Explorer (`src/components/MaterialsView.tsx` & `src/components/CellViewer3D.tsx`) with organelle layer explosion and PBR shading
- [x] **UI-010**: Global Navigation & Micro-Interactions (`src/components/Navbar.tsx` & `src/components/BottomNav.tsx`) with mobile safe-area insets and active indicators
- [x] **UI-011**: Profile & Bookmarks Hub (`src/components/ProfileView.tsx`) with study streak, milestone counters, and type-filtered bookmarks
- [x] **UI-012**: Admin Oversight & Governance (`src/components/AdminDashboard.tsx`) with clean telemetry, content moderation, and access code management

---

## Acceptance Flows Verified
- **FLOW A (Student Doubt -> Teacher Video Solution)**:
  1. Student navigates to "Ask a Doubt", types problem statement, attaches question photo.
  2. Submits doubt -> status `pending` in Firestore `doubts`.
  3. Teacher receives realtime notification and prominent alert in Teacher Dashboard.
  4. Teacher opens doubt -> launches Teacher Solution Studio.
  5. Teacher writes formatted steps + activates webcam/microphone to record HD video explanation.
  6. Teacher previews recorded video -> publishes solution -> status updates to `solved`.
  7. Student receives alert -> opens doubt -> reads steps -> watches teacher video -> marks solution as helpful!
- **FLOW B (Student AI Tutor -> Flashcards -> Quiz)**:
  1. Student asks AI Tutor conceptually or speaks via microphone (transcribed by `gemini-3.5-transcribe`).
  2. Receives educational breakdown + listens via TTS (`gemini-3.8-flash-lite-tts`).
  3. Generates AI flashcards from topic -> studies with 3D flip card -> marks Known/Review.
  4. Generates MCQ quiz with Gemini -> attempts questions -> receives instant scoring & confetti!
