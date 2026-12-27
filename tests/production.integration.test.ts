import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { CacheService } from '../server/ops/cache.ts';
import { BackgroundJobQueue, CircuitBreaker, CircuitBreakerOpenError, withTimeout } from '../server/ops/resilience.ts';
import {
  hashPasswordArgon2id,
  isArgon2Hash,
  parseCookies,
  sanitizePayload,
  verifyPasswordWithUpgrade,
} from '../server/ops/security.ts';
import { BackupManager, readJsonWithRollback, writeJsonAtomic } from '../server/ops/backup.ts';
import { paginateArray, parsePagination } from '../server/ops/pagination.ts';
import { latencyTracker, parseOrCreateTraceContext } from '../server/ops/telemetry.ts';
import { matchesStudentClass, mergeLiveClassLists, normalizeClassLevel } from '../src/lib/constants.ts';

test('CacheService supports TTL, hits/misses, and prefix invalidation in memory mode', async () => {
  const cache = new CacheService(10);
  assert.equal(cache.getMode(), 'memory');
  await cache.set('live:classes:1', [{ id: 'c1' }], 10);
  await cache.set('live:classes:2', [{ id: 'c2' }], 10);
  await cache.set('recordings:1', [{ id: 'r1' }], 10);

  const hit = await cache.get<Array<{ id: string }>>('live:classes:1');
  assert.deepEqual(hit, [{ id: 'c1' }]);

  await cache.invalidatePrefix('live:classes');
  assert.equal(await cache.get('live:classes:1'), null);
  assert.deepEqual(await cache.get('recordings:1'), [{ id: 'r1' }]);

  const stats = cache.getStats();
  assert.ok(stats.hits >= 2);
  assert.ok(stats.misses >= 1);
  await cache.close();
});

test('CircuitBreaker opens on consecutive failures and recovers after cooldown', async () => {
  const breaker = new CircuitBreaker('test_service', 2, 60);
  await assert.rejects(() => breaker.execute(async () => { throw new Error('boom'); }));
  await assert.rejects(() => breaker.execute(async () => { throw new Error('boom'); }));
  assert.equal(breaker.getState(), 'OPEN');

  await assert.rejects(
    () => breaker.execute(async () => 'ok'),
    (err: unknown) => err instanceof CircuitBreakerOpenError
  );

  const fallbackResult = await breaker.execute(
    async () => 'ok',
    () => 'degraded'
  );
  assert.equal(fallbackResult, 'degraded');

  await new Promise((r) => setTimeout(r, 75));
  assert.equal(breaker.getState(), 'HALF_OPEN');
  const recovered = await breaker.execute(async () => 'healthy');
  assert.equal(recovered, 'healthy');
  assert.equal(breaker.getState(), 'CLOSED');
});

test('withTimeout aborts slow operations cleanly', async () => {
  await assert.rejects(
    () =>
      withTimeout(
        (signal) =>
          new Promise<string>((resolve, reject) => {
            const t = setTimeout(() => resolve('late'), 500);
            signal.addEventListener('abort', () => {
              clearTimeout(t);
              reject(new Error('aborted'));
            });
          }),
        40,
        'slow_test'
      ),
    (err: Error) => err.name === 'TimeoutError'
  );
});

test('BackgroundJobQueue retries transient failures and completes', async () => {
  const queue = new BackgroundJobQueue(2);
  let tries = 0;
  const job = queue.enqueue(
    'retry_test',
    async () => {
      tries += 1;
      if (tries < 2) throw new Error('transient');
      return { ok: true, tries };
    },
    2
  );

  const deadline = Date.now() + 2500;
  let current = queue.getJob(job.id);
  while (current && current.status !== 'completed' && current.status !== 'failed' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
    current = queue.getJob(job.id);
  }
  assert.equal(current?.status, 'completed');
  assert.equal(tries, 2);
});

test('Argon2id hashes securely and supports legacy scrypt verification with upgrade flag', async () => {
  const secret = 'EduNova@Prod2026!';
  const hashed = await hashPasswordArgon2id(secret);
  assert.equal(isArgon2Hash(hashed), true);

  const ok = await verifyPasswordWithUpgrade(secret, { hash: hashed });
  assert.deepEqual(ok, { valid: true, needsRehash: false });

  const bad = await verifyPasswordWithUpgrade('wrong-pass', { hash: hashed });
  assert.equal(bad.valid, false);

  const salt = crypto.randomBytes(16).toString('hex');
  const legacyHash = crypto.scryptSync(secret, salt, 64).toString('hex');
  const legacyCheck = await verifyPasswordWithUpgrade(secret, { hash: legacyHash, salt });
  assert.deepEqual(legacyCheck, { valid: true, needsRehash: true });
});

test('Injection guard blocks prototype pollution and NoSQL operator keys', () => {
  const protoCheck = sanitizePayload(JSON.parse('{"__proto__":{"admin":true}}'));
  assert.equal(protoCheck.blocked, true);

  const nosqlCheck = sanitizePayload({ query: { $where: '1==1' } });
  assert.equal(nosqlCheck.blocked, true);

  const cleanCheck = sanitizePayload({ title: 'Physics\0Note', nested: { count: 3 } });
  assert.equal(cleanCheck.blocked, false);
  assert.deepEqual(cleanCheck.clean, { title: 'PhysicsNote', nested: { count: 3 } });
});

