import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  getEnvAdminCode,
  resolveFirebasePublicConfig,
  resolveGeminiApiKey,
  sanitizeEnvSecret,
} from '../server/ops/runtimeConfig.ts';

test('resolveGeminiApiKey fetches API key from GEMINI_API_KEY, API_KEY, and CloudBees env vars cleanly', () => {
  assert.deepEqual(resolveGeminiApiKey({ GEMINI_API_KEY: ' "AIzaPrimaryKey" ' }), {
    key: 'AIzaPrimaryKey',
    source: 'GEMINI_API_KEY',
  });

  assert.deepEqual(resolveGeminiApiKey({ API_KEY: 'AIzaFromGenericApiKey' }), {
    key: 'AIzaFromGenericApiKey',
    source: 'API_KEY',
  });

  assert.deepEqual(resolveGeminiApiKey({ CLOUDBEES_API_KEY: 'AIzaFromCloudBees' }), {
    key: 'AIzaFromCloudBees',
    source: 'CLOUDBEES_API_KEY',
  });

  assert.deepEqual(resolveGeminiApiKey({ Custom_Api_Key: 'AIzaNormalizedCase' }), {
    key: '',
    source: null,
  });

  assert.deepEqual(resolveGeminiApiKey({ Api_Key: 'AIzaMixedCaseApiKey' }), {
    key: 'AIzaMixedCaseApiKey',
    source: 'Api_Key',
  });

  assert.equal(sanitizeEnvSecret(`'secret-123'`), 'secret-123');
});

test('resolveFirebasePublicConfig applies runtime env overrides over firebase-applet-config.json fallback', () => {
  const rootDir = path.resolve(process.cwd());
  const defaultCfg = resolveFirebasePublicConfig(rootDir, {});
  assert.ok(defaultCfg.projectId.length > 0);
  assert.ok(defaultCfg.firestoreDatabaseId.length > 0);

  const overridden = resolveFirebasePublicConfig(rootDir, {
    FIREBASE_PROJECT_ID: 'custom-cloudbees-project',
    FIREBASE_API_KEY: 'AIzaOverrideKey',
  });
  assert.equal(overridden.projectId, 'custom-cloudbees-project');
  assert.equal(overridden.apiKey, 'AIzaOverrideKey');
  assert.equal(overridden.firestoreDatabaseId, defaultCfg.firestoreDatabaseId);
});

test('getEnvAdminCode reads ADMIN_ACCESS_CODE and supported aliases cleanly', () => {
  assert.equal(getEnvAdminCode({ ADMIN_ACCESS_CODE: ' "MyAdminCode#2026" ' }), 'MyAdminCode#2026');
  assert.equal(getEnvAdminCode({ CLOUDBEES_ADMIN_CODE: 'CBAdmin99' }), 'CBAdmin99');
  assert.equal(getEnvAdminCode({}), '');
});
