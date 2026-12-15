'use strict';

const byId = (id) => document.getElementById(id);
let invitations = [];
let currentPage = 1;
const edge = new URL('/functions/v1/wedding', window.WEDDING_SUPABASE_URL).href;
const sessionKey = 'wedding-admin-token';
let token = sessionStorage.getItem(sessionKey);
let handle = '';

function setToken(value) {
  token = value;
  if (value) sessionStorage.setItem(sessionKey, value);
  else sessionStorage.removeItem(sessionKey);
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers);
  if (token && path !== 'login') headers.set('Authorization', 'Bearer ' + token);
  const response = await fetch(edge + '/api/admin/' + path, { ...options, headers });
  if (!response.ok) {
    if (path !== 'login' && [401, 403].includes(response.status)) {
      setToken(null);
      signedIn(false);
    }
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.error || 'The wedding API request failed.');
    error.status = response.status;
    throw error;
  }
  return response;
}

function node(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function errorMessage(message) {
  const error = byId('error');
  error.textContent = message;
  error.hidden = !message;
  if (message) error.scrollIntoView({ block: 'nearest' });
}

function signedIn(value) {
  byId('login').hidden = value;
  byId('password-setup').hidden = true;
  byId('admin-handle').textContent = value ? '· ' + handle : '';
  byId('dashboard').hidden = !value;
  byId('logout').hidden = !value;
  if (!value) {
    invitations = [];
    currentPage = 1;
    byId('invitations').replaceChildren();
    byId('stats').replaceChildren();
    clearCode();
    byId('feedback').textContent = '';
    byId('create-form').reset();
    byId('content-editor').replaceChildren();
    showPanel(false);
  }
}

async function api(path, method = 'GET', body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  return (await request(path, options)).json();
}

async function action(button, perform) {
  button.disabled = true;
  errorMessage('');
  try {
    await perform();
  } catch (error) {
    errorMessage(error.message);
  } finally {
    button.disabled = false;
  }
}

function clearCode() {
  byId('issued').hidden = true;
  byId('code').value = '';
  byId('invite-link').value = '';
  byId('download-qr').removeAttribute('href');
  const canvas = byId('invite-qr');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}

function inviteLink(code) {
  if (!window.WEDDING_RSVP_URL) return '';
  try {
    const url = new URL(window.WEDDING_RSVP_URL);
    const loopbackHosts = ['127.0.0.1', 'localhost', '[::1]'];
    const loopback = loopbackHosts.includes(location.hostname) && loopbackHosts.includes(url.hostname);
    if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) return '';
    url.pathname = url.pathname.replace(/\/?$/, '/') + encodeURIComponent(code);
    return url.href;
  } catch {
    return '';
  }
}

function showCode(code, invitation) {
  const link = inviteLink(code);
  byId('code-label').textContent = 'Invitation code for ' + invitation.name;
  byId('code').value = code;
  byId('invite-link').value = link;
  byId('invite-link-area').hidden = !link;
  byId('invite-qr-caption').textContent = link
    ? 'Scan to open this guest’s RSVP.'
    : 'Preview QR · scans to the invitation code only until the RSVP page address is set.';
  const qr = qrcode(0, 'M');
  qr.addData(link || code);
  qr.make();
  const canvas = byId('invite-qr');
  const scale = 8;
  const quietZone = 4;
  canvas.width = canvas.height = (qr.getModuleCount() + quietZone * 2) * scale;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  for (let row = 0; row < qr.getModuleCount(); row++) {
    for (let col = 0; col < qr.getModuleCount(); col++) {
      if (qr.isDark(row, col)) context.fillRect((col + quietZone) * scale, (row + quietZone) * scale, scale, scale);
    }
  }
  const download = byId('download-qr');
  download.href = canvas.toDataURL('image/png');
  download.download = 'rsvp-' + invitation.id + (link ? '' : '-preview') + '.png';
  byId('issued').dataset.invitationId = String(invitation.id);
  byId('issued').hidden = false;
  byId('code').focus();
  byId('code').select();
}

function update(invitation) {
  const index = invitations.findIndex((item) => item.id === invitation.id);
  if (index < 0) invitations.unshift(invitation);
  else invitations[index] = invitation;
  renderStats();
  renderInvitations();
}

