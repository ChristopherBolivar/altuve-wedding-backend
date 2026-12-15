import { sections } from './sections.mjs';
import { codeHash } from './codes.mjs';
import { rsvpFormWithDefaults, validateRsvpForm, validateFormAnswers } from './rsvp-form.mjs';
import { allContent, ApiError, calendarFile, calendarLinks, clean, csv, imagePath, imageTypes, validateFields } from './domain.mjs';

const ROOT = '/functions/v1/wedding';
const BUCKET = 'wedding-gallery';
const PROFILE_BUCKET = 'wedding-guest-profiles';
const MAX_PROFILE = 4 * 1024 * 1024;
const MAX_JSON = 512 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;

const addressFields = { mobilePhone: 40, line1: 160, line2: 160, city: 100, region: 100, postalCode: 24, country: 100 };

const relationshipOptions = new Set([
  'spouse', 'partner', 'parent', 'mother', 'father', 'stepparent', 'sibling', 'sister', 'brother',
  'child', 'daughter', 'son', 'stepchild', 'grandparent', 'grandmother', 'grandfather',
  'grandchild', 'granddaughter', 'grandson', 'aunt', 'uncle', 'cousin', 'niece', 'nephew',
  'in-law', 'mother-in-law', 'father-in-law', 'sister-in-law', 'brother-in-law',
  'daughter-in-law', 'son-in-law', 'friend', 'other',
]);

const partyRoles = new Set([
  'guest', 'maid-of-honor', 'matron-of-honor', 'best-man', 'bridesmaid', 'groomsman',
  'flower-girl', 'ring-bearer', 'usher', 'officiant', 'other',
]);

function mailingAddress(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ApiError(422, 'Enter a mailing address object.');
  const address = Object.fromEntries(Object.entries(addressFields).map(([field, limit]) => [
    field, clean(data[field] ?? '', limit),
  ]).filter(([, value]) => value));
  const relationship = clean(data.relationship ?? '', 40);
  if (relationship) {
    if (!relationshipOptions.has(relationship)) throw new ApiError(422, 'Choose a valid relationship.');
    const relationshipTo = clean(data.relationshipTo ?? '', 10);
    if (!['bride', 'groom', 'both'].includes(relationshipTo)) throw new ApiError(422, 'Choose Bride, Groom, or Both.');
    Object.assign(address, { relationship, relationshipTo });
    if (relationship === 'other') address.relationshipOther = clean(data.relationshipOther ?? '', 100, true);
  }
  const partyRole = clean(data.partyRole ?? '', 40);
  if (partyRole) {
    if (!partyRoles.has(partyRole)) throw new ApiError(422, 'Choose a valid wedding party role.');
    address.partyRole = partyRole;
    if (partyRole === 'other') address.partyRoleOther = clean(data.partyRoleOther ?? '', 100, true);
  }
  const preferredLanguage = clean(data.preferredLanguage ?? '', 2);
  if (preferredLanguage && !['en', 'es'].includes(preferredLanguage)) {
    throw new ApiError(422, 'Choose English or Spanish as the preferred language.');
  }
  if (preferredLanguage) address.preferredLanguage = preferredLanguage;
  const languagesSpoken = data.languagesSpoken ?? [];
  if (!Array.isArray(languagesSpoken) || languagesSpoken.some(language => !['en', 'es'].includes(language))) {
    throw new ApiError(422, 'Choose English or Spanish for languages spoken.');
  }
  if (languagesSpoken.length) address.languagesSpoken = [...new Set(languagesSpoken)];
  return address;
}

function withGuestClassification(invitation, guestId, address) {
  const guest = invitation.guests.find(item => item.id === guestId);
  if (guest) {
    guest.relationship = address.relationship ?? null;
    guest.partyRole = address.partyRole ?? null;
  }
  return invitation;
}

