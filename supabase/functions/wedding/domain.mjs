import { sections } from './sections.mjs';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function clean(value, max, required = false) {
  if (typeof value !== 'string' || value.includes('\0') || value.trim().length > max || (required && !value.trim())) {
    throw new ApiError(422, `Expected ${required ? 'nonempty ' : ''}text up to ${max} characters.`);
  }
  return value.trim();
}

export const imagePath = /^\/api\/wedding\/images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
function validDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  const [year, month, day, hour, minute, second = 0] = match.slice(1, 7).map((x) => x === undefined ? 0 : Number(x));
  const local = new Date(0);
  local.setUTCFullYear(year, month - 1, day);
  local.setUTCHours(hour, minute, second, 0);
  return year >= 1000 && local.getUTCMonth() === month - 1 && local.getUTCDate() === day &&
    local.getUTCHours() === hour && local.getUTCMinutes() === minute && local.getUTCSeconds() === second;
}

function validUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function validateFields(data, fields, sanitizeStory) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).some((key) => !Object.hasOwn(fields, key))) {
    throw new ApiError(422, 'Unexpected wedding content fields.');
  }
  return Object.fromEntries(Object.entries(fields).map(([key, type]) => {
    const supplied = Object.hasOwn(data, key);
    if (typeof type === 'object') {
      const rows = supplied ? data[key] : [];
      if (!Array.isArray(rows) || rows.length > 40) throw new ApiError(422, `${key} must contain at most 40 entries.`);
      return [key, rows.map((row) => validateFields(row, type, sanitizeStory))];
    }
    const limit = { long: 2500, rich: 16000, url: 2000, image: 2000 }[type] ?? 250;
    const text = clean(supplied ? data[key] : '', limit);
    if (text && type === 'datetime' && !validDate(text)) throw new ApiError(422, `${key} must be a valid date and time with a UTC offset.`);
    if (text && type === 'color' && !/^#[0-9a-f]{6}$/i.test(text)) throw new ApiError(422, `${key} must be a hex color such as #AABBCC.`);
    if (text && (type === 'url' || type === 'image') && !validUrl(text) && !(type === 'image' && imagePath.test(text))) {
      throw new ApiError(422, `${key} must be an HTTPS URL or a gallery upload.`);
    }
    const value = type === 'rich' && text ? sanitizeStory(text) : text;
    if (value.length > limit) throw new ApiError(422, `${key} is too long after formatting.`);
    return [key, value];
  }));
}

export function allContent(rows) {
  const stored = new Map(rows.map(({ section, content }) => [section, content]));
  return Object.fromEntries(Object.entries(sections).map(([key, [, fields]]) => [
    key, { ...validateFields({}, fields), ...Object.fromEntries(
      Object.entries(stored.get(key) ?? {}).filter(([field]) => Object.hasOwn(fields, field)),
    ) },
  ]));
}

function calendarEvent(content) {
  const { startsAt, coupleNames } = content.hero;
  const endsAt = content.saveTheDate.calendarEndsAt;
  if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) return null;
  return {
    start: new Date(startsAt), end: new Date(endsAt),
    title: content.saveTheDate.calendarTitle || coupleNames || 'Wedding',
    description: content.saveTheDate.calendarDescription,
    location: content.venue.address || content.venue.name,
  };
}

const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

export function calendarLinks(content) {
  const event = calendarEvent(content);
  if (!event) return null;
  const { title, description, start, end, location } = event;
  const google = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${stamp(start)}/${stamp(end)}`, details: description, location });
  const outlook = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: title,
    startdt: start.toISOString(), enddt: end.toISOString(), body: description, location });
  return {
    google: `https://calendar.google.com/calendar/render?${google}`,
    apple: '/api/wedding/calendar.ics',
    outlook: `https://outlook.live.com/calendar/0/deeplink/compose?${outlook}`,
  };
}

export function calendarFile(content, uid) {
  const event = calendarEvent(content);
  if (!event) throw new ApiError(404, 'The calendar event needs a start and end time.');
  const escape = (value) => value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, '\\$&');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Wedding RSVP//Calendar//EN',
    'BEGIN:VEVENT', `UID:${uid}@wedding-rsvp`, `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(event.start)}`, `DTEND:${stamp(event.end)}`,
    `SUMMARY:${escape(event.title)}`, `DESCRIPTION:${escape(event.description)}`, `LOCATION:${escape(event.location)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ];
  const encoder = new TextEncoder();
  const folded = lines.map((line) => {
    let result = '';
    let bytes = 0;
    for (const character of line) {
      const length = encoder.encode(character).length;
      if (bytes + length > 75) {
        result += '\r\n ';
        bytes = 1;
      }
      result += character;
      bytes += length;
    }
    return result;
  });
  return folded.join('\r\n') + '\r\n';
}

export function csv(invites) {
  const rows = [['Invitation', 'Guest', 'Plus-one name', 'RSVP', 'RSVP reason', 'Meal', 'Dietary notes', 'Responded at', 'Archived']];
  for (const invite of invites) {
    for (const guest of invite.guests) {
      rows.push([invite.name, guest.name, guest.companionName,
        guest.rsvpStatus === 'tentative' ? 'Tentative' : guest.attending === null ? 'Pending' : guest.attending ? 'Attending' : 'Declined',
        guest.reason || '',
        guest.meal, guest.dietary, invite.respondedAt ?? '', invite.archived ? 'Yes' : 'No']);
    }
  }
  const cell = (value) => {
    const guarded = /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + guarded.replace(/"/g, '""') + '"';
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export const imageTypes = {
  'image/jpeg': (b) => b[0] === 255 && b[1] === 216 && b[2] === 255,
  'image/png': (b) => b[0] === 137 && new TextDecoder().decode(b.slice(1, 8)) === 'PNG\r\n\x1a\n',
  'image/gif': (b) => /^GIF8[79]a$/.test(new TextDecoder().decode(b.slice(0, 6))),
  'image/webp': (b) => /^RIFF....WEBP$/s.test(new TextDecoder('latin1').decode(b.slice(0, 12))),
};
