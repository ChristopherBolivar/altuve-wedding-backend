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
    invitePhotoObserver.disconnect();
    byId('invitations').replaceChildren();
    byId('stats').replaceChildren();
    clearCode();
    byId('feedback').textContent = '';
    byId('create-form').reset();
    byId('new-invitation').open = byId('invitation-list').open = false;
    byId('content-editor').replaceChildren();
    showPanel(false);
    window.resetRsvpBuilder?.();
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
  const dialog = byId('issued');
  if (dialog.open) dialog.close();
  delete dialog.dataset.invitationId;
  byId('qr-feedback').textContent = '';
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
  byId('invite-qr-title').textContent = 'QR code for ' + invitation.name;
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
  byId('qr-feedback').textContent = '';
  if (!byId('issued').open) byId('issued').showModal();
}

function update(invitation) {
  const index = invitations.findIndex((item) => item.id === invitation.id);
  if (index < 0) invitations.unshift(invitation);
  else {
    const previous = new Map(invitations[index].guests.map(guest => [guest.id, guest]));
    for (const guest of invitation.guests) {
      const saved = previous.get(guest.id);
      for (const field of ['relationship', 'partyRole']) {
        if (saved && !Object.hasOwn(guest, field)) guest[field] = saved[field];
      }
    }
    invitations[index] = invitation;
  }
  renderStats();
  renderInvitations();
}

function rsvpStatus(guest) {
  return guest.rsvpStatus || (guest.attending === null ? 'pending' : guest.attending ? 'attending' : 'declined');
}

const rsvpLabels = { pending: 'Pending', attending: 'Attending', declined: 'Declined', tentative: 'Tentative' };