async function readBytes(request, limit) {
  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > limit) throw new ApiError(413, 'Request body is too large.');
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        await reader.cancel();
        throw new ApiError(413, 'Request body is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function imageBody(request, limit) {
  const mime = request.headers.get('Content-Type')?.trim().toLowerCase();
  if (!mime || !Object.hasOwn(imageTypes, mime)) throw new ApiError(415, 'Choose a JPEG, PNG, GIF or WebP image.');
  const bytes = await readBytes(request, limit);
  if (bytes.length < 12 || !imageTypes[mime](bytes)) throw new ApiError(422, 'The image does not match its file type.');
  return { mime, bytes };
}

async function jsonBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ApiError(415, 'Send application/json.');
  }
  const bytes = await readBytes(request, MAX_JSON);
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ApiError(400, 'Invalid JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ApiError(400, 'Expected a JSON object.');
  return data;
}

const newCode = () => crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
const bearer = (request) => /^Bearer ([^\s,]+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];

export function createHandler({ db, url, anonKey, allowedOrigins, guestOrigins = [], sanitizeStory, codes, renderGuestPdf, fetcher = fetch, logger = console }) {
  async function unwrap(operation) {
    const { data, error } = await operation;
    if (error) {
      if (/^PT4\d\d$/.test(error.code ?? '')) throw new ApiError(Number(error.code.slice(2)), error.message);
      logger.error('Wedding storage or database operation failed', error.code ?? error.statusCode ?? 'unknown');
      throw new ApiError(503, 'The wedding service is temporarily unavailable.');
    }
    return data;
  }

  async function admin(token) {
    if (!token) throw new ApiError(401, 'Sign in to continue.');
    const { data, error } = await db.auth.getUser(token);
    if (error || !data?.user?.id) {
      if (error?.status === 429) throw new ApiError(429, 'Too many requests. Try again shortly.');
      throw new ApiError(401, 'Sign in to continue.');
    }
    const record = await unwrap(db.from('wedding_admins').select('handle').eq('user_id', data.user.id).maybeSingle());
    if (!record) throw new ApiError(403, 'This account does not have dashboard access.');
    return record.handle;
  }

  async function content() {
    return allContent(await unwrap(db.from('wedding_content').select('section,content')));
  }

  async function guestMailingAddresses(invitationIds) {
    const addresses = new Map();
    for (let offset = 0; offset < invitationIds.length; offset += 100) {
      const batch = invitationIds.slice(offset, offset + 100);
      const rows = await unwrap(db.from('guests').select('id,mailing_address').in('invitation_id', batch).eq('plus_one', false));
      for (const row of rows) addresses.set(row.id, row.mailing_address);
    }
    return addresses;
  }

  async function profilePhoto(id) {
    const bucket = db.storage.from(PROFILE_BUCKET);
    const key = String(id);
    const { data: exists, error } = await bucket.exists(key);
    if (error && !/not found|does not exist/i.test(error.message)) await unwrap({ error });
    if (!exists) throw new ApiError(404, 'No profile photo has been added.');
    const blob = await unwrap(bucket.download(key, { cache: 'no-store' }));
    if (!Object.hasOwn(imageTypes, blob.type)) throw new ApiError(503, 'The profile photo could not be opened.');
    return { raw: blob, mime: blob.type };
  }

  async function upstreamAuth(path, method, data, token) {
    const headers = { apikey: anonKey };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetcher(url + '/auth/v1/' + path, {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data),
    });
    if (response.status === 429) throw new ApiError(429, 'Too many attempts. Try again shortly.');
    if (response.status >= 500) throw new ApiError(503, 'Sign-in is temporarily unavailable.');
    return response;
  }

  async function adminRoute(request, path, token) {
    const method = request.method;
    if (path === '/api/admin/login' && method === 'POST') {
      const body = await jsonBody(request);
      const email = clean(body.email, 254, true);
      if (!email.includes('@') || typeof body.password !== 'string' || !body.password || body.password.length > 1024) {
        throw new ApiError(422, 'Enter your email and password.');
      }
      const response = await upstreamAuth('token?grant_type=password', 'POST', { email, password: body.password });
      if (!response.ok) throw new ApiError(401, 'Email or password is incorrect.');
      const session = await response.json();
      if (!session.access_token) throw new ApiError(503, 'Sign-in is temporarily unavailable.');
      const handle = await admin(session.access_token);
      return { body: { accessToken: session.access_token, handle } };
    }

    const handle = await admin(token);
    if (path === '/api/admin/session' && method === 'GET') return { body: { handle } };
    if (path === '/api/admin/logout' && method === 'POST') {
      await jsonBody(request);
      const response = await upstreamAuth('logout?scope=local', 'POST', undefined, token);
      if (!response.ok && response.status !== 401) throw new ApiError(502, 'Sign-out could not be confirmed.');
      return { body: { signedIn: false } };
    }
    if (path === '/api/admin/password' && method === 'PUT') {
      const { password } = await jsonBody(request);
      if (typeof password !== 'string' || password.length < 16 || password.length > 72 ||
          new TextEncoder().encode(password).length > 72) {
        throw new ApiError(422, 'Use a password of 16 to 72 bytes.');
      }
      const response = await upstreamAuth('user', 'PUT', { password }, token);
      if (!response.ok) throw new ApiError(422, 'Choose a different password or request a fresh invitation link.');
      return { body: { updated: true } };
    }

    if (path === '/api/admin/content' && method === 'GET') return { body: { content: await content(), sections } };
    const section = /^\/api\/admin\/content\/(\w+)$/.exec(path)?.[1];
    if (method === 'PUT' && section && Object.hasOwn(sections, section)) {
      const value = validateFields(await jsonBody(request), sections[section][1], sanitizeStory);
      function validateEnd(start, end, label) {
        if (end && (!start || Date.parse(end) <= Date.parse(start))) {
          throw new ApiError(422, `${label} end time must follow its start time.`);
        }
      }
      if (section === 'hero' || section === 'saveTheDate') {
        const existing = await content();
        validateEnd(section === 'hero' ? value.startsAt : existing.hero.startsAt,
          section === 'saveTheDate' ? value.calendarEndsAt : existing.saveTheDate.calendarEndsAt, 'The wedding');
      }
      if (section === 'schedule') {
        for (const event of value.events) validateEnd(event.startsAt, event.endsAt, event.title || 'The event');
      }
      if (section === 'gallery') {
        for (const photo of value.photos) {
          if (!photo.url) throw new ApiError(422, 'Upload an image for each entry or remove the entry.');
        }
        const ids = [...new Set(value.photos.map(({ url }) => imagePath.exec(url)?.[1]).filter(Boolean))];
        if (ids.length) {
          const images = await unwrap(db.from('wedding_images').select('id').in('id', ids));
          if (images.length !== ids.length) throw new ApiError(422, 'A gallery image could not be found. Upload it again.');
        }
      }
      await unwrap(db.from('wedding_content').upsert({ section, content: value }));
      return { body: { content: value } };
    }

    if (path === '/api/admin/images' && method === 'POST') {
      const { mime, bytes } = await imageBody(request, MAX_IMAGE);
      const id = crypto.randomUUID();
      await unwrap(db.storage.from(BUCKET).upload(id, bytes, { contentType: mime, upsert: false }));
      try {
        await unwrap(db.from('wedding_images').insert({ id, mime }));
      } catch (error) {
        await db.storage.from(BUCKET).remove([id]);
        throw error;
      }
      return { status: 201, body: { url: '/api/wedding/images/' + id } };
    }
    if (method === 'GET' && path.startsWith('/api/admin/images/')) {
      const match = imagePath.exec(path.replace('/api/admin/images/', '/api/wedding/images/'));
      if (match) return image(match[1]);
    }

    if (method === 'GET' && path === '/api/admin/invitations') {
      const invitations = await unwrap(db.rpc('wedding_list_invitations'));
      return { body: { invitations } };
    }
    if (method === 'GET' && path === '/api/admin/export.csv') {
      const invitations = await unwrap(db.rpc('wedding_list_invitations'));
      const ids = invitations.map(invitation => invitation.id);
      const additional = new Map();
      for (let offset = 0; offset < ids.length; offset += 100) {
        const rows = await unwrap(db.from('invitations')
          .select('id,guest_wish,wish_public_consent,rsvp_form_answers').in('id', ids.slice(offset, offset + 100)));
        for (const row of rows) additional.set(row.id, row);
      }
      const addresses = await guestMailingAddresses(ids);
      return { raw: csv(invitations, addresses, additional), mime: 'text/csv; charset=utf-8', filename: 'wedding-rsvps.csv' };
    }
    if (method === 'POST' && path === '/api/admin/export.pdf') {
      const { mode, invitationIds, sort = 'group' } = await jsonBody(request);
      if (!['slim', 'extended'].includes(mode) || !['group', 'name'].includes(sort) || !Array.isArray(invitationIds) ||
          invitationIds.some(id => !Number.isInteger(id) || id < 1 || id > 2147483647)) {
        throw new ApiError(422, 'Choose a PDF format and select invitations to export.');
      }
      const ids = new Set(invitationIds);
      const invitations = ids.size
        ? (await unwrap(db.rpc('wedding_list_invitations'))).filter(invitation => ids.has(invitation.id))
        : [];
      const addresses = await guestMailingAddresses(invitations.map(invitation => invitation.id));
      return {
        raw: await renderGuestPdf(invitations, addresses, mode, async id => {
          try {
            return await profilePhoto(id);
          } catch (error) {
            if (error.status === 404) return null;
            throw error;
          }
        }, logger, sort),
        mime: 'application/pdf',
        filename: 'wedding-guests-' + mode + '.pdf',
      };
    }
    const photoId = /^\/api\/admin\/invitations\/(\d{1,10})\/profile-photo$/.exec(path)?.[1];
    if (method === 'GET' && photoId && Number(photoId) <= 2147483647) {
      return profilePhoto(Number(photoId));
    }
    if (method === 'POST' && path === '/api/admin/invitations') {
      const data = await jsonBody(request);
      const legacy = !Object.hasOwn(data, 'guestName');
      if (legacy && (!Array.isArray(data.guests) || data.guests.length !== 1)) {
        throw new ApiError(422, 'Create one invitation per named guest.');
      }
      const name = clean(legacy ? data.guests[0] : data.guestName, 120, true);
      const plusOne = legacy ? (data.plusOnes ?? 0) : (data.plusOne ?? false);
      if (legacy ? ![0, 1].includes(plusOne) : typeof plusOne !== 'boolean') {
        throw new ApiError(422, 'Each guest can have one optional plus-one.');
      }
      const address = mailingAddress(data.mailingAddress ?? {});
      if (['line1', 'city', 'region', 'postalCode', 'country'].some(field => !address[field])) {
        throw new ApiError(422, 'Enter a complete mailing address with street, city, state or region, postal code, and country.');
      }
      if (data.hasUnit === true && !address.line2) throw new ApiError(422, 'Enter the apartment, suite, or unit.');
      if (!address.relationship) throw new ApiError(422, 'Choose the guest’s relationship to the couple.');
      if (!address.languagesSpoken?.length) throw new ApiError(422, 'Choose at least one language spoken.');
      if (address.languagesSpoken.length === 1) address.preferredLanguage = address.languagesSpoken[0];
      if (!address.languagesSpoken.includes(address.preferredLanguage)) {
        throw new ApiError(422, 'Choose the guest’s preferred language.');
      }
      address.partyRole ??= 'guest';
      const code = newCode();
      const digest = await codeHash(code);
      const invitation = await unwrap(db.rpc('wedding_create_invitation', {
        p_name: name, p_hash: digest, p_guests: [name], p_plus_ones: plusOne ? 1 : 0,
        p_code_encrypted: await codes.seal(code, digest),
        p_mailing_address: address,
        p_display_name: clean(data.displayName ?? '', 120) || name,
      }));
      return { status: 201, body: {
        invitation: withGuestClassification(invitation, invitation.guests.find(guest => !guest.plusOne)?.id, address),
        code,
      } };
    }
    const detailsPath = /^\/api\/admin\/invitations\/(\d{1,10})\/guests\/(\d{1,10})\/details$/.exec(path);
    if (detailsPath && method === 'PUT' && detailsPath.slice(1).every((id) => Number(id) <= 2147483647)) {
      const data = await jsonBody(request);
      const guestId = Number(detailsPath[2]);
      const address = mailingAddress(data.mailingAddress);
      const invitation = await unwrap(db.rpc('wedding_save_guest_details', {
        p_invitation_id: Number(detailsPath[1]), p_guest_id: guestId,
        p_name: Object.hasOwn(data, 'name') ? clean(data.name, 120, true) : null,
        p_display_name: Object.hasOwn(data, 'displayName') ? clean(data.displayName, 120) : null,
        p_mailing_address: address,
      }));
      return { body: { invitation: withGuestClassification(invitation, guestId, address) } };
    }
    const addressPath = /^\/api\/admin\/invitations\/(\d{1,10})\/guests\/(\d{1,10})\/mailing-address$/.exec(path);
    if (addressPath && addressPath.slice(1).every((id) => Number(id) <= 2147483647) && ['GET', 'PUT'].includes(method)) {
      const [, invitationId, guestId] = addressPath;
      let query = db.from('guests');
      if (method === 'PUT') {
        const data = await jsonBody(request);
        query = query.update({ mailing_address: mailingAddress(data) });
      }
      const guest = await unwrap(query.select('mailing_address')
        .eq('id', Number(guestId)).eq('invitation_id', Number(invitationId)).maybeSingle());
      if (!guest) throw new ApiError(404, 'Guest not found on this invitation.');
      return { body: { mailingAddress: guest.mailing_address } };
    }
    const codePath = /^\/api\/admin\/invitations\/(\d{1,10})\/code$/.exec(path);
    if (codePath && Number(codePath[1]) <= 2147483647 && ['GET', 'POST'].includes(method)) {
      const id = Number(codePath[1]);
      const invite = await unwrap(db.from('invitations').select('name,token_hash,code_encrypted').eq('id', id).maybeSingle());
      if (!invite) throw new ApiError(404, 'Invitation not found.');
      if (method === 'GET') {
        if (!invite.code_encrypted) throw new ApiError(409, 'Enter the original code to make this earlier invitation printable.');
        return { body: { code: await codes.open(invite.code_encrypted, invite.token_hash), invitation: { id, name: invite.name } } };
      }
      const data = await jsonBody(request);
      const code = clean(data.code, 100, true);
      if (!/^[A-Za-z0-9_-]{24,100}$/.test(code) || await codeHash(code) !== invite.token_hash) {
        throw new ApiError(422, 'The code does not match this invitation.');
      }
      const encrypted = await codes.seal(code, invite.token_hash);
      const updated = await unwrap(db.from('invitations').update({ code_encrypted: encrypted })
        .eq('id', id).eq('token_hash', invite.token_hash).select('id').maybeSingle());
      if (!updated) throw new ApiError(409, 'This invitation changed or was deleted. Refresh and try again.');
      return { body: { code, invitation: { id, name: invite.name } } };
    }
    if (method === 'GET' && path === '/api/admin/rsvp-form/history') {
      const versions = await unwrap(db.from('wedding_rsvp_form_versions')
        .select('version,published_at').order('version', { ascending: false }).limit(30));
      return { body: { versions } };
    }
    const historyPath = /^\/api\/admin\/rsvp-form\/history\/(\d{1,10})$/.exec(path);
    if (method === 'GET' && historyPath && Number(historyPath[1]) <= 2147483647) {
      const record = await unwrap(db.from('wedding_rsvp_form_versions').select('form')
        .eq('version', Number(historyPath[1])).maybeSingle());
      if (!record) throw new ApiError(404, 'Published version not found.');
      return { body: { form: rsvpFormWithDefaults(record.form) } };
    }
    if (path === '/api/admin/rsvp-form' && ['GET', 'PUT'].includes(method)) {
      if (method === 'GET') {
        const current = await unwrap(db.from('wedding_rsvp_form').select('draft,published,revision,published_revision').single());
        return { body: {
          draft: rsvpFormWithDefaults(current.draft), published: rsvpFormWithDefaults(current.published),
          revision: current.revision, publishedRevision: current.published_revision,
        } };
      }
      const { form, revision, publish } = await jsonBody(request);
      if (!Number.isInteger(revision) || revision < 0 || typeof publish !== 'boolean') {
        throw new ApiError(422, 'Send the current form revision and publish setting.');
      }
      const draft = validateRsvpForm(form);
      const updated = await unwrap(db.rpc('wedding_save_rsvp_form', {
        p_revision: revision, p_draft: draft, p_publish: publish,
      }));
      return { body: {
        draft: rsvpFormWithDefaults(updated.draft), published: rsvpFormWithDefaults(updated.published),
        revision: updated.revision, publishedRevision: updated.published_revision,
      } };
    }
    const wishPath = /^\/api\/admin\/invitations\/(\d{1,10})\/wish$/.exec(path);
    if (wishPath && method === 'GET' && Number(wishPath[1]) <= 2147483647) {
      const invite = await unwrap(db.from('invitations').select('guest_wish,rsvp_form_answers').eq('id', Number(wishPath[1])).maybeSingle());
      if (!invite) throw new ApiError(404, 'Invitation not found.');
      return { body: { message: invite.guest_wish, formAnswers: Object.values(invite.rsvp_form_answers) } };
    }
    const invitePath = /^\/api\/admin\/invitations\/(\d{1,10})$/.exec(path);
    if (invitePath && Number(invitePath[1]) <= 2147483647 && method === 'DELETE') {
      const data = await jsonBody(request);
      if (data.phrase !== 'DELETE') throw new ApiError(422, 'Type DELETE to confirm permanent deletion.');
      const name = clean(data.name, 120, true);
      const deleted = await unwrap(db.from('invitations').delete()
        .eq('id', Number(invitePath[1])).eq('name', name).select('id').maybeSingle());
      if (!deleted) throw new ApiError(409, 'This invitation changed or was deleted. Refresh and try again.');
      const { error } = await db.storage.from(PROFILE_BUCKET).remove([String(deleted.id)]);
      if (error) logger.error('Guest profile cleanup failed', error.statusCode ?? 'unknown');
      return { body: { deleted: true } };
    }
    if (invitePath && Number(invitePath[1]) <= 2147483647 && method === 'PATCH') {
      const data = await jsonBody(request);
      const name = Object.hasOwn(data, 'name') ? clean(data.name, 120, true) : null;
      const archived = Object.hasOwn(data, 'archived') ? data.archived : null;
      if (Object.hasOwn(data, 'archived') && typeof archived !== 'boolean') throw new ApiError(422, 'Archived must be true or false.');
      const invitation = await unwrap(db.rpc('wedding_update_invitation', {
        p_id: Number(invitePath[1]), p_name: name, p_archived: archived,
        p_display_name: Object.hasOwn(data, 'displayName') ? clean(data.displayName, 120) : null,
      }));
      if (!invitation) throw new ApiError(404, 'Invitation not found.');
      return { body: { invitation } };
    }
    throw new ApiError(404, 'Endpoint not found.');
  }

  async function image(id) {
    const record = await unwrap(db.from('wedding_images').select('mime').eq('id', id).maybeSingle());
    if (!record) throw new ApiError(404, 'Image not found.');
    return { raw: await unwrap(db.storage.from(BUCKET).download(id)), mime: record.mime };
  }

  async function activeInvitation(token) {
    if (!token || !/^[A-Za-z0-9_-]{24,100}$/.test(token)) throw new ApiError(404, 'Invitation code is invalid or inactive.');
    const invite = await unwrap(db.from('invitations').select('id,name,display_name,guest_wish,wish_public_consent')
      .eq('token_hash', await codeHash(token)).eq('archived', false).maybeSingle());
    if (!invite) throw new ApiError(404, 'Invitation code is invalid or inactive.');
    return invite;
  }

  async function route(request, path) {
    const token = bearer(request);
    const method = request.method;
    if (path.startsWith('/api/admin/')) return adminRoute(request, path, token);
    if (method === 'GET' && path === '/health') {
      await unwrap(db.from('wedding_settings').select('id').single());
      return { body: { status: 'ok' } };
    }
    if (path === '/api/invites/name' && method === 'GET') {
      const invite = await activeInvitation(token);
      return { body: { name: invite.name, displayName: invite.display_name || null } };
    }
    if (path === '/api/invites/wishes' && ['GET', 'PUT'].includes(method)) {
      const invite = await activeInvitation(token);
      if (method === 'GET') return { body: { message: invite.guest_wish, publicConsent: invite.wish_public_consent } };
      const { message, publicConsent } = await jsonBody(request);
      if (publicConsent !== undefined && typeof publicConsent !== 'boolean') throw new ApiError(422, 'Public wish consent must be true or false.');
      const wish = clean(message, 1000);
      const updated = await unwrap(db.from('invitations')
        .update({ guest_wish: wish, wish_public_consent: Boolean(wish && publicConsent) })
        .eq('id', invite.id).eq('archived', false).select('guest_wish,wish_public_consent').maybeSingle());
      if (!updated) throw new ApiError(404, 'Invitation code is invalid or inactive.');
      return { body: { message: updated.guest_wish, publicConsent: updated.wish_public_consent } };
    }
    if (path === '/api/invites/profile-photo' && ['GET', 'PUT', 'DELETE'].includes(method)) {
      const invite = await activeInvitation(token);
      if (method === 'GET') return profilePhoto(invite.id);
      const key = String(invite.id);
      const bucket = db.storage.from(PROFILE_BUCKET);
      if (method === 'DELETE') {
        await unwrap(bucket.remove([key]));
        return { body: { removed: true } };
      }
      const { mime, bytes } = await imageBody(request, MAX_PROFILE);
      await unwrap(bucket.upload(key, bytes, { contentType: mime, cacheControl: '0', upsert: true }));
      return { body: { uploaded: true } };
    }
    if (path === '/api/rsvp/form' && method === 'GET') {
      const row = await unwrap(db.from('wedding_rsvp_form').select('published,published_revision').single());
      return { body: { form: rsvpFormWithDefaults(row.published), version: row.published_revision } };
    }
    if (path === '/api/rsvp' && ['GET', 'PUT'].includes(method)) {
      if (!token) throw new ApiError(401, 'An invitation code is required.');
      if (!/^[A-Za-z0-9_-]{24,100}$/.test(token)) throw new ApiError(404, 'Invitation code is invalid or inactive.');
      const hash = await codeHash(token);
      if (method === 'GET') {
        const result = await unwrap(db.rpc('wedding_rsvp', { p_hash: hash, p_answers: null }));
        const row = await unwrap(db.from('invitations').select('rsvp_form_answers').eq('id', result.invitation.id).single());
        const primary = result.invitation.guests.find(guest => !guest.plusOne);
        const profile = primary && await unwrap(db.from('guests').select('mailing_address')
          .eq('id', primary.id).eq('invitation_id', result.invitation.id).maybeSingle());
        const guestLanguages = profile?.mailing_address?.languagesSpoken;
        const preferredLanguage = guestLanguages?.length === 1
          ? guestLanguages[0] : profile?.mailing_address?.preferredLanguage ?? null;
        const formAnswers = Object.fromEntries(Object.entries(row.rsvp_form_answers).map(([key, value]) => [key, value.value ?? value.answer]));
        return { body: { ...result, preferredLanguage, formAnswers } };
      }
      const data = await jsonBody(request);
      if (!Array.isArray(data.guests)) throw new ApiError(422, 'Provide one response for each invited guest.');
      const [settings, current] = await Promise.all([
        unwrap(db.from('wedding_rsvp_form').select('published,published_revision').single()),
        unwrap(db.rpc('wedding_rsvp', { p_hash: hash, p_answers: null })),
      ]);
      const version = data.formVersion ?? settings.published_revision;
      if (version !== settings.published_revision) throw new ApiError(409, 'The RSVP form has changed. Refresh your invitation before submitting.');
      const formAnswers = validateFormAnswers(rsvpFormWithDefaults(settings.published), data.guests, current.invitation.guests, data.formAnswers ?? {});
      return { body: await unwrap(db.rpc('wedding_rsvp_with_form', {
        p_hash: hash, p_answers: data.guests, p_version: version, p_form_answers: formAnswers,
      })) };
    }
    if (method === 'GET' && ['/api/wedding', '/api/wedding/calendar.ics'].includes(path)) {
      const [publicContent, settings] = await Promise.all([
        content(), unwrap(db.from('wedding_settings').select('deadline,calendar_uid').single()),
      ]);
      return path.endsWith('.ics')
        ? { raw: calendarFile(publicContent, settings.calendar_uid), mime: 'text/calendar; charset=utf-8', filename: 'wedding.ics' }
        : { body: { content: publicContent, calendar: calendarLinks(publicContent), rsvpDeadline: settings.deadline } };
    }
    const match = imagePath.exec(path);
    if (method === 'GET' && match) {
      const gallery = await unwrap(db.from('wedding_content').select('content').eq('section', 'gallery').maybeSingle());
      if (!gallery?.content.photos.some((photo) => photo.url === path)) throw new ApiError(404, 'Image not found.');
      return image(match[1]);
    }
    throw new ApiError(404, 'Endpoint not found.');
  }

  return async (request) => {
    const origin = request.headers.get('Origin');
    const pathname = new URL(request.url).pathname;
    const prefix = pathname.startsWith(ROOT + '/') ? ROOT : '/wedding';
    const path = pathname.startsWith(prefix + '/') ? pathname.slice(prefix.length) : pathname;
    const guestMethods = {
      '/api/invites/name': ['GET'],
      '/api/invites/wishes': ['GET', 'PUT'],
      '/api/invites/profile-photo': ['GET', 'PUT', 'DELETE'],
      '/api/rsvp': ['GET', 'PUT'],
      '/api/rsvp/form': ['GET'],
    };
    const method = request.method === 'OPTIONS' ? request.headers.get('Access-Control-Request-Method') : request.method;
    const guestAccess = guestMethods[path]?.includes(method);
    const originAllowed = allowedOrigins.includes(origin) || (guestAccess && guestOrigins.includes(origin));
    const headers = new Headers({
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin',
      'Referrer-Policy': 'no-referrer',
    });
    if (origin && originAllowed) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    try {
      if (origin && !originAllowed) throw new ApiError(403, 'This origin is not allowed.');
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      const result = await route(request, path);
      headers.set('Content-Type', result.mime ?? 'application/json; charset=utf-8');
      if (result.filename) headers.set('Content-Disposition', `attachment; filename="${result.filename}"`);
      return new Response(result.raw ?? JSON.stringify(result.body), { status: result.status ?? 200, headers });
    } catch (error) {
      if (!(error instanceof ApiError)) logger.error('Unexpected wedding request failure', error?.name ?? 'unknown');
      headers.set('Content-Type', 'application/json; charset=utf-8');
      return new Response(JSON.stringify({ error: error instanceof ApiError ? error.message : 'The wedding service is temporarily unavailable.' }),
        { status: error instanceof ApiError ? error.status : 503, headers });
    }
  };
}
