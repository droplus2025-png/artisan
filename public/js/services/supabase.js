// Single place that creates the Supabase client (anon key only — RLS protects the data).
const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
let client = null;
let pending = null;

export const config = () => window.__APP_CONFIG__ || {};
export const isConfigured = () => !!(config().supabaseUrl && config().supabaseAnonKey);

export async function initSupabase() {
  if (!isConfigured()) return null;
  if (client) return client;
  pending ??= import(/* @vite-ignore */ SDK).then(({ createClient }) => {
    client = createClient(config().supabaseUrl, config().supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    return client;
  });
  return pending;
}

export const sb = () => {
  if (!client) throw new Error('supabase_not_ready');
  return client;
};

export function mediaUrl(path) {
  if (!path) return '';
  return `${config().supabaseUrl}/storage/v1/object/public/artisan-media/${path.split('/').map(encodeURIComponent).join('/')}`;
}
