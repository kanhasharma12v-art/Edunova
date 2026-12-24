import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  'https://caihouvphplxxnopgysv.supabase.co'
).replace(/\/+$/, '');

export const SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_vrhJVh3SixPfB4oOH3Jsrw_aNXWk9oM';

export const SUPABASE_JWKS_URL =
  process.env.SUPABASE_JWKS_URL || `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`;

function getSecretKey(): string {
  return (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
}

export function isSupabaseSecretConfigured(): boolean {
  return Boolean(getSecretKey());
}

let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminKey = '';

/**
 * Returns a server-only Supabase admin client if SUPABASE_SECRET_KEY is configured.
 * Returns null if no secret key has been added yet (safe fallback mode).
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  const secretKey = getSecretKey();
  if (!secretKey) return null;
  if (cachedAdminClient && cachedAdminKey === secretKey) {
    return cachedAdminClient;
  }
  cachedAdminKey = secretKey;
  cachedAdminClient = createClient(SUPABASE_URL, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedAdminClient;
}

/**
 * Uploads a binary Buffer to a Supabase Storage bucket when SUPABASE_SECRET_KEY is set.
 * Returns the public URL on success, or null to let the server fall back to local disk.
 */
export async function uploadBufferToSupabaseStorage(params: {
  bucket: string;
  objectPath: string;
  buffer: Buffer;
  contentType: string;
}): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const { error } = await admin.storage.from(params.bucket).upload(params.objectPath, params.buffer, {
    contentType: params.contentType,
    upsert: false,
  });
  if (error) {
    console.warn(`Supabase Storage upload failed (${params.bucket}/${params.objectPath}):`, error.message);
    return null;
  }
  const { data } = admin.storage.from(params.bucket).getPublicUrl(params.objectPath);
  return data.publicUrl || null;
}

/**
 * Read-only health probe for Supabase Auth, JWKS, and server key status.
 * Never returns any secrets.
 */
export async function getSupabaseHealth(): Promise<{
  ok: boolean;
  url: string;
  authReachable: boolean;
  jwksReachable: boolean;
  storageServerUploadsEnabled: boolean;
}> {
  let authReachable = false;
  let jwksReachable = false;
  try {
    const [authRes, jwksRes] = await Promise.all([
      fetch(`${SUPABASE_URL}/auth/v1/health`, {
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
      }),
      fetch(SUPABASE_JWKS_URL),
    ]);
    authReachable = authRes.ok;
    jwksReachable = jwksRes.ok;
  } catch {
    // leave false
  }
  return {
    ok: authReachable && jwksReachable,
    url: SUPABASE_URL,
    authReachable,
    jwksReachable,
    storageServerUploadsEnabled: isSupabaseSecretConfigured(),
  };
}
