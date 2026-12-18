// Supabase Dashboard -> Connect / API Settings.
// Use the Project URL and PUBLISHABLE key (or the legacy anon key).
// NEVER put the service_role key, sb_secret key, database password or access token here.
window.TRIP_CONTROL_CONFIG = Object.freeze({
  supabaseUrl: "",
  supabasePublishableKey: "",
  // Optional: use a locally vendored supabase-js v2 UMD file instead of the CDN.
  supabaseSdkUrl: "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js"
});