function renderStats() {
  const guests = invitations.filter((invite) => !invite.archived).flatMap((invite) => invite.guests);
  const totals = [
    ['Invited', 'active', guests.length],
    ...['attending', 'declined', 'tentative', 'pending'].map(status =>
      [rsvpLabels[status], status, guests.filter(guest => rsvpStatus(guest) === status).length]),
  ];
  byId('stats').replaceChildren(...totals.map(([label, filter, total]) => {
    const tile = document.createElement('div');
    const link = node('a', label);
    link.href = '#invitation-list';
    link.setAttribute('aria-label', label + ', ' + total + (total === 1 ? ' guest' : ' guests') + '. View invitations');
    link.onclick = event => {
      event.preventDefault();
      const list = byId('invitation-list');
      list.open = true;
      byId('search').value = '';
      byId('guest-group').value = '';
      byId('filter').value = filter;
      firstPage();
      list.scrollIntoView({ block: 'start' });
      byId('filter').focus({ preventScroll: true });
    };
    const term = node('dt', '');
    term.append(link);
    tile.append(term, node('dd', total));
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

const addressLabels = {
  mobilePhone: ['Mobile number (optional)', 40],
  line1: ['Street address', 160],
  line2: ['Apartment, suite, etc.', 160],
  city: ['City', 100],
  region: ['State or region', 100],
  postalCode: ['ZIP or postal code', 24],
  country: ['Country', 100],
};
const addressFields = Object.keys(addressLabels);

const relationshipGroups = {
  'Immediate family': {
    spouse: 'Spouse', partner: 'Partner', parent: 'Parent', mother: 'Mother', father: 'Father',
    stepparent: 'Stepparent', sibling: 'Sibling', sister: 'Sister', brother: 'Brother', child: 'Child',
    daughter: 'Daughter', son: 'Son', stepchild: 'Stepchild',
  },
  'Extended family': {
    grandparent: 'Grandparent', grandmother: 'Grandmother', grandfather: 'Grandfather',
    grandchild: 'Grandchild', granddaughter: 'Granddaughter', grandson: 'Grandson',
    aunt: 'Aunt', uncle: 'Uncle', cousin: 'Cousin', niece: 'Niece', nephew: 'Nephew',
  },
  'In-laws': {
    'in-law': 'In-law', 'mother-in-law': 'Mother-in-law', 'father-in-law': 'Father-in-law',
    'sister-in-law': 'Sister-in-law', 'brother-in-law': 'Brother-in-law',
    'daughter-in-law': 'Daughter-in-law', 'son-in-law': 'Son-in-law',
  },
  Other: { friend: 'Friend', other: 'Other (write in)' },
};
const familyGroups = new Map();
const guestGroup = byId('guest-group');
for (const [group, relationships] of Object.entries(relationshipGroups)) {
  if (group === 'Other') continue;
  const values = new Set(Object.keys(relationships));
  familyGroups.set(group, values);
  const options = document.createElement('optgroup');
  options.label = group;
  options.append(new Option('All ' + group.toLowerCase(), group));
  for (const [value, label] of Object.entries(relationships)) options.append(new Option(label, value));
  guestGroup.append(options);
}
const familyRelationships = new Set([...familyGroups.values()].flatMap(group => [...group]));
const relationshipPeople = { bride: 'Bride', groom: 'Groom', both: 'Both' };
const relationshipFields = ['relationship', 'relationshipTo', 'relationshipOther', 'partyRole', 'partyRoleOther'];
const partyRoles = {
  guest: 'Guest', 'maid-of-honor': 'Maid of honor', 'matron-of-honor': 'Matron of honor', 'best-man': 'Best man',
  bridesmaid: 'Bridesmaid', groomsman: 'Groomsman', 'flower-girl': 'Flower girl',
  'ring-bearer': 'Ring bearer', usher: 'Usher', officiant: 'Officiant', other: 'Other (write in)',
};

function relationshipField(labelText, name, control) {
  const label = node('label', labelText);
  control.name = name;
  label.append(control);
  return label;
}

const relationship = document.createElement('select');
relationship.setAttribute('aria-label', 'Relationship to the couple');
relationship.required = true;
relationship.append(new Option('Choose relationship', ''));
for (const [group, options] of Object.entries(relationshipGroups)) {
  const list = document.createElement('optgroup');
  list.label = group;
  for (const [value, label] of Object.entries(options)) list.append(new Option(label, value));
  relationship.append(list);
}
const relationshipTo = document.createElement('select');
relationshipTo.setAttribute('aria-label', 'Related to');
relationshipTo.append(new Option('Choose person', ''));
for (const [value, label] of Object.entries(relationshipPeople)) relationshipTo.append(new Option(label, value));
const relationshipOther = document.createElement('input');
relationshipOther.maxLength = 100;
const relatedToField = relationshipField('Related to', 'relationshipTo', relationshipTo);
const otherRelationshipField = relationshipField('Specify relationship', 'relationshipOther', relationshipOther);
const partyRole = document.createElement('select');
partyRole.setAttribute('aria-label', 'Wedding party role');
partyRole.required = true;
for (const [value, label] of Object.entries(partyRoles)) partyRole.append(new Option(label, value));
const partyRoleOther = document.createElement('input');
partyRoleOther.maxLength = 100;
const otherPartyRoleField = relationshipField('Specify wedding party role', 'partyRoleOther', partyRoleOther);
byId('invite-relationship').append(
  relationshipField('Relationship to the couple', 'relationship', relationship),
  relatedToField, otherRelationshipField,
  relationshipField('Wedding party role', 'partyRole', partyRole), otherPartyRoleField,
);

function syncRelationship() {
  relatedToField.hidden = relationshipTo.disabled = !relationship.value;
  relationshipTo.required = Boolean(relationship.value);
  otherRelationshipField.hidden = relationshipOther.disabled = relationship.value !== 'other';
  relationshipOther.required = relationship.value === 'other';
  otherPartyRoleField.hidden = partyRoleOther.disabled = partyRole.value !== 'other';
  partyRoleOther.required = partyRole.value === 'other';
}
relationship.onchange = partyRole.onchange = syncRelationship;
byId('create-form').addEventListener('reset', () => queueMicrotask(syncRelationship));
syncRelationship();

function guestDisplayName(guest) {
  return guest.plusOne ? (guest.companionName || 'Plus-one') : guest.name;
}

function languageFields(parent, required = false) {
  const preferred = document.createElement('select');
  preferred.setAttribute('aria-label', 'Preferred language');
  preferred.append(new Option(required ? 'Choose a language' : 'Use guest’s browser', ''), new Option('English', 'en'), new Option('Spanish', 'es'));
  const languages = document.createElement('fieldset');
  languages.className = 'invite-language-options';
  languages.append(node('legend', 'Languages spoken'));
  const choices = {};
  for (const [value, text] of [['en', 'English'], ['es', 'Spanish']]) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'languagesSpoken';
    input.value = value;
    const label = node('label', text);
    label.className = 'checkbox';
    label.prepend(input);
    choices[value] = input;
    languages.append(label);
  }
  const preferenceField = relationshipField('Preferred language', 'preferredLanguage', preferred);
  function validateSpoken() {
    if (!required) return;
    const selected = Object.keys(choices).filter(value => choices[value].checked);
    choices.en.setCustomValidity(selected.length ? '' : 'Choose at least one language spoken.');
    preferenceField.hidden = preferred.disabled = selected.length < 2;
    preferred.required = selected.length === 2;
    if (selected.length < 2) preferred.value = '';
  }
  for (const input of Object.values(choices)) input.onchange = validateSpoken;
  validateSpoken();
  parent.append(languages, preferenceField);
  return {
    validateSpoken,
    fill(data) {
      preferred.value = data.preferredLanguage ?? '';
      for (const [value, input] of Object.entries(choices)) input.checked = data.languagesSpoken?.includes(value) ?? false;
    },
  };
}

function readLanguageFields(formData) {
  return {
    preferredLanguage: formData.get('preferredLanguage') ?? '',
    languagesSpoken: formData.getAll('languagesSpoken'),
  };
}

const inviteForm = byId('create-form');
const inviteLanguages = languageFields(byId('invite-languages'), true);
const { guestName, displayName } = inviteForm.elements;
let customDisplayName = false;
guestName.oninput = () => {
  if (!customDisplayName) displayName.value = guestName.value.trim();
};
displayName.oninput = () => { customDisplayName = Boolean(displayName.value.trim()); };
displayName.onblur = () => {
  if (!customDisplayName) displayName.value = guestName.value.trim();
};
inviteForm.addEventListener('reset', () => queueMicrotask(() => {
  customDisplayName = false;
  inviteLanguages.validateSpoken();
}));

function guestDetailsEditor(invite, guest, individual) {
  const form = document.createElement('form');
  form.className = 'guest-details-form';
  const fields = document.createElement('fieldset');
  fields.disabled = true;
  const grid = document.createElement('div');
  grid.className = 'guest-fields';
  const definitions = {
    name: ['Guest name', 120],
    ...(individual ? { displayName: ['Display name (optional)', 120] } : {}),
    ...addressLabels,
  };
  const inputs = {};
  for (const [key, [title, limit]] of Object.entries(definitions)) {
    const label = node('label', title);
    const input = document.createElement('input');
    input.name = key;
    if (key === 'mobilePhone') input.type = 'tel';
    input.maxLength = limit;
    input.autocomplete = 'off';
    input.placeholder = '—';
    input.required = key === 'name';
    if (['line1', 'line2'].includes(key)) label.className = 'full-field';
    label.append(input);
    grid.append(label);
    inputs[key] = input;
  }
  const language = languageFields(grid);
  const relationSummary = node('p', '');
  relationSummary.className = 'form-status';
  relationSummary.hidden = true;
  const status = node('p', '');
  status.className = 'form-status';
  status.setAttribute('role', 'status');
  const edit = node('button', 'Edit');
  const save = node('button', 'Save');
  const cancel = node('button', 'Cancel');
  edit.type = cancel.type = 'button';
  save.type = 'submit';
  save.className = 'primary';
  save.hidden = cancel.hidden = true;
  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.append(edit, save, cancel);
  fields.append(grid);
  form.append(fields, relationSummary, actions, status);

  let saved = { name: guest.name, displayName: invite.displayName };
  let loaded = false;
  const path = 'invitations/' + invite.id + '/guests/' + guest.id;
  function fill() {
    for (const [key, input] of Object.entries(inputs)) input.value = saved[key] || '';
    language.fill(saved);
  }
  function editing(enabled) {
    fields.disabled = !enabled;
    edit.hidden = enabled;
    cancel.hidden = save.hidden = !enabled;
    if (enabled) inputs.name.focus();
  }
  fill();
  async function loadAddress() {
    if (loaded || edit.disabled) return;
    edit.disabled = true;
    status.textContent = 'Loading mailing address…';
    try {
      const { mailingAddress } = await api(path + '/mailing-address');
      saved = { ...saved, ...mailingAddress };
      const annotations = [];
      if (saved.relationship) {
        const option = Object.assign({}, ...Object.values(relationshipGroups))[saved.relationship];
        const relative = saved.relationship === 'other' ? saved.relationshipOther : option;
        annotations.push('Relationship: ' + relative + ' · ' + relationshipPeople[saved.relationshipTo]);
      }
      if (saved.partyRole) annotations.push('Wedding party: ' + (saved.partyRole === 'other' ? saved.partyRoleOther : partyRoles[saved.partyRole]));
      relationSummary.textContent = annotations.join(' | ');
      relationSummary.hidden = annotations.length === 0;
      fill();
      loaded = true;
      status.textContent = '';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      edit.disabled = false;
    }
  }
  edit.onclick = async () => {
    await loadAddress();
    if (loaded) editing(true);
  };
  cancel.onclick = () => {
    fill();
    editing(false);
    edit.focus();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (fields.disabled || save.disabled) return;
    const mailingAddress = Object.fromEntries([
      ...addressFields.map((key) => [key, inputs[key].value.trim()]),
      ...relationshipFields.filter(key => saved[key]).map(key => [key, saved[key]]),
    ]);
    Object.assign(mailingAddress, readLanguageFields(new FormData(form)));
    const name = inputs.name.value.trim();
    const displayName = inputs.displayName?.value.trim();
    if (!name) {
      status.textContent = 'Enter the guest name.';
      inputs.name.focus();
      return;
    }
    save.disabled = cancel.disabled = true;
    fields.disabled = true;
    status.textContent = 'Saving…';
    try {
      const response = await api(path + '/details', 'PUT', { name, displayName, mailingAddress });
      update(response.invitation);
      byId('feedback').textContent = 'Guest details saved.';
      const card = byId('invitations').querySelector(`[data-id="${invite.id}"]`);
      if (card) card.querySelector('summary').focus();
    } catch (error) {
      status.textContent = error.message;
      fields.disabled = false;
    } finally {
      save.disabled = cancel.disabled = false;
    }
  };
  return { form, loadAddress };
}

function guestResponse(guest, showName) {
  const row = document.createElement('div');
  row.className = 'guest-response';
  const status = rsvpLabels[rsvpStatus(guest)];
  if (showName) {
    const heading = node('h3', guestDisplayName(guest));
    row.append(heading);
  }
  const facts = document.createElement('dl');
  facts.className = 'response-facts';
  const entries = [];
  if (showName) entries.push(['RSVP', status]);
  if (guest.reason) entries.push(['RSVP reason', guest.reason]);
  if (guest.meal) entries.push(['Meal', guest.meal]);
  if (guest.dietary) entries.push(['Dietary restrictions', guest.dietary]);
  for (const [label, value] of entries) {
    const fact = document.createElement('div');
    fact.append(node('dt', label), node('dd', value));
    facts.append(fact);
  }
  if (entries.length) row.append(facts);
  return row;
}

async function showInvitePhoto(name, id) {
  try {
    const response = await request('invitations/' + id + '/profile-photo');
    const blob = await response.blob();
    if (!name.isConnected) return;
    const photo = document.createElement('img');
    photo.className = 'invitation-avatar';
    photo.alt = '';
    photo.width = photo.height = 22;
    const url = URL.createObjectURL(blob);
    photo.onload = () => {
      URL.revokeObjectURL(url);
      if (name.isConnected) name.prepend(photo);
    };
    photo.onerror = () => URL.revokeObjectURL(url);
    photo.src = url;
  } catch {
    // Invitations without a photo keep the plain name.
  }
}

const invitePhotoObserver = new IntersectionObserver((entries, observer) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    observer.unobserve(target);
    showInvitePhoto(target, target.closest('.invitation').dataset.id);
  }
});

function invitationDetails(invite) {
  const details = document.createElement('details');
  details.className = 'invitation';
  details.dataset.id = invite.id;
  const namedGuests = invite.guests.filter((guest) => !guest.plusOne);
  const plusOnes = invite.guests.filter((guest) => guest.plusOne);
  const individual = namedGuests.length === 1;
  const state = individual ? rsvpStatus(namedGuests[0]) : null;
  const summary = document.createElement('summary');
  const name = node('strong', invite.name);
  name.className = 'invitation-name';
  invitePhotoObserver.observe(name);
  summary.append(name);
  const badges = document.createElement('span');
  badges.className = 'invitation-badges';
  const copyLink = node('button', '');
  copyLink.type = 'button';
  copyLink.className = 'invitation-link-icon';
  copyLink.setAttribute('aria-label', 'Copy invitation link for ' + invite.name);
  copyLink.title = 'Copy invitation link';
  if (!invite.archived && inviteLink('')) badges.append(copyLink);
  const status = individual ? rsvpLabels[state] : (invite.respondedAt ? 'Responded' : 'Pending');
  badges.append(statusBadge(status, state === 'attending' ? 'accepted' : 'neutral'));
  if (invite.archived) badges.append(statusBadge('Archived', 'neutral'));
  if (plusOnes.length) badges.append(statusBadge(individual ? '+1 included' : plusOnes.length + ' plus-ones', 'neutral'));
  summary.append(badges);
  details.append(summary);

  const body = document.createElement('div');
  body.className = 'invitation-body';
  const guestEditors = [];
  for (const guest of invite.guests) {
    const row = guestResponse(guest, !individual || guest.plusOne);
    if (!guest.plusOne) {
      const editor = guestDetailsEditor(invite, guest, individual);
      row.append(editor.form);
      guestEditors.push(editor);
    }
    body.append(row);
  }
  const wish = document.createElement('section');
  wish.className = 'guest-wish';
  wish.hidden = true;
  const message = node('p', '');
  wish.append(node('h3', 'Wish for the couple'), message);
  body.append(wish);
  const customAnswers = document.createElement('details');
  customAnswers.className = 'guest-form-answers';
  customAnswers.hidden = true;
  const answerList = document.createElement('dl');
  customAnswers.append(node('summary', 'Additional RSVP answers'), answerList);
  body.append(customAnswers);
  let loadingWish = false;
  let loadedWish = false;
  details.addEventListener('toggle', async () => {
    if (!details.open) return;
    for (const editor of guestEditors) editor.loadAddress();
    if (loadingWish || loadedWish) return;
    loadingWish = true;
    try {
      const result = await api('invitations/' + invite.id + '/wish');
      message.textContent = result.message;
      wish.hidden = !result.message;
      const extra = result.formAnswers ?? [];
      answerList.replaceChildren(...extra.map(({ question, answer, guest }) => {
        const pair = document.createElement('div');
        pair.append(node('dt', guest ? question + ' · ' + guest : question), node('dd', answer));
        return pair;
      }));
      customAnswers.hidden = !extra.length;
      loadedWish = true;
    } catch (error) {
      message.textContent = error.message;
      wish.hidden = false;
    } finally {
      loadingWish = false;
    }
  });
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

  const actions = document.createElement('div');
  actions.className = 'actions invitation-actions';
  const archive = node('button', invite.archived ? 'Restore' : 'Archive');
  const qr = node('button', 'Show QR');
  const remove = node('button', 'Delete');
  remove.className = 'danger-link';
  const path = 'invitations/' + invite.id;
  const archiveReview = document.createElement('div');
  archiveReview.className = 'action-review';
  archiveReview.hidden = true;
  const archiveConfirm = node('button', 'Archive invitation');
  const archiveCancel = node('button', 'Cancel');
  const archiveButtons = document.createElement('div');
  archiveButtons.className = 'actions';
  archiveButtons.append(archiveConfirm, archiveCancel);
  archiveReview.append(node('p', 'Archiving pauses this invitation code. You can restore it later.'), archiveButtons);
  archive.onclick = () => {
    if (invite.archived) {
      action(archive, async () => update((await api(path, 'PATCH', { archived: false })).invitation));
      return;
    }
    archiveReview.hidden = false;
    archiveCancel.focus();
  };
  archiveCancel.onclick = () => {
    archiveReview.hidden = true;
    archive.focus();
  };
  archiveConfirm.onclick = () => action(archiveConfirm, async () => {
    update((await api(path, 'PATCH', { archived: true })).invitation);
  });

  const codeForm = document.createElement('form');
  codeForm.className = 'action-review';
  codeForm.hidden = true;
  const codeLabel = node('label', 'Original invitation code');
  const codeInput = document.createElement('input');
  codeInput.required = true;
  codeInput.autocomplete = 'off';
  codeLabel.append(codeInput);
  const codeSave = node('button', 'Show QR');
  const codeCancel = node('button', 'Cancel');
  codeCancel.type = 'button';
  const codeActions = document.createElement('div');
  codeActions.className = 'actions';
  codeActions.append(codeSave, codeCancel);
  const codeHelp = node('p', '');
  codeForm.append(codeHelp, codeLabel, codeActions);
  let copyAfterRecovery = false;
  function recoverCode(forCopy) {
    copyAfterRecovery = forCopy;
    codeHelp.textContent = 'Enter the original code to ' + (forCopy ? 'copy the invitation link.' : 'show the QR code.');
    codeSave.textContent = forCopy ? 'Save code and copy link' : 'Show QR';
    details.open = true;
    codeForm.hidden = false;
    codeInput.focus();
  }
  async function copyInvitationLink(codeRequest) {
    const inviteLinkData = codeRequest.then(data => ({ ...data, link: inviteLink(data.code) }));
    // Start clipboard access in the click handler while the original code is fetched.
    const clipboard = navigator.clipboard;
    const richCopy = clipboard?.write && typeof ClipboardItem === 'function'
      ? Promise.resolve().then(() => clipboard.write([new ClipboardItem({
        'text/plain': inviteLinkData.then(({ link }) => new Blob([link], { type: 'text/plain' })),
      })])).then(() => true, () => false)
      : Promise.resolve(false);
    const [data, copied] = await Promise.all([inviteLinkData, richCopy]);
    if (!copied) {
      try {
        await clipboard.writeText(data.link);
      } catch {
        showCode(data.code, data.invitation);
        byId('qr-feedback').textContent = 'Select and copy the RSVP link.';
        byId('invite-link').focus();
        byId('invite-link').select();
        return;
      }
    }
    byId('feedback').textContent = 'Invitation link copied for ' + invite.name + '.';
    copyLink.classList.add('is-copied');
    setTimeout(() => copyLink.classList.remove('is-copied'), 1800);
  }
  codeCancel.onclick = () => {
    codeForm.reset();
    codeForm.hidden = true;
    (copyAfterRecovery ? copyLink : qr).focus();
  };
  codeForm.onsubmit = (event) => {
    event.preventDefault();
    action(codeSave, async () => {
      const codeRequest = api(path + '/code', 'POST', { code: codeInput.value });
      if (copyAfterRecovery) await copyInvitationLink(codeRequest);
      else {
        const data = await codeRequest;
        showCode(data.code, data.invitation);
      }
      codeForm.reset();
      codeForm.hidden = true;
    });
  };
  copyLink.onclick = event => {
    event.preventDefault();
    event.stopPropagation();
    action(copyLink, async () => {
      try {
        await copyInvitationLink(api(path + '/code'));
      } catch (error) {
        if (error.status !== 409) throw error;
        recoverCode(true);
      }
    });
  };
  qr.onclick = () => action(qr, async () => {
    try {
      const data = await api(path + '/code');
      showCode(data.code, data.invitation);
    } catch (error) {
      if (error.status !== 409) throw error;
      recoverCode(false);
    }
  });
  remove.onclick = () => reviewDeletion(invite);
  actions.append(archive, qr, remove);
  body.append(actions, archiveReview, codeForm);
  details.append(body);
  return details;
}

function filteredInvitations() {
  const query = byId('search').value.trim().toLowerCase();
  const filter = byId('filter').value;
  const group = guestGroup.value;
  return invitations.filter((invite) => {
    const names = [invite.name, invite.displayName || '', ...invite.guests.map((guest) => guest.name)];
    if (!names.some((name) => name.toLowerCase().includes(query))) return false;
    if (filter === 'archived' ? !invite.archived : filter !== 'all' && invite.archived) return false;
    const guests = group ? invite.guests.filter(guest => {
      if (group === 'bridal-party') return guest.partyRole && guest.partyRole !== 'guest';
      if (group === 'family') return familyRelationships.has(guest.relationship);
      if (familyGroups.has(group)) return familyGroups.get(group).has(guest.relationship);
      return guest.relationship === group;
    }) : invite.guests;
    if (group && !guests.length) return false;
    if (Object.hasOwn(rsvpLabels, filter)) return guests.some(guest => rsvpStatus(guest) === filter);
    if (filter === 'unanswered') return !invite.respondedAt;
    if (filter === 'responded') return Boolean(invite.respondedAt);
    return true;
  });
}

function renderInvitations() {
  invitePhotoObserver.disconnect();
  const container = byId('invitations');
  const open = new Set(Array.from(container.querySelectorAll('details[open]'), (item) => item.dataset.id));
  const results = filteredInvitations();
  byId('pagination').hidden = results.length < 10;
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
    const mailingAddress = Object.fromEntries([...addressFields, ...relationshipFields].map((field) => [field, fields.get(field)]));
    Object.assign(mailingAddress, readLanguageFields(fields));
    if (mailingAddress.languagesSpoken.length === 1) mailingAddress.preferredLanguage = mailingAddress.languagesSpoken[0];
    const data = await api('invitations', 'POST', {
      guestName: fields.get('guestName'), displayName: fields.get('displayName'), plusOne: fields.get('plusOne') === 'yes', mailingAddress,
    });
    currentPage = 1;
    form.reset();
    byId('feedback').textContent = 'Invitation created.';
    update(data.invitation);
    byId('invitation-list').open = true;
    showCode(data.code, data.invitation);
  });
};

