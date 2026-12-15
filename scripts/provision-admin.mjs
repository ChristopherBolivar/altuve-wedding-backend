/**
 * Run with Node 18+. Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in
 * the shell. The existing Auth user ID can also be bound after a manual invite.
 */
const handles = new Set(['courtneybarrios', 'davidaltuve', 'fefe', 'christopherbolivar']);
const [action, handle, identity, redirect] = process.argv.slice(2);
const project = process.env.SUPABASE_URL?.replace(/\/$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

async function api(path, method = 'GET', payload, extra = {}) {
  const response = await fetch(project + path, {
    method, headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...extra },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`Supabase returned ${response.status} for ${method} ${path.split('?')[0]}. ${data?.msg ?? data?.message ?? ''}`);
  }
  return data;
}

async function run() {
  if (!project || !key || !handles.has(handle) || !['invite', 'bind', 'local'].includes(action)) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Use invite HANDLE EMAIL REDIRECT, bind HANDLE AUTH_USER_ID, or local HANDLE EMAIL.');
  }
  const projectUrl = new URL(project);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(projectUrl.hostname);
  if (projectUrl.protocol !== 'https:' && !(loopback && projectUrl.protocol === 'http:')) {
    throw new Error('Use an HTTPS Supabase URL for a remote project.');
  }
  const [slot] = await api('/rest/v1/wedding_admins?select=handle,user_id&handle=eq.' + handle);
  if (!slot) throw new Error('Run the wedding migration before provisioning admins.');
  if (slot.user_id) {
    if (action === 'bind' && slot.user_id === identity) {
      console.log(handle + ' already has this identity.');
      return;
    }
    throw new Error('This slot already has an identity. Remove the old binding before assigning a replacement.');
  }

  let id;
  if (action === 'bind') {
    if (!uuid.test(identity ?? '')) throw new Error('Enter the Auth user UUID.');
    const result = await api('/auth/v1/admin/users/' + identity);
    id = result.id;
  } else {
    if (!identity || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity)) throw new Error('Enter a valid email address.');
    if (action === 'invite') {
      const destination = new URL(redirect);
      if (destination.protocol !== 'https:' || destination.username || destination.password) {
        throw new Error('Use the dashboard’s HTTPS URL for invitations.');
      }
      const result = await api('/auth/v1/invite?redirect_to=' + encodeURIComponent(destination.href), 'POST', { email: identity });
      id = result.id;
    } else {
      const password = process.env.WEDDING_LOCAL_ADMIN_PASSWORD;
      if (!loopback || !password || password.length < 16 || password.length > 72) {
        throw new Error('Local bootstrap requires a loopback Supabase URL and a 16–72 character WEDDING_LOCAL_ADMIN_PASSWORD.');
      }
      const result = await api('/auth/v1/admin/users', 'POST', { email: identity, password, email_confirm: true });
      id = result.id;
    }
  }
  if (!uuid.test(id ?? '')) throw new Error('Supabase Auth did not return a user UUID.');
  const updated = await api('/rest/v1/wedding_admins?handle=eq.' + handle + '&user_id=is.null',
    'PATCH', { user_id: id }, { Prefer: 'return=representation' });
  if (updated?.length !== 1) throw new Error('The slot changed during provisioning. Review the identity binding in Supabase.');
  console.log(`Provisioned ${handle}.`);
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
