import fs from 'fs';
import path from 'path';

export interface FirebasePublicConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId: string;
  oAuthClientId: string;
}

export interface StoredAdminCredentials {
  salt?: string;
  hash: string;
  algorithm?: 'argon2id' | 'scrypt';
  claimedAt: string;
  upgradedAt?: string;
}

export const GEMINI_ENV_CANDIDATES = [
  'GEMINI_API_KEY',
  'GOOGLE_GEMINI_API_KEY',
  'GENAI_API_KEY',
  'GOOGLE_GENAI_API_KEY',
  'GOOGLE_API_KEY',
  'GEMINI_KEY',
  'GEMINI_API',
  'AI_API_KEY',
  'CLOUDBEES_GEMINI_API_KEY',
  'CLOUDBEES_API_KEY',
  'API_KEY',
  'VITE_GEMINI_API_KEY',
  'VITE_GOOGLE_API_KEY',
  'VITE_API_KEY',
  'Gemini API',
  'GEMINI API',
  'GEMINI',
  'Gemini',
  'Gemini API key',
  'GEMINI API KEY',
] as const;

export function sanitizeEnvSecret(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim();
}

export function resolveGeminiApiKey(env: Record<string, string | undefined> = process.env): {
  key: string;
  source: string | null;
} {
  for (const name of GEMINI_ENV_CANDIDATES) {
    const val = sanitizeEnvSecret(env[name]);
    if (val) return { key: val, source: name };
  }
  // Case-insensitive normalized fallback (handles CloudBees / custom casing such as "Api_Key", "Gemini API", etc.)
  for (const envName of Object.keys(env)) {
    const normalized = envName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (
      normalized === 'geminiapikey' ||
      normalized === 'googlegeminiapikey' ||
      normalized === 'genaiapikey' ||
      normalized === 'googlegenaiapikey' ||
      normalized === 'aiapikey' ||
      normalized === 'cloudbeesgeminiapikey' ||
      normalized === 'cloudbeesapikey' ||
      normalized === 'geminiapi' ||
      normalized === 'geminikey' ||
      normalized === 'gemini' ||
      normalized === 'googleapikey' ||
      normalized === 'apikey'
    ) {
      const val = sanitizeEnvSecret(env[envName]);
      if (val) return { key: val, source: envName };
    }
  }
  return { key: '', source: null };
}

export function resolveFirebasePublicConfig(
  rootDir: string,
  env: Record<string, string | undefined> = process.env
): FirebasePublicConfig {
  let fileCfg: Partial<FirebasePublicConfig> = {};
  try {
    const cfgPath = path.resolve(rootDir, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<FirebasePublicConfig>;
    }
  } catch {
    fileCfg = {};
  }

  const pickEnv = (names: string[], fallback?: string): string => {
    for (const name of names) {
      const val = sanitizeEnvSecret(env[name]);
      if (val) return val;
    }
    return String(fallback || '').trim();
  };

  return {
    projectId: pickEnv(['FIREBASE_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID', 'GOOGLE_CLOUD_PROJECT'], fileCfg.projectId),
    appId: pickEnv(['FIREBASE_APP_ID', 'VITE_FIREBASE_APP_ID'], fileCfg.appId),
    apiKey: pickEnv(['FIREBASE_API_KEY', 'VITE_FIREBASE_API_KEY', 'GOOGLE_FIREBASE_API_KEY'], fileCfg.apiKey),
    authDomain: pickEnv(['FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_AUTH_DOMAIN'], fileCfg.authDomain),
    firestoreDatabaseId: pickEnv(
      ['FIREBASE_FIRESTORE_DATABASE_ID', 'VITE_FIREBASE_FIRESTORE_DATABASE_ID', 'FIRESTORE_DATABASE_ID'],
      fileCfg.firestoreDatabaseId
    ),
    storageBucket: pickEnv(['FIREBASE_STORAGE_BUCKET', 'VITE_FIREBASE_STORAGE_BUCKET'], fileCfg.storageBucket),
    messagingSenderId: pickEnv(
      ['FIREBASE_MESSAGING_SENDER_ID', 'VITE_FIREBASE_MESSAGING_SENDER_ID'],
      fileCfg.messagingSenderId
    ),
    measurementId: pickEnv(['FIREBASE_MEASUREMENT_ID', 'VITE_FIREBASE_MEASUREMENT_ID'], fileCfg.measurementId),
    oAuthClientId: pickEnv(['FIREBASE_OAUTH_CLIENT_ID', 'VITE_FIREBASE_OAUTH_CLIENT_ID'], fileCfg.oAuthClientId),
  };
}

export function getEnvAdminCode(env: Record<string, string | undefined> = process.env): string {
  for (const name of ['ADMIN_ACCESS_CODE', 'ADMIN_CODE', 'ADMIN_PASSCODE', 'CLOUDBEES_ADMIN_CODE']) {
    const val = sanitizeEnvSecret(env[name]);
    if (val) return val;
  }
  return '';
}