async function copyField(field, label) {
  try {
    await navigator.clipboard.writeText(field.value);
    byId('qr-feedback').textContent = label + ' copied.';
  } catch {
    field.select();
    byId('qr-feedback').textContent = 'Copy the selected ' + label.toLowerCase() + '.';
  }
}
byId('close-qr').onclick = () => byId('issued').close();
byId('issued').addEventListener('close', () => { if (!byId('issued').open) clearCode(); });
byId('copy').onclick = () => copyField(byId('code'), 'Code');
byId('copy-link').onclick = () => copyField(byId('invite-link'), 'Link');
function firstPage() {
  currentPage = 1;
  renderInvitations();
}

byId('search').oninput = firstPage;
byId('filter').onchange = firstPage;
guestGroup.onchange = firstPage;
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

async function downloadExport(response, filename) {
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
byId('export').onclick = (event) => action(event.currentTarget, async () => {
  await downloadExport(await request('export.csv'), 'wedding-rsvps.csv');
});

const pdfDialog = byId('export-pdf-dialog');
const pdfStatus = byId('export-pdf-status');
const pdfButtons = ['slim', 'extended', 'close'].map(name => byId('export-pdf-' + name));
byId('export-pdf').onclick = () => {
  const count = filteredInvitations().length;
  byId('export-pdf-scope').textContent = count + (count === 1 ? ' invitation matches' : ' invitations match') +
    ' the current filters. Extended adds meal choices and dietary notes.';
  pdfStatus.textContent = '';
  pdfDialog.showModal();
};
pdfButtons[2].onclick = () => pdfDialog.close();
pdfDialog.addEventListener('cancel', event => {
  if (pdfButtons[2].disabled) event.preventDefault();
});
for (const [index, mode] of ['slim', 'extended'].entries()) {
  pdfButtons[index].onclick = async () => {
    for (const control of pdfButtons) control.disabled = true;
    pdfStatus.textContent = 'Preparing PDF…';
    try {
      const invitationIds = filteredInvitations().map(invite => invite.id);
      const response = await request('export.pdf', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, invitationIds, sort: byId('export-pdf-sort').value }),
      });
      await downloadExport(response, 'wedding-guests-' + mode + '.pdf');
      pdfDialog.close();
    } catch (error) {
      pdfStatus.textContent = error.message;
    } finally {
      for (const control of pdfButtons) control.disabled = false;
    }
  };
}