test('parseCookies parses secure session cookies safely', () => {
  const parsed = parseCookies('foo=bar; edunova_session=abc%2B123; theme=light');
  assert.equal(parsed.edunova_session, 'abc+123');
  assert.equal(parsed.theme, 'light');
});

test('Pagination helper bounds pages and computes metadata accurately', () => {
  const params = parsePagination({ page: '2', limit: '5' });
  const data = Array.from({ length: 12 }, (_, i) => i + 1);
  const res = paginateArray(data, params);
  assert.deepEqual(res.items, [6, 7, 8, 9, 10]);
  assert.deepEqual(res.pagination, { page: 2, limit: 5, total: 12, totalPages: 3, hasMore: true });
});

test('Atomic JSON writes roll back cleanly from .bak and BackupManager snapshots/restores', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'edunova-backup-test-'));
  try {
    const storeFile = path.join(tmpRoot, 'sample.json');
    writeJsonAtomic(storeFile, [{ id: 1 }]);
    writeJsonAtomic(storeFile, [{ id: 1 }, { id: 2 }]);

    // Corrupt primary file and ensure automatic rollback from .bak
    fs.writeFileSync(storeFile, '{corrupt json', 'utf8');
    const recovered = readJsonWithRollback<Array<{ id: number }>>(storeFile, []);
    assert.deepEqual(recovered, [{ id: 1 }]);

    // Snapshot & restore cycle
    const manager = new BackupManager(tmpRoot, 5);
    const snap = manager.createSnapshot('test');
    assert.ok(snap.files.includes('sample.json'));

    writeJsonAtomic(storeFile, [{ id: 999 }]);
    manager.restoreSnapshot(snap.id);
    const afterRestore = readJsonWithRollback<Array<{ id: number }>>(storeFile, []);
    assert.deepEqual(afterRestore, [{ id: 1 }]);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('W3C traceparent parser and P95 latency monitor calculate accurately', () => {
  const incoming = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
  const ctx = parseOrCreateTraceContext(incoming);
  assert.equal(ctx.traceId, '4bf92f3577b34da6a3ce929d0e0e4736');
  assert.equal(ctx.parentSpanId, '00f067aa0ba902b7');
  assert.equal(ctx.spanId.length, 16);

  latencyTracker.reset();
  for (let i = 1; i <= 100; i += 1) {
    latencyTracker.record('GET /api/test', i, 200);
  }
  const summary = latencyTracker.getSummary();
  assert.equal(summary.p50Ms, 50);
  assert.equal(summary.p95Ms, 95);
  assert.equal(summary.p99Ms, 99);
});

test('sharp converts PNG image buffer to valid WebP buffer', async () => {
  const pngBuffer = await sharp({
    create: { width: 32, height: 32, channels: 4, background: { r: 30, g: 120, b: 220, alpha: 1 } },
  })
    .png()
    .toBuffer();

  const webpBuffer = await sharp(pngBuffer).webp({ quality: 82 }).toBuffer();
  assert.equal(webpBuffer.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(webpBuffer.subarray(8, 12).toString('ascii'), 'WEBP');
});

test('Brotli compression shrinks repetitive JSON payloads', () => {
  const sample = Buffer.from(JSON.stringify({ items: Array(120).fill({ name: 'EduNova Live Class', status: 'LIVE' }) }));
  const compressed = zlib.brotliCompressSync(sample);
  assert.ok(compressed.length < sample.length * 0.25);
});

test('mergeLiveClassLists never lets stale LIVE overwrite ENDED/AVAILABLE even across hours of skew', () => {
  type LiveStub = {
    id: string;
    status?: string;
    updatedAt?: string;
    actualEndedAt?: string;
    recordingUrl?: string;
  };
  const fsStaleLive: LiveStub[] = [
    {
      id: 'electro-1',
      status: 'LIVE',
      updatedAt: '2026-12-27T16:00:00.000Z',
    },
    {
      id: 'limits-1',
      status: 'LIVE',
      updatedAt: '2026-12-27T15:30:00.000Z',
    },
  ];
  const srvEnded: LiveStub[] = [
    {
      id: 'electro-1',
      status: 'ENDED',
      actualEndedAt: '2026-12-27T13:44:34.393Z',
      updatedAt: '2026-12-27T13:44:34.393Z',
    },
    {
      id: 'limits-1',
      status: 'ENDED',
      recordingUrl: '/uploads/live_recordings/test.webm',
      actualEndedAt: '2026-12-27T14:17:33.826Z',
      updatedAt: '2026-12-27T14:17:35.560Z',
    },
  ];

  const merged = mergeLiveClassLists(fsStaleLive, srvEnded);
  const electro = merged.find((c) => c.id === 'electro-1');
  const limits = merged.find((c) => c.id === 'limits-1');
  assert.equal(electro?.status, 'ENDED');
  assert.equal(limits?.status, 'AVAILABLE');
  assert.equal(limits?.recordingUrl, '/uploads/live_recordings/test.webm');
});

test('normalizeClassLevel and matchesStudentClass isolate Class 11 from Class 12', () => {
  assert.equal(normalizeClassLevel('11th'), 'class 11');
  assert.equal(normalizeClassLevel('Class 11'), 'class 11');
  assert.equal(normalizeClassLevel('11'), 'class 11');
  assert.equal(matchesStudentClass(['Class 11'], '11th', { allowUnscoped: false }), true);
  assert.equal(matchesStudentClass(['Class 12'], 'Class 11', { allowUnscoped: false }), false);
  assert.equal(matchesStudentClass(['All Classes'], 'Class 11', { allowUnscoped: false }), true);
});

