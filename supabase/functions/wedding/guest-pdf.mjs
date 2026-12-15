import { PDFDocument, StandardFonts, clip, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb } from 'npm:pdf-lib@1.17.1';

import { pdfPortrait } from './pdf-portraits.mjs';
const languages = { en: 'English', es: 'Spanish' };
const sides = { bride: 'Bride', groom: 'Groom', both: 'Both' };
const ink = rgb(.14, .19, .16);
const muted = rgb(.32, .37, .33);
const border = rgb(.83, .87, .83);
const portraitBackground = rgb(.91, .94, .90);
const diningBackground = rgb(.94, .96, .93);
const pageSize = [612, 792];
const margin = 34;
const cardWidth = pageSize[0] - 2 * margin;
const padding = 14;
const portraitWidth = 142;
const portraitHeight = 146;
const bodySize = 10;
const bodyLeading = 13;
const fieldGap = 14;
const cardGap = 15;

function supportedText(value, supported) {
  if (!value) return '';
  return [...String(value).normalize('NFC')].map(char => {
    if (/\s/u.test(char)) return char === '\n' ? '\n' : ' ';
    if (supported.has(char.codePointAt(0))) return char;
    const basic = char.normalize('NFKD').replace(/\p{Mark}/gu, '');
    return [...basic].every(letter => supported.has(letter.codePointAt(0))) ? basic : '?';
  }).join('');
}

function wrapText(text, font, width, fontSize) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (let word of paragraph.trim().split(/\s+/)) {
      const candidate = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= width) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      while (font.widthOfTextAtSize(word, fontSize) > width) {
        let end = 1;
        while (font.widthOfTextAtSize(word.slice(0, end + 1), fontSize) <= width) end++;
        lines.push(word.slice(0, end));
        word = word.slice(end);
      }
      line = word;
    }
    lines.push(line);
  }
  return lines;
}

function relationship(address) {
  const value = address.relationship === 'other' ? address.relationshipOther : address.relationship;
  if (!value) return '';
  const title = value.charAt(0).toUpperCase() + value.slice(1);
  const side = sides[address.relationshipTo];
  return side ? title + ' (' + side + ')' : title;
}

function profileDetails(address, companions, extended) {
  const spoken = (address.languagesSpoken ?? []).map(code => languages[code]).filter(Boolean);
  const preferred = spoken.length === 1 ? spoken[0] : languages[address.preferredLanguage];
  const details = [
    ['City and state', [address.city, address.region].filter(Boolean).join(', ')],
    ['Relationship', relationship(address)],
    ['Languages spoken', spoken.join(', ')],
    ['Preferred language', preferred],
  ];
  if (!extended && companions.length) {
    details.push(['Plus-one', companions.map(person => person.companionName || 'Allowed').join(', ')]);
  }
  return details;
}

const groupNames = ['Groomsmen', 'Bridesmaids', 'Immediate family', 'Extended family and in-laws', 'Other wedding party', 'Other guests'];
const immediateFamily = new Set([
  'spouse', 'partner', 'parent', 'mother', 'father', 'stepparent', 'sibling', 'sister',
  'brother', 'child', 'daughter', 'son', 'stepchild',
]);
const extendedFamily = new Set([
  'grandparent', 'grandmother', 'grandfather', 'grandchild', 'granddaughter', 'grandson',
  'aunt', 'uncle', 'cousin', 'niece', 'nephew', 'in-law', 'mother-in-law', 'father-in-law',
  'sister-in-law', 'brother-in-law', 'daughter-in-law', 'son-in-law',
]);

function guestCardGroup({ partyRole, relationship }) {
  if (['best-man', 'groomsman'].includes(partyRole)) return 0;
  if (['maid-of-honor', 'matron-of-honor', 'bridesmaid'].includes(partyRole)) return 1;
  if (immediateFamily.has(relationship)) return 2;
  if (extendedFamily.has(relationship)) return 3;
  if (partyRole && partyRole !== 'guest') return 4;
  return 5;
}

