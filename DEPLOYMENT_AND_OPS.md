# EduNova Production Operations & Deployment Guide

This guide documents the production capabilities built directly into EduNova's Node.js + Express + Vite + React + Firebase Firestore + Supabase Storage stack, and how external managed services attach via environment variables.

## 1. Built-In Active Capabilities
- **Brotli & Gzip Compression**: Automatic `br` / `gzip` response compression for JSON, JS, CSS, HTML, and SVG responses >= 1 KB (`server/ops/compression.ts`).
- **Two-Tier Caching**: Redis via `ioredis` when `REDIS_URL` is configured, with automatic in-memory LRU + TTL fallback (`server/ops/cache.ts`). Exposed via `X-Cache: HIT|MISS` headers and `/api/health`.
- **Security Hardening**:
  - Argon2id password hashing (`@node-rs/argon2`) for server-managed admin credentials with seamless verification & automatic upgrade of legacy salted `scrypt` hashes.
  - Secure session cookies (`HttpOnly; Secure; SameSite=None; Partitioned`) alongside `Authorization: Bearer` tokens, with CSRF `Origin`/header checks on cookie-authenticated mutations.
  - Sliding-window API rate limiters (`/api` global, stricter limits on `/api/auth` and `/api/ai`).
  - Prototype-pollution & NoSQL-operator injection guard (`__proto__`, `constructor`, `$where`, `$gt`, null bytes).
  - Strict RBAC: `resolveRequesterRole` ignores client-supplied role headers/body fields and trusts only verified server sessions.
- **Image Optimization**: Client-side WebP conversion (`src/lib/imageOptimizer.ts`) plus server-side `sharp` WebP conversion in `/api/upload/media`, paired with `loading="lazy" decoding="async"` across UI images.
- **Resilience & Observability**:
  - `CircuitBreaker` instances wrapping external Gemini, Supabase, and LiveKit calls (`server/ops/resilience.ts`).
  - `AbortController` outbound timeouts + Express request timeout middleware (returns clean `504`).
  - Async `BackgroundJobQueue` with retry & exponential backoff for recording processing and manual backups (`/api/ops/jobs`).
  - Structured JSON logger with automatic secret redaction (`server/ops/logger.ts`).
  - W3C `traceparent` / `X-Request-Id` propagation and optional OTLP/HTTP trace export (`OTEL_EXPORTER_OTLP_ENDPOINT`).
  - Rolling P50 / P95 / P99 latency monitoring per route (`/api/health` and admin `/api/ops/metrics`).
- **Backups & Atomic Rollback**:
  - Atomic JSON writes (`.tmp` -> `.bak` -> rename) with automatic `.bak` rollback if a store file is corrupt on read.
  - Scheduled snapshot backups into `data/backups/<timestamp>/` with retention cleanup and admin restore endpoints (`/api/ops/backups`, `/api/ops/backups/run`, `/api/ops/backups/restore`).

## 2. Health Probes (Load Balancers / Render / Kubernetes)
- Liveness: `GET /api/health/live` -> `{ status: "alive" }`
- Readiness: `GET /api/health/ready` -> `{ status: "ready", cacheMode, heapUsedMb }`
- Detailed Health: `GET /api/health` -> uptime, P95 latency, cache stats, circuit breaker states, backup status

Configure your hosting platform (e.g., Render Health Check Path) to `/api/health/ready`.

## 3. Horizontal Scaling & External Infrastructure
- **Shared Redis**: Set `REDIS_URL=rediss://...` so multiple Node.js instances share cache state instead of using per-instance memory fallback.
- **Load Balancer**: `app.set('trust proxy', 1)` and graceful `SIGTERM`/`SIGINT` shutdown handlers drain active HTTP connections and close Redis cleanly for zero-downtime rolling deploys.
- **OpenTelemetry Collector**: Set `OTEL_EXPORTER_OTLP_ENDPOINT=https://otel-collector.example.com/v1/traces` to ship request spans automatically.
- **Automatic Rollback**: On Render or container orchestrators, enable health-check-gated deployments pointing at `/api/health/ready`. If a new release fails readiness, the platform routes traffic back to the previous healthy deployment; for app data snapshots, admins can restore via `POST /api/ops/backups/restore`.

## 4. Note on Database Engine
EduNova uses **Firebase Firestore (NoSQL)**, **Supabase Storage**, and atomic server-side JSON stores (`data/*.json`). There is no SQL database server in this repository; all Firestore writes are validated via `firestore.rules`, and API inputs are strictly sanitized against injection payloads.

## 5. Verification Commands
- Build frontend bundle: `npm run build`
- Type check: `npm run lint`
- Run production integration tests: `npx tsx --test tests/production.integration.test.ts`
