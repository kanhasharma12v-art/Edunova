import { createClient, type RealtimeChannel, type Session, type SupabaseClient } from '@supabase/supabase-js';

// Non-secret public project configuration (provided directly by project settings)
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://caihouvphplxxnopgysv.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_vrhJVh3SixPfB4oOH3Jsrw_aNXWk9oM';

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
}

// --- Auth helpers ---
export async function signInWithSupabaseGoogle(redirectTo?: string) {
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectTo || (typeof window !== 'undefined' ? window.location.origin : undefined),
    },
  });
}

export async function signOutSupabase() {
  return supabase.auth.signOut();
}

export async function getSupabaseSession(): Promise<Session | null> {
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

// --- Storage helper ---
export async function uploadToSupabaseBucket(
  bucket: 'images' | 'whiteboard_images' | 'videos' | 'live_recordings' | 'materials' | 'audio',
  path: string,
  fileOrBlob: File | Blob,
  contentType?: string
): Promise<string> {
  const { error } = await supabase.storage.from(bucket).upload(path, fileOrBlob, {
    contentType: contentType || fileOrBlob.type || 'application/octet-stream',
    upsert: false,
  });
  if (error) {
    throw error;
  }
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

// --- Realtime helper ---
export function subscribeToSupabaseTable(
  table: string,
  onChange: (payload: any) => void,
  filter?: string
): RealtimeChannel {
  const channelName = `realtime:${table}:${filter || 'all'}:${Math.random().toString(36).slice(2, 7)}`;
  const config: Record<string, any> = {
    event: '*',
    schema: 'public',
    table,
  };
  if (filter) {
    config.filter = filter;
  }
  return supabase
    .channel(channelName)
    .on('postgres_changes' as any, config, onChange)
    .subscribe();
}

// --- Safe read-only connection probe ---
export async function probeSupabaseConnection(): Promise<{
  ok: boolean;
  authReachable: boolean;
  error?: string;
}> {
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
    });
    return { ok: res.ok, authReachable: res.ok };
  } catch (err: any) {
    return { ok: false, authReachable: false, error: err?.message || 'Supabase unreachable' };
  }
}