function renderStats() {
  const guests = invitations.filter((invite) => !invite.archived).flatMap((invite) => invite.guests);
  const totals = [
    ['Invited', guests.length],
    ['Attending', guests.filter((guest) => guest.attending === true).length],
    ['Declined', guests.filter((guest) => guest.attending === false).length],
    ['Pending', guests.filter((guest) => guest.attending === null).length],
  ];
  byId('stats').replaceChildren(...totals.map(([label, total]) => {
    const tile = document.createElement('div');
    tile.append(node('dt', label), node('dd', total));
    return tile;
  }));
}

let deletionTarget = null;
const deleteDialog = byId('delete-dialog');
const deletePhrase = byId('delete-phrase');
const deleteFinal = byId('delete-final');
const deleteCancel = byId('delete-cancel');

function reviewDeletion(invitation) {
  deletionTarget = invitation;
  byId('delete-title').textContent = 'Delete invitation?';
  byId('delete-summary').textContent = invitation.name;
  byId('delete-confirm').hidden = true;
  byId('delete-continue').hidden = false;
  byId('delete-error').hidden = true;
  deletePhrase.value = '';
  deletePhrase.disabled = true;
  deleteFinal.hidden = true;
  deleteFinal.disabled = true;
  deleteDialog.showModal();
}

byId('delete-continue').onclick = () => {
  byId('delete-title').textContent = 'Confirm permanent deletion';
  byId('delete-confirm').hidden = false;
  byId('delete-continue').hidden = true;
  deletePhrase.disabled = false;
  deleteFinal.hidden = false;
  deletePhrase.focus();
};

deleteCancel.onclick = () => deleteDialog.close();
deleteDialog.addEventListener('cancel', (event) => {
  if (deleteCancel.disabled) event.preventDefault();
});
deleteDialog.addEventListener('close', () => { deletionTarget = null; });
deletePhrase.oninput = () => { deleteFinal.disabled = deletePhrase.value !== 'DELETE'; };
byId('delete-form').onsubmit = async (event) => {
  event.preventDefault();
  if (!deletionTarget || deletePhrase.value !== 'DELETE' || deleteFinal.disabled) return;
  const { id, name } = deletionTarget;
  const phrase = deletePhrase.value;
  deleteFinal.disabled = deleteCancel.disabled = deletePhrase.disabled = true;
  const error = byId('delete-error');
  error.hidden = true;
  try {
    await api('invitations/' + id, 'DELETE', { phrase, name });
    invitations = invitations.filter((invite) => invite.id !== id);
    if (byId('issued').dataset.invitationId === String(id)) {
      clearCode();
    }
    deleteDialog.close();
    renderStats();
    renderInvitations();
    byId('feedback').textContent = name + ' was deleted.';
    byId('search').focus();
  } catch (problem) {
    error.textContent = problem.message;
    error.hidden = false;
  } finally {
    deleteCancel.disabled = deletePhrase.disabled = false;
    deleteFinal.disabled = deletePhrase.value !== 'DELETE';
  }
};

function statusBadge(status, tone) {
  const badge = node('span', status);
  badge.className = 'rsvp-status ' + tone;
  return badge;
}

const addressDialog = byId('address-dialog');
const addressForm = byId('address-form');
const addressFields = ['line1', 'line2', 'city', 'region', 'postalCode', 'country'];
let addressPath;

function guestDisplayName(guest) {
  return guest.plusOne ? (guest.companionName || 'Plus-one') : guest.name;
}

async function editAddress(invite, guest) {
  const path = 'invitations/' + invite.id + '/guests/' + guest.id + '/mailing-address';
  const { mailingAddress } = await api(path);
  if (addressDialog.open) return;
  addressPath = path;
  byId('address-guest').textContent = guestDisplayName(guest);
  byId('address-error').hidden = true;
  for (const field of addressFields) addressForm.elements[field].value = mailingAddress[field] || '';
  addressDialog.showModal();
}

