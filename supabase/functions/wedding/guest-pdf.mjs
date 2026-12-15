import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';

const columns = [
  [112, 'Guest name'], [102, 'Display name'], [96, 'City / State'], [86, 'Languages spoken'],
  [84, 'Preferred language'], [120, 'Relationship'], [112, 'Plus-one'],
];
const languages = { en: 'English', es: 'Spanish' };
const sides = { bride: 'Bride', groom: 'Groom', both: 'Both' };
const ink = rgb(.14, .19, .16);
const muted = rgb(.32, .37, .33);
const headerBackground = rgb(.90, .93, .90);
const alternateBackground = rgb(.97, .98, .97);
const pageSize = [792, 612];
const margin = 40;
const lineHeight = 12;
const fontSize = 9;
const padding = 7;

function supportedText(value, supported) {
  if (!value) return '';
  return [...String(value).normalize('NFC')].map(char => {
    if (/\s/u.test(char)) return char === '\n' ? '\n' : ' ';
    if (supported.has(char.codePointAt(0))) return char;
    const basic = char.normalize('NFKD').replace(/\p{Mark}/gu, '');
    return [...basic].every(letter => supported.has(letter.codePointAt(0))) ? basic : '?';
  }).join('');
}

function wrapText(text, font, width) {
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

function guestColumns(guest, displayName, address, companions) {
  const display = displayName === guest.name ? '' : displayName;
  const spoken = (address.languagesSpoken ?? []).map(code => languages[code]).filter(Boolean);
  const preferred = spoken.length === 1 ? spoken[0] : languages[address.preferredLanguage];
  return [
    guest.name, display, [address.city, address.region].filter(Boolean).join(', '),
    spoken.join(', '), preferred, relationship(address),
    companions.map(person => person.companionName || 'Allowed').join(', '),
  ];
}

export async function renderGuestPdf(invitations, addresses, mode) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Wedding guest list - ' + (mode === 'extended' ? 'Extended' : 'Slim'));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());
  const totalWidth = columns.reduce((sum, [width]) => sum + width, 0);
  const count = invitations.reduce((sum, invitation) => sum + invitation.guests.filter(guest => !guest.plusOne).length, 0);
  const pages = [];
  let page;
  let cursor;

  function text(value, x, y, options = {}) {
    page.drawText(value, { x, y, font: options.font ?? regular, size: options.size ?? fontSize, color: options.color ?? ink });
  }

  function horizontalCells(draw) {
    let x = margin;
    columns.forEach(([width, title], index) => {
      draw(x + padding, width, title, index);
      x += width;
    });
  }

  function addPage() {
    page = pdf.addPage(pageSize);
    pages.push(page);
    text('Wedding guest list', margin, 553, { font: bold, size: 23 });
    text((mode === 'extended' ? 'Extended' : 'Slim') + '  |  ' + count + (count === 1 ? ' guest' : ' guests'), margin, 533, { color: muted });
    page.drawRectangle({ x: margin, y: 496, width: totalWidth, height: 22, color: headerBackground });
    horizontalCells((x, _width, title) => text(title, x, 504, { font: bold, size: 8 }));
    cursor = 496;
  }

  function line(value, x, y, options) {
    if (value) text(value, x, y, options);
  }

  addPage();
  if (!count) text('No guests match the selected filters.', margin + padding, cursor - 19, { color: muted });
  let rowIndex = 0;
  for (const invitation of invitations) {
    const named = invitation.guests.filter(guest => !guest.plusOne);
    const companions = invitation.guests.filter(guest => guest.plusOne);
    for (const [index, guest] of named.entries()) {
      const plusOnes = index === 0 ? companions : [];
      const address = addresses.get(guest.id) ?? {};
      const values = guestColumns(guest, named.length === 1 ? invitation.displayName : '', address, plusOnes);
      const cells = values.map((value, column) => wrapText(supportedText(value, supported), column === 0 ? bold : regular, columns[column][0] - 2 * padding));
      const cellHeight = Math.max(...cells.map(cell => cell.length)) * lineHeight;
      const notes = mode === 'extended' ? [guest, ...plusOnes].flatMap((person, personIndex) => {
        const details = [person.meal && ('Meal: ' + person.meal), person.dietary && ('Dietary: ' + person.dietary)].filter(Boolean);
        if (personIndex && !details.length) return [];
        const prefix = personIndex ? (person.companionName || 'Plus-one') + ' - ' : '';
        return wrapText(supportedText(prefix + (details.join('  |  ') || 'Dietary: Not provided'), supported), regular, totalWidth - 2 * padding);
      }) : [];
      const height = cellHeight + (notes.length ? 3 + notes.length * lineHeight : 0) + 2 * padding;
      if (cursor - height < 46) addPage();
      if (rowIndex++ % 2 === 1) {
        page.drawRectangle({ x: margin, y: cursor - height, width: totalWidth, height, color: alternateBackground });
      }
      horizontalCells((x, _width, _title, col) => {
        cells[col].forEach((value, row) => line(value, x, cursor - padding - fontSize - row * lineHeight,
          { font: col === 0 ? bold : regular }));
      });
      notes.forEach((value, row) => line(value, margin + padding, cursor - padding - cellHeight - 3 - fontSize - row * lineHeight, { color: muted }));
      cursor -= height;
    }
  }
  for (const [index, sheet] of pages.entries()) {
    const label = 'Page ' + (index + 1) + ' of ' + pages.length;
    sheet.drawText(label, { x: pageSize[0] - margin - regular.widthOfTextAtSize(label, 8), y: 25, size: 8, font: regular, color: muted });
  }
  return pdf.save();
}
