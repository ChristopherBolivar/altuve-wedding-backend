const localDashboard = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
window.WEDDING_SUPABASE_URL = localDashboard
  ? 'http://127.0.0.1:55421'
  : 'https://qfretwtxfkrofoqrkrly.supabase.co';

// Guest invitation routes. The hosted address takes effect when DNS and Cloudflare are ready.
window.WEDDING_RSVP_URL = localDashboard
  ? 'http://127.0.0.1:8767/invites/'
  : 'https://altuve-2027.chrisbolivar.dev/invites/';