const addressCancel = byId('address-cancel');
const addressSave = byId('address-save');
addressCancel.onclick = () => addressDialog.close();
addressDialog.addEventListener('cancel', (event) => {
  if (addressSave.disabled) event.preventDefault();
});
addressDialog.addEventListener('close', () => {
  addressForm.reset();
});
addressForm.onsubmit = async (event) => {
  event.preventDefault();
  if (addressSave.disabled) return;
  const error = byId('address-error');
  error.hidden = true;
  const data = Object.fromEntries(addressFields.map((field) => [field, addressForm.elements[field].value]));
  addressSave.disabled = addressCancel.disabled = true;
  try {
    await api(addressPath, 'PUT', data);
    addressDialog.close();
    byId('feedback').textContent = 'Mailing address saved.';
  } catch (problem) {
    error.textContent = problem.message;
    error.hidden = false;
  } finally {
    addressSave.disabled = addressCancel.disabled = false;
  }
};

function guestResponse(invite, guest, showName) {
  const row = document.createElement('div');
  row.className = 'guest-response';
  const status = guest.attending === null ? 'Pending' : (guest.attending ? 'Attending' : 'Declined');
  if (showName) {
    const heading = node('h3', guestDisplayName(guest));
    row.append(heading);
  }
  const facts = document.createElement('dl');
  facts.className = 'response-facts';
  const entries = [];
  if (showName) entries.push(['RSVP', status]);
  if (guest.meal) entries.push(['Meal', guest.meal]);
  if (guest.dietary) entries.push(['Dietary restrictions', guest.dietary]);
  for (const [label, value] of entries) {
    const fact = document.createElement('div');
    fact.append(node('dt', label), node('dd', value));
    facts.append(fact);
  }
  if (entries.length) row.append(facts);
  const address = node('button', 'Mailing address');
  address.className = 'address-button';
  address.setAttribute('aria-label', 'Mailing address for ' + guestDisplayName(guest));
  address.onclick = () => action(address, () => editAddress(invite, guest));
  row.append(address);
  return row;
}

function invitationDetails(invite) {
  const details = document.createElement('details');
  details.className = 'invitation';
  details.dataset.id = invite.id;
  const namedGuests = invite.guests.filter((guest) => !guest.plusOne);
  const plusOnes = invite.guests.filter((guest) => guest.plusOne);
  const individual = namedGuests.length === 1;
  const attending = individual ? namedGuests[0].attending : null;
  const summary = document.createElement('summary');
  summary.append(node('strong', invite.name));
  const badges = document.createElement('span');
  badges.className = 'invitation-badges';
  const status = individual && attending !== null
    ? (attending ? 'Attending' : 'Declined')
    : (invite.respondedAt ? 'Responded' : 'Pending');
  badges.append(statusBadge(status, attending ? 'accepted' : 'neutral'));
  if (invite.archived) badges.append(statusBadge('Archived', 'neutral'));
  if (plusOnes.length) badges.append(statusBadge(individual ? '+1 included' : plusOnes.length + ' plus-ones', 'neutral'));
  summary.append(badges);
  details.append(summary);

  const body = document.createElement('div');
  body.className = 'invitation-body';
  for (const guest of invite.guests) {
    body.append(guestResponse(invite, guest, !individual || guest.plusOne));
  }
  if (invite.respondedAt) {
    const lastResponse = node('p', 'Last response ');
    lastResponse.className = 'response-time';
    const timestamp = new Date(invite.respondedAt);
    const time = node('time', new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium', timeStyle: 'short',
    }).format(timestamp));
    time.dateTime = timestamp.toISOString();
    lastResponse.append(time);
    body.append(lastResponse);
  }

  if (invite.displayName) {
    const displayName = node('p', 'Display name ');
    displayName.className = 'response-time';
    displayName.append(node('strong', invite.displayName));
    body.append(displayName);
  }

  const actions = document.createElement('div');
  actions.className = 'actions invitation-actions';
  const rename = node('button', individual ? 'Rename guest' : 'Rename');
  const display = node('button', 'Edit display name');
  const archive = node('button', invite.archived ? 'Restore' : 'Archive');
  const qr = node('button', 'Show QR');
  const remove = node('button', 'Delete');
  remove.className = 'danger-link';
  const path = 'invitations/' + invite.id;
  rename.onclick = () => {
    const name = window.prompt(individual ? 'Guest name' : 'Invitation name', invite.name);
    if (name === null || name.trim() === invite.name) return;
    action(rename, async () => update((await api(path, 'PATCH', { name })).invitation));
  };
  display.onclick = () => {
    const displayName = window.prompt('Display name guests will see. Leave blank to use the full name.', invite.displayName || '');
    if (displayName === null || displayName.trim() === (invite.displayName || '')) return;
    action(display, async () => update((await api(path, 'PATCH', { displayName })).invitation));
  };
  archive.onclick = () => action(archive, async () => {
    if (!invite.archived && !window.confirm('Archive this invitation and pause guest access? You can restore it later.')) return;
    update((await api(path, 'PATCH', { archived: !invite.archived })).invitation);
  });
  qr.onclick = () => action(qr, async () => {
    const route = path + '/code';
    try {
      const data = await api(route);
      showCode(data.code, data.invitation);
    } catch (error) {
      if (error.status !== 409) throw error;
      const code = window.prompt('This invitation was created before QR reprints were available. If you saved its original code, paste it here to make its QR. Otherwise, choose Cancel.');
      if (code === null) return;
      const data = await api(route, 'POST', { code });
      showCode(data.code, data.invitation);
    }
  });
  remove.onclick = () => reviewDeletion(invite);
  actions.append(rename, display, archive, qr, remove);
  body.append(actions);
  details.append(body);
  return details;
}