function showPanel(view) {
  const panels = { guests: 'guest-panel', content: 'content-panel', builder: 'builder-panel' };
  const target = view === true ? 'content' : view === false ? 'guests' : view;
  for (const [key, panel] of Object.entries(panels)) {
    byId(panel).hidden = key !== target;
    byId('show-' + key).setAttribute('aria-pressed', String(key === target));
  }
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
  const imagePanel = document.createElement('div');
  imagePanel.className = 'action-review';
  imagePanel.hidden = true;
  const imageLabel = node('label', 'Image URL');
  const imageUrl = document.createElement('input');
  imageUrl.type = 'url';
  imageLabel.append(imageUrl);
  const insert = node('button', 'Insert image');
  const cancel = node('button', 'Cancel');
  insert.type = cancel.type = 'button';
  const imageActions = document.createElement('div');
  imageActions.className = 'actions';
  imageActions.append(insert, cancel);
  const imageStatus = node('p', '');
  imageStatus.className = 'form-status';
  imageStatus.setAttribute('role', 'status');
  imagePanel.append(imageLabel, imageActions, imageStatus);
  container.append(label, editor, history, imagePanel);
  let imagePosition;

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
            imagePosition = this.quill.getSelection(true)?.index ?? this.quill.getLength() - 1;
            imageStatus.textContent = '';
            imagePanel.hidden = false;
            imageUrl.focus();
          },
        },
      },
    },
  });
  function closeImagePanel() {
    imagePanel.hidden = true;
    imageUrl.value = '';
    quill.focus();
  }
  cancel.onclick = closeImagePanel;
  insert.onclick = () => {
    let url;
    try {
      url = new URL(imageUrl.value);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
    } catch {
      imageStatus.textContent = 'Enter a valid HTTPS image URL.';
      imageUrl.focus();
      return;
    }
    quill.insertEmbed(imagePosition, 'image', url.href, 'user');
    closeImagePanel();
    quill.setSelection(imagePosition + 1);
  };
  imageUrl.onkeydown = (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    insert.click();
  };
  quill.root.setAttribute('aria-label', label.textContent);
  quill.root.setAttribute('role', 'textbox');
  quill.root.setAttribute('aria-multiline', 'true');
  if (value) quill.setContents(quill.clipboard.convert({ html: value }), 'silent');
  undo.onclick = () => quill.history.undo();
  redo.onclick = () => quill.history.redo();
  return [container, () => quill.getLength() > 1 ? quill.getSemanticHTML() : ''];
}