export async function renderGuestPdf(invitations, addresses, mode, loadPhoto, logger = console, sort = 'group') {
  const pdf = await PDFDocument.create();
  const extended = mode === 'extended';
  const title = 'Wedding guest cards';
  pdf.setTitle(title + ' - ' + (extended ? 'Extended' : 'Slim'));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());
  const count = invitations.reduce((sum, invitation) => sum + invitation.guests.filter(guest => !guest.plusOne).length, 0);
  const cards = invitations.flatMap(invitation => {
    const named = invitation.guests.filter(guest => !guest.plusOne);
    const companions = invitation.guests.filter(guest => guest.plusOne);
    return named.map((guest, index) => {
      const address = addresses.get(guest.id) ?? {};
      return {
        invitation, guest, address, group: guestCardGroup(address),
        displayName: named.length === 1 ? invitation.displayName : '',
        companions: index === 0 ? companions : [],
        hasPortrait: index === 0,
      };
    });
  });
  const byName = new Intl.Collator('en', { sensitivity: 'base' });
  const groupCards = sort === 'group';
  cards.sort((left, right) => (groupCards ? left.group - right.group : 0) || byName.compare(left.guest.name, right.guest.name));
  const pages = [];
  let page;
  let cursor;

  const lines = (value, width, size = bodySize, font = regular) => wrapText(supportedText(value, supported), font, width, size);
  function text(value, x, y, { font = regular, size = bodySize, color = ink } = {}) {
    if (value) page.drawText(value, { x, y, font, size, color });
  }
  function textLines(values, x, y, leading, style) {
    values.forEach((value, index) => text(value, x, y - index * leading, style));
  }

  function addPage() {
    page = pdf.addPage(pageSize);
    pages.push(page);
    text(title, margin, 741, { font: bold, size: 24 });
    text((extended ? 'Extended' : 'Slim') + '  |  ' + count + (count === 1 ? ' guest' : ' guests'), margin, 720, { color: muted });
    cursor = 700;
  }

  function drawPortrait(image, name, x, top) {
    if (image) {
      const scale = Math.max(portraitWidth / image.width, portraitHeight / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      page.pushOperators(pushGraphicsState(), rectangle(x, top - portraitHeight, portraitWidth, portraitHeight), clip(), endPath());
      page.drawImage(image, { x: x + (portraitWidth - width) / 2, y: top - (height + portraitHeight) / 2, width, height });
      page.pushOperators(popGraphicsState());
      return;
    }
    page.drawRectangle({ x, y: top - portraitHeight, width: portraitWidth, height: portraitHeight, color: portraitBackground });
    const initials = supportedText(name.trim().split(/\s+/).map(word => [...word][0]).filter(Boolean).slice(0, 2).join('').toUpperCase(), supported);
    const size = 38;
    text(initials, x + (portraitWidth - bold.widthOfTextAtSize(initials, size)) / 2,
      top - (portraitHeight + size) / 2 + 4, { font: bold, size, color: muted });
  }

  function profileLayout(guest, displayName, address, companions) {
    const width = cardWidth - portraitWidth - 3 * padding;
    const fieldWidth = (width - fieldGap) / 2;
    const name = lines(guest.name, width, 21, bold);
    const alias = displayName && displayName !== guest.name ? lines('Goes by ' + displayName, width) : [];
    const fields = profileDetails(address, companions, extended).map(([label, value]) => ({
      label, value: lines(value || 'Not provided', fieldWidth),
    }));
    const rows = [];
    for (let index = 0; index < fields.length; index += 2) {
      const pair = fields.slice(index, index + 2);
      rows.push({ pair, height: 23 + Math.max(...pair.map(field => field.value.length)) * bodyLeading });
    }
    const height = name.length * 25 + alias.length * bodyLeading + 11 + rows.reduce((sum, row) => sum + row.height, 0);
    return { name, alias, rows, fieldWidth, height: Math.max(portraitHeight, height) + 2 * padding };
  }

  function diningLayout(guest, companions) {
    if (!extended) return [];
    const labelWidth = 150;
    return [guest, ...companions].map((person, index) => {
      const name = lines(index ? person.companionName || 'Plus-one' : person.name, labelWidth, 11, bold);
      const meal = lines(person.meal || 'Meal not selected', labelWidth);
      const notes = lines(person.dietary || 'Not provided', cardWidth - labelWidth - 3 * padding, bodySize, bold);
      const roleHeight = index && person.companionName ? 12 : 0;
      const height = Math.max(roleHeight + (name.length + meal.length) * bodyLeading, 13 + notes.length * bodyLeading) + 2 * padding;
      return { name, meal, notes, labelWidth, roleHeight, height };
    });
  }

  function drawCard(profile, dining, image, name) {
    const profileBottom = cursor - profile.height;
    const bottom = profileBottom - dining.reduce((sum, row) => sum + row.height, 0);
    page.drawRectangle({ x: margin, y: bottom, width: cardWidth, height: cursor - bottom, color: rgb(1, 1, 1) });
    drawPortrait(image, name, margin + padding, cursor - padding);
    const x = margin + portraitWidth + 2 * padding;
    let y = cursor - padding;
    textLines(profile.name, x, y - 21, 25, { font: bold, size: 21 });
    y -= profile.name.length * 25;
    textLines(profile.alias, x, y - bodySize, bodyLeading, { color: muted });
    y -= profile.alias.length * bodyLeading + 11;
    for (const row of profile.rows) {
      row.pair.forEach((field, column) => {
        const offset = x + column * (profile.fieldWidth + fieldGap);
        text(field.label, offset, y - 9, { size: 9, font: bold, color: muted });
        textLines(field.value, offset, y - 23, bodyLeading);
      });
      y -= row.height;
    }
    let diningTop = profileBottom;
    for (const row of dining) {
      page.drawRectangle({ x: margin, y: diningTop - row.height, width: cardWidth, height: row.height, color: diningBackground });
      page.drawLine({ start: { x: margin, y: diningTop }, end: { x: margin + cardWidth, y: diningTop }, color: border, thickness: .6 });
      const left = margin + padding;
      const baseline = diningTop - padding - 10;
      if (row.roleHeight) text('Plus-one', left, baseline, { size: 9, color: muted });
      textLines(row.name, left, baseline - row.roleHeight, bodyLeading, { font: bold, size: 11 });
      textLines(row.meal, left, baseline - row.roleHeight - row.name.length * bodyLeading, bodyLeading);
      const right = left + row.labelWidth + padding;
      text('Dietary notes', right, baseline, { size: 9, color: muted });
      textLines(row.notes, right, baseline - 13, bodyLeading, { font: bold });
      diningTop -= row.height;
    }
    page.drawRectangle({ x: margin, y: bottom, width: cardWidth, height: cursor - bottom, borderWidth: .7, borderColor: border });
    cursor = bottom - cardGap;
  }

  async function portraitFor(invitation) {
    const photo = await loadPhoto(invitation.id);
    if (!photo) return null;
    try {
      return await pdf.embedJpg(await pdfPortrait(photo, portraitWidth, portraitHeight));
    } catch (error) {
      logger.warn('Guest PDF portrait could not be rendered', invitation.id, error.name);
      return null;
    }
  }

  addPage();
  if (!count) text('No guests match the selected filters.', margin, cursor - 18, { color: muted });
  let currentGroup = -1;
  for (let offset = 0; offset < cards.length; offset += 6) {
    const batch = cards.slice(offset, offset + 6);
    const photos = await Promise.all(batch.map(card => card.hasPortrait ? portraitFor(card.invitation) : null));
    for (const [position, card] of batch.entries()) {
      const profile = profileLayout(card.guest, card.displayName, card.address, card.companions);
      const dining = diningLayout(card.guest, card.companions);
      const height = profile.height + dining.reduce((sum, row) => sum + row.height, 0);
      const heading = groupCards && currentGroup !== card.group;
      if (cursor - height - (heading ? 22 : 0) < 46) {
        addPage();
        currentGroup = -1;
      }
      if (groupCards && currentGroup !== card.group) {
        text(groupNames[card.group], margin, cursor - 12, { font: bold, size: 12 });
        cursor -= 22;
        currentGroup = card.group;
      }
      drawCard(profile, dining, photos[position], card.guest.name);
    }
  }
  for (const [index, sheet] of pages.entries()) {
    const label = 'Page ' + (index + 1) + ' of ' + pages.length;
    sheet.drawText(label, { x: pageSize[0] - margin - regular.widthOfTextAtSize(label, 8), y: 25, size: 8, font: regular, color: muted });
  }
  return pdf.save();
}