function renderInvitations() {
  const container = byId('invitations');
  const open = new Set(Array.from(container.querySelectorAll('details[open]'), (item) => item.dataset.id));
  const query = byId('search').value.trim().toLowerCase();
  const filter = byId('filter').value;
  const results = invitations.filter((invite) => {
    const names = [invite.name, invite.displayName || '', ...invite.guests.map((guest) => guest.name)];
    if (!names.some((name) => name.toLowerCase().includes(query))) return false;
    if (filter === 'all') return true;
    if (filter === 'archived') return invite.archived;
    if (invite.archived) return false;
    if (filter === 'pending') return !invite.respondedAt;
    if (filter === 'responded') return Boolean(invite.respondedAt);
    return true;
  });
  const pageSize = Number(byId('page-size').value);
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize));
  currentPage = Math.min(currentPage, pageCount);
  const start = (currentPage - 1) * pageSize;
  container.replaceChildren(...results.slice(start, start + pageSize).map((invite) => {
    const details = invitationDetails(invite);
    details.open = open.has(String(invite.id));
    return details;
  }));
  if (!results.length) container.append(node('p', 'No invitations match.'));
  byId('page-range').textContent = results.length
    ? `${start + 1}–${Math.min(start + pageSize, results.length)} of ${results.length}`
    : '0 invitations';
  byId('page-prev').disabled = currentPage === 1;
  byId('page-next').disabled = currentPage === pageCount;
}

async function load() {
  invitations = (await api('invitations')).invitations;
  signedIn(true);
  renderStats();
  renderInvitations();
}

byId('login-form').onsubmit = (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  action(event.submitter, async () => {
    const session = await api('login', 'POST', {
      email: form.elements.email.value,
      password: form.elements.password.value,
    });
    setToken(session.accessToken);
    handle = session.handle;
    form.reset();
    await load();
  });
};

byId('logout').onclick = (event) => action(event.currentTarget, async () => {
  try {
    await api('logout', 'POST', {});
  } finally {
    setToken(null);
    signedIn(false);
  }
});

byId('create-form').onsubmit = (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  action(event.submitter, async () => {
    const fields = new FormData(form);
    const mailingAddress = Object.fromEntries(addressFields.map((field) => [field, fields.get(field)]));
    const data = await api('invitations', 'POST', {
      guestName: fields.get('guestName'), displayName: fields.get('displayName'), plusOne: fields.has('plusOne'), mailingAddress,
    });
    currentPage = 1;
    form.reset();
    byId('feedback').textContent = 'Invitation created.';
    update(data.invitation);
    showCode(data.code, data.invitation);
  });
};