const supportedPhotoTypes = 'image/jpeg,image/png,image/gif,image/webp';

async function photoMime(file) {
  if (file.size > 8 * 1024 * 1024) throw new Error('This photo exceeds the 8 MiB limit.');
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...bytes);
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (signature.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (/^GIF8[79]a/.test(signature)) return 'image/gif';
  if (signature.startsWith('RIFF') && signature.slice(8) === 'WEBP') return 'image/webp';
  throw new Error('Choose a JPEG, PNG, GIF, or WebP photo.');
}

function trackGalleryUploads(form, change) {
  const uploads = Number(form.dataset.uploads || 0) + change;
  form.dataset.uploads = uploads;
  const save = form.querySelector('button[type="submit"]');
  if (save) save.disabled = uploads > 0 || form.dataset.saving === 'true';
}

function imageEditor(label, value) {
  const container = document.createElement('div');
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = supportedPhotoTypes;
  const preview = document.createElement('img');
  preview.className = 'gallery-preview';
  preview.alt = 'Uploaded photo preview';
  const status = node('output', '');
  status.setAttribute('role', 'status');
  let url = value;
  async function show(file) {
    const requested = url;
    const oldUrl = preview.src;
    preview.removeAttribute('src');
    if (oldUrl.startsWith('blob:')) URL.revokeObjectURL(oldUrl);
    preview.hidden = true;
    if (!url.startsWith('/api/wedding/images/')) return;
    try {
      const image = file || await (await request('images/' + requested.split('/').at(-1), {
        signal: AbortSignal.timeout(15000),
      })).blob();
      if (requested !== url) return;
      const src = URL.createObjectURL(image);
      preview.onload = preview.onerror = () => URL.revokeObjectURL(src);
      preview.src = src;
      preview.hidden = false;
    } catch (error) {
      if (requested === url) status.textContent = 'Preview unavailable. ' + error.message;
    }
  }
  show();
  async function upload(file) {
    if (!file) return false;
    const form = input.closest('form');
    if (!form) return false;
    trackGalleryUploads(form, 1);
    input.disabled = true;
    status.textContent = 'Uploading ' + file.name + '…';
    try {
      const mime = await photoMime(file);
      const response = await request('images', {
        method: 'POST', headers: { 'Content-Type': mime }, body: file, signal: AbortSignal.timeout(60000),
      });
      url = (await response.json()).url;
      status.textContent = 'Uploaded. Save the gallery to publish this photo.';
      show(file);
      return true;
    } catch (error) {
      status.textContent = file.name + ' — ' + error.message;
      return false;
    } finally {
      trackGalleryUploads(form, -1);
      input.disabled = false;
      input.value = '';
    }
  }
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
        const instructions = node('p', 'Drop photos here or choose files. JPEG, PNG, GIF, or WebP, up to 8 MiB each.');
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.multiple = true;
        picker.accept = supportedPhotoTypes;
        picker.setAttribute('aria-label', 'Choose gallery photos');
        const notice = node('p', '');
        notice.setAttribute('role', 'status');
        const queue = [];
        let running = false;
        let uploaded = 0;
        let failed = 0;
        let skipped = 0;

        async function addFiles(files) {
          const form = group.closest('form');
          if (!files.length) {
            if (!running) notice.textContent = 'No local files were received. Drop files from your computer or use Choose gallery photos.';
            return;
          }
          if (!running) uploaded = failed = skipped = 0;
          const accepted = files.slice(0, 40 - readers.size);
          skipped += files.length - accepted.length;
          for (const file of accepted) queue.push({ file, upload: addRow({}) });
          if (running) return;
          running = add.disabled = true;
          trackGalleryUploads(form, 1);
          try {
            while (queue.length) {
              const { file, upload } = queue.shift();
              notice.textContent = `Uploading ${file.name} · ${queue.length} remaining`;
              if (await upload(file)) uploaded++;
              else failed++;
            }
            const results = [];
            if (uploaded) results.push(`${uploaded} uploaded. Add alt text and captions, then save the section.`);
            if (failed) results.push(`${failed} failed. Retry or remove the entries marked below.`);
            if (skipped) results.push(`${skipped} skipped. The gallery holds up to 40 photos.`);
            notice.textContent = results.join(' ');
          } finally {
            trackGalleryUploads(form, -1);
            running = add.disabled = false;
          }
        }
        picker.onchange = () => {
          const files = Array.from(picker.files);
          picker.value = '';
          addFiles(files);
        };
        group.ondragover = (event) => {
          if (!Array.from(event.dataTransfer.types).includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          drop.classList.add('dragging');
        };
        group.ondragleave = (event) => {
          if (!group.contains(event.relatedTarget)) drop.classList.remove('dragging');
        };
        group.ondrop = (event) => {
          event.preventDefault();
          drop.classList.remove('dragging');
          const transfer = event.dataTransfer;
          const files = Array.from(transfer.files);
          if (!files.length) {
            for (const item of Array.from(transfer.items ?? [])) {
              if (item.kind === 'file') {
                const file = item.getAsFile();
                if (file) files.push(file);
              }
            }
          }
          addFiles(files);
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
    const label = node('label', name || ({ alt: 'Alt text', coupleNames: 'Couple’s names' })[key] || fieldLabel(key));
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
async function openWeddingContent(showBasics = false) {
  const editor = byId('content-editor');
  if (!editor.hasChildNodes()) {
    const { sections, content } = await api('content');
    for (const [key, [title, schema]] of Object.entries(sections)) {
      const section = document.createElement('details');
      const form = document.createElement('form');
      const read = editorFields(form, schema, content[key]);
      const save = node('button', 'Save section');
      save.type = 'submit';
      save.className = 'primary';
      const status = node('output', '');
      status.setAttribute('role', 'status');
      form.append(save, status);
      form.onsubmit = async (submission) => {
        submission.preventDefault();
        if (Number(form.dataset.uploads) || form.dataset.saving === 'true') return;
        form.dataset.saving = 'true';
        save.disabled = true;
        status.textContent = 'Saving…';
        try {
          await api('content/' + key, 'PUT', read());
          status.textContent = 'Saved.';
        } catch (error) {
          status.textContent = error.message;
        } finally {
          form.dataset.saving = 'false';
          save.disabled = Number(form.dataset.uploads) > 0;
        }
      };
      if (key === 'hero') section.id = 'wedding-basics';
      section.append(node('summary', key === 'hero' ? 'Wedding basics' : title), form);
      editor.append(section);
    }
  }
  showPanel(true);
  if (showBasics) {
    const basics = byId('wedding-basics');
    basics.open = true;
    basics.querySelector('summary').focus();
  }
}
byId('show-content').onclick = event => action(event.currentTarget, () => openWeddingContent());

init().catch((error) => {
  signedIn(false);
  errorMessage(error.message);
});
