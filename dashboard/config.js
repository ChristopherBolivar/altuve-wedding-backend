const localDashboard = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
window.WEDDING_SUPABASE_URL = localDashboard
  ? 'http://127.0.0.1:55421'
  : 'https://qfretwtxfkrofoqrkrly.supabase.co';

// Set this to the guest-facing RSVP page once it is ready.
window.WEDDING_RSVP_URL = '';