async function copyField(field, label) {
  try {
    await navigator.clipboard.writeText(field.value);
    byId('feedback').textContent = label + ' copied.';
  } catch {
    field.select();
    byId('feedback').textContent = 'Copy the selected ' + label.toLowerCase() + '.';
  }
}
byId('copy').onclick = () => copyField(byId('code'), 'Code');
byId('copy-link').onclick = () => copyField(byId('invite-link'), 'Link');
function firstPage() {
  currentPage = 1;
  renderInvitations();
}

byId('search').oninput = firstPage;
byId('filter').onchange = firstPage;
byId('page-size').onchange = firstPage;
byId('page-prev').onclick = () => {
  currentPage -= 1;
  renderInvitations();
};
byId('page-next').onclick = () => {
  currentPage += 1;
  renderInvitations();
};

async function init() {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const grantType = fragment.get('type');
  const incoming = ['invite', 'recovery'].includes(grantType) && fragment.get('access_token');
  if (incoming || fragment.has('error') || fragment.has('access_token')) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  if (fragment.has('error')) {
    signedIn(false);
    errorMessage('This invitation link expired or could not be used. Request a new link.');
    return;
  }
  if (incoming) setToken(incoming);
  if (!token) {
    signedIn(false);
    return;
  }
  const session = await api('session');
  handle = session.handle;
  if (incoming) {
    byId('login').hidden = true;
    byId('password-setup').hidden = false;
  } else {
    await load();
  }
}

byId('password-form').onsubmit = (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  action(event.submitter, async () => {
    await api('password', 'PUT', { password: form.elements.password.value });
    form.reset();
    await load();
  });
};

byId('export').onclick = (event) => action(event.currentTarget, async () => {
  const response = await request('export.csv');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = 'wedding-rsvps.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

function showPanel(content) {
  byId('guest-panel').hidden = content;
  byId('content-panel').hidden = !content;
  byId('show-guests').setAttribute('aria-pressed', String(!content));
  byId('show-content').setAttribute('aria-pressed', String(content));
}

function fieldLabel(key) {
  const label = key.replace(/([A-Z])/g, ' $1').replace(/\burl\b/gi, 'URL').replace(/\bqr\b/gi, 'QR');
  return label[0].toUpperCase() + label.slice(1);
}

function dateEditor(label, value) {
  const input = document.createElement('input');
  input.type = 'datetime-local';
  input.step = '1';
  input.value = value ? value.slice(0, 19) : '';
  const offset = document.createElement('input');
  offset.placeholder = 'UTC offset, e.g. -04:00';
  offset.setAttribute('aria-label', label.textContent + ' UTC offset');
  offset.pattern = '[+−\\-][0-9]{2}:[0-9]{2}|Z';
  offset.value = value ? value.match(/(Z|[+-]\d{2}:\d{2})$/)?.[0] || '' : '';
  input.addEventListener('input', () => {
    if (input.value && !offset.value) {
      const minutes = -new Date(input.value).getTimezoneOffset();
      const hours = String(Math.floor(Math.abs(minutes) / 60)).padStart(2, '0');
      const remainder = String(Math.abs(minutes) % 60).padStart(2, '0');
      offset.value = (minutes >= 0 ? '+' : '-') + hours + ':' + remainder;
    }
  });
  const group = document.createElement('div');
  group.className = 'date-inputs';
  label.append(input);
  group.append(label, offset);
  return [group, () => input.value ? input.value + offset.value.replace('−', '-') : ''];
}

function storyEditor(label, value) {
  const container = document.createElement('div');
  const editor = document.createElement('div');
  editor.className = 'story-editor';
  const history = document.createElement('div');
  history.className = 'actions story-history';
  const undo = node('button', 'Undo');
  const redo = node('button', 'Redo');
  undo.type = redo.type = 'button';
  history.append(undo, redo);
  container.append(label, editor, history);

  const quill = new Quill(editor, {
    theme: 'snow',
    placeholder: 'Tell your story…',
    modules: {
      history: { userOnly: true },
      toolbar: {
        container: [
          [{ header: [1, 2, 3, false] }, { font: [] }, { size: ['small', false, 'large', 'huge'] }],
          ['bold', 'italic', 'underline', 'strike', { script: 'sub' }, { script: 'super' }],
          [{ color: [] }, { background: [] }, { align: [] }],
          [{ list: 'ordered' }, { list: 'bullet' }, { indent: '-1' }, { indent: '+1' }],
          ['blockquote', 'link', 'image', 'clean'],
        ],
        handlers: {
          image() {
            const value = window.prompt('Enter the HTTPS URL of an image');
            if (!value) return;
            let url;
            try {
              url = new URL(value);
            } catch {
              errorMessage('Enter a valid HTTPS image URL.');
              return;
            }
            if (url.protocol !== 'https:' || url.username || url.password) {
              errorMessage('Enter a valid HTTPS image URL.');
              return;
            }
            const position = this.quill.getSelection(true)?.index ?? this.quill.getLength() - 1;
            this.quill.insertEmbed(position, 'image', url.href, 'user');
            this.quill.setSelection(position + 1);
          },
        },
      },
    },
  });
  quill.root.setAttribute('aria-label', label.textContent);
  quill.root.setAttribute('role', 'textbox');
  quill.root.setAttribute('aria-multiline', 'true');
  if (value) quill.setContents(quill.clipboard.convert({ html: value }), 'silent');
  undo.onclick = () => quill.history.undo();
  redo.onclick = () => quill.history.redo();
  return [container, () => quill.getLength() > 1 ? quill.getSemanticHTML() : ''];
}

function imageEditor(label, value) {
  const container = document.createElement('div');
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/jpeg,image/png,image/gif,image/webp';
  const preview = document.createElement('img');
  preview.className = 'gallery-preview';
  preview.alt = 'Uploaded photo preview';
  const status = node('output', '');
  status.setAttribute('role', 'status');
  let url = value;
  async function show() {
    const oldUrl = preview.src;
    preview.removeAttribute('src');
    if (oldUrl.startsWith('blob:')) URL.revokeObjectURL(oldUrl);
    preview.hidden = true;
    if (!url.startsWith('/api/wedding/images/')) return;
    try {
      const response = await request('images/' + url.split('/').at(-1));
      const src = URL.createObjectURL(await response.blob());
      preview.onload = preview.onerror = () => URL.revokeObjectURL(src);
      preview.src = src;
      preview.hidden = false;
    } catch (error) {
      status.textContent = 'Preview unavailable. ' + error.message;
    }
  }
  show();
  async function upload(file) {
    if (!file) return;
    const form = input.closest('form');
    if (!form) return;
    form.dataset.uploads = Number(form.dataset.uploads || 0) + 1;
    input.disabled = true;
    status.textContent = 'Uploading…';
    try {
      const response = await request('images', {
        method: 'POST', headers: { 'Content-Type': file.type }, body: file,
      });
      url = (await response.json()).url;
      status.textContent = 'Uploaded. Save the gallery to publish this photo.';
      await show();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      form.dataset.uploads = Number(form.dataset.uploads) - 1;
      input.disabled = false;
      input.value = '';
    }
  };
  input.onchange = () => upload(input.files[0]);
  label.textContent = 'Upload photo';
  label.append(input);
  container.append(label, preview, status);
  return [container, () => url, upload];
}

function editorFields(container, schema, values, imageUploads = []) {
  const readers = Object.entries(schema).map(([key, kind]) => {
    if (typeof kind === 'object') {
      const group = document.createElement('fieldset');
      group.append(node('legend', fieldLabel(key)));
      const rows = document.createElement('div');
      rows.className = 'editor-rows';
      const add = node('button', 'Add entry');
      add.type = 'button';
      const readers = new Map();
      function addRow(value) {
        const accordion = key === 'events';
        const row = document.createElement(accordion ? 'details' : 'div');
        row.className = 'editor-row';
        if (accordion) {
          const summary = node('summary', value.title || 'New event');
          row.append(summary);
          row.open = !value.title;
          row.addEventListener('input', () => {
            summary.textContent = read().title || 'New event';
          });
        }
        const uploads = [];
        const read = editorFields(row, kind, value, uploads);
        const remove = node('button', 'Remove entry');
        remove.type = 'button';
        remove.onclick = () => {
          readers.delete(row);
          row.remove();
        };
        row.append(remove);
        if (readers.size < 40) {
          readers.set(row, read);
          rows.append(row);
          return uploads[0];
        }
      }
      values[key].forEach(addRow);
      add.onclick = () => addRow({});
      if (key === 'photos' && kind.url === 'image') {
        const drop = document.createElement('div');
        drop.className = 'gallery-drop';
        const instructions = node('p', 'Drop photos here or choose files.');
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.multiple = true;
        picker.accept = 'image/jpeg,image/png,image/gif,image/webp';
        picker.setAttribute('aria-label', 'Choose gallery photos');
        const notice = node('p', '');
        notice.setAttribute('role', 'status');
        async function addFiles(files) {
          const form = group.closest('form');
          if (!files.length || picker.disabled) return;
          const accepted = Array.from(files).slice(0, 40 - readers.size);
          const uploads = accepted.map((file) => [file, addRow({})]);
          picker.disabled = add.disabled = true;
          form.dataset.uploads = Number(form.dataset.uploads || 0) + 1;
          try {
            for (const [file, upload] of uploads) await upload(file);
            notice.textContent = uploads.length === files.length
              ? 'Add alt text and captions, then save the section.'
              : 'The gallery allows up to 40 photos.';
          } finally {
            form.dataset.uploads = Number(form.dataset.uploads) - 1;
            picker.disabled = add.disabled = false;
            picker.value = '';
          }
        }
        picker.onchange = () => addFiles(picker.files);
        drop.ondragover = (event) => {
          event.preventDefault();
          drop.classList.add('dragging');
        };
        drop.ondragleave = () => drop.classList.remove('dragging');
        drop.ondrop = (event) => {
          event.preventDefault();
          drop.classList.remove('dragging');
          addFiles(event.dataTransfer.files);
        };
        drop.append(instructions, picker, notice);
        group.append(drop);
      }
      group.append(rows, add);
      container.append(group);
      return () => [key, Array.from(readers.values(), (read) => read())];
    }
    const name = kind === 'datetime' ? {
      startsAt: container.closest('details.editor-row') ? 'Start date and time' : 'Wedding date and time',
      endsAt: 'End date and time',
      calendarEndsAt: 'Calendar end date and time',
    }[key] : null;
    const label = node('label', name || (key === 'alt' ? 'Alt text' : fieldLabel(key)));
    const custom = { datetime: dateEditor, rich: storyEditor, image: imageEditor }[kind];
    if (custom) {
      const [element, read, upload] = custom(label, values[key] || '');
      if (upload) imageUploads.push(upload);
      container.append(element);
      return () => [key, read()];
    }
    const input = document.createElement(kind === 'long' ? 'textarea' : 'input');
    input.value = values[key] || '';
    input.maxLength = { long: 2500, url: 2000 }[kind] || 250;
    if (kind === 'url') {
      input.type = 'url';
      input.placeholder = 'https://';
    }
    if (kind === 'color') {
      input.type = 'color';
      input.value = values[key] || '#aabbcc';
    }
    label.append(input);
    container.append(label);
    return () => [key, input.value];
  });
  return () => Object.fromEntries(readers.map((read) => read()));
}

byId('show-guests').onclick = () => showPanel(false);
byId('show-content').onclick = (event) => action(event.currentTarget, async () => {
  const editor = byId('content-editor');
  if (!editor.hasChildNodes()) {
    const { sections, content } = await api('content');
    for (const [key, [title, schema]] of Object.entries(sections)) {
      const section = document.createElement('details');
      const form = document.createElement('form');
      const read = editorFields(form, schema, content[key]);
      const save = node('button', 'Save section');
      save.className = 'primary';
      const status = node('output', '');
      status.setAttribute('role', 'status');
      form.append(save, status);
      form.onsubmit = (submission) => {
        submission.preventDefault();
        status.textContent = '';
        action(save, async () => {
          if (Number(form.dataset.uploads)) throw new Error('Wait for the gallery uploads to finish.');
          await api('content/' + key, 'PUT', read());
          status.textContent = 'Saved.';
        });
      };
      section.append(node('summary', title), form);
      editor.append(section);
    }
  }
  showPanel(true);
});

init().catch((error) => {
  signedIn(false);
  errorMessage(error.message);
});
