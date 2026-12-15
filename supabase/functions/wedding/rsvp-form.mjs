import { ApiError, clean } from './domain.mjs';

export const defaultRsvpForm = {
  introduction: 'You are formally invited to celebrate the wedding of {coupleNames}.',
  introductionFallback: 'You are formally invited to celebrate our wedding.',
  sections: [
    { id: 'rsvp', title: 'RSVP', components: [
      { id: 'attendance', type: 'attendance', question: 'Can you attend{date}?', companionQuestion: 'Will you be bringing your plus-one?' },
      { id: 'companion', type: 'companion', question: 'What is your plus-one’s name?' },
      { id: 'meal', type: 'meal', question: 'What would you like for dinner?', companionQuestion: 'What would your plus-one like for dinner?' },
      { id: 'dietary', type: 'dietary', question: 'Do you have any dietary restrictions?', companionQuestion: 'Does your plus-one have any dietary restrictions?', hint: 'Optional. Include any food allergies we should know about.' },
      { id: 'reason', type: 'reason', question: 'We’ll miss you. Would you share why you can’t make it?', tentativeQuestion: 'What’s keeping your plans open?', hint: 'A brief note is enough.' },
    ] },
    { id: 'closing', title: 'Wishes and selfie', components: [
      { id: 'wish', type: 'wish', question: 'What would you like to wish the couple?' },
      { id: 'selfie', type: 'selfie', question: 'One last thing. Can you share a selfie?', hint: 'Take a selfie or choose a photo from your phone. It will appear on your private invitation.' },
    ] },
  ],
};

const customTypes = ['shortText', 'longText', 'choice'];
const branches = ['all', 'attending', 'declined', 'tentative'];
const reference = new Map(defaultRsvpForm.sections.flatMap(section =>
  section.components.map(component => [component.id, { section: section.id, component }])));
const stableId = /^[A-Za-z0-9_-]{1,60}$/;

function validId(value, used) {
  if (typeof value !== 'string' || !stableId.test(value) || used.has(value)) {
    throw new ApiError(422, 'The form contains a missing or duplicate section or field ID.');
  }
  used.add(value);
  return value;
}

export function validateRsvpForm(form) {
  if (!form || !Array.isArray(form.sections) || form.sections.length < 2 || form.sections.length > 7) {
    throw new ApiError(422, 'Use between two and seven sections.');
  }
  const sectionIds = new Set();
  const componentIds = new Set();
  const sections = form.sections.map((section) => {
    if (!section || !Array.isArray(section.components) || section.components.length > 18) {
      throw new ApiError(422, 'Each section can hold up to 18 fields.');
    }
    const id = validId(section.id, sectionIds);
    const components = section.components.map((item) => {
      if (!item) throw new ApiError(422, 'A field is missing.');
      const id = validId(item.id, componentIds);
      const core = reference.get(id);
      const question = clean(item.question, 180, true);
      const hint = clean(item.hint ?? '', 250);
      if (core) {
        if (core.section !== section.id || item.type !== core.component.type) {
          throw new ApiError(422, 'Built-in fields must stay in their original section.');
        }
        const result = { id, type: item.type, question, hint };
        for (const key of ['companionQuestion', 'tentativeQuestion']) {
          if (core.component[key]) result[key] = clean(item[key] ?? core.component[key], 180, true);
        }
        return result;
      }
      if (!customTypes.includes(item.type) || !branches.includes(item.branch) || typeof item.required !== 'boolean') {
        throw new ApiError(422, 'Choose a valid field type, branch, and requirement setting.');
      }
      const result = { id, type: item.type, question, hint, branch: item.branch, required: item.required };
      if (item.type === 'choice') {
        if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 8) {
          throw new ApiError(422, 'Radio fields need two to eight choices.');
        }
        result.options = item.options.map(option => clean(option, 80, true));
        if (new Set(result.options).size !== result.options.length) throw new ApiError(422, 'Radio choices must be unique.');
      }
      return result;
    });
    return { id, title: clean(section.title, 80, true), components };
  });
  if (componentIds.size > 30 || sections[0].id !== 'rsvp' || sections.at(-1).id !== 'closing' ||
    sections[0].components[0]?.id !== 'attendance' || sections.at(-1).components.at(-2)?.id !== 'wish' ||
    sections.at(-1).components.at(-1)?.id !== 'selfie' || [...reference.keys()].some(id => !componentIds.has(id))) {
    throw new ApiError(422, 'Keep RSVP first and finish with wishes and selfie. The form can contain up to 30 fields.');
  }
  return {
    introduction: clean(form.introduction, 250, true),
    introductionFallback: clean(form.introductionFallback, 250, true),
    sections,
  };
}

function responseStatus(answer) {
  return answer.status ?? (answer.attending === true ? 'attending' : answer.attending === false ? 'declined' : '');
}

export function validateFormAnswers(form, guests, roster, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError(422, 'Submit valid form answers.');
  const known = new Map(roster.map(guest => [guest.id, guest]));
  const primary = guests.find(answer => known.has(answer?.id) && !known.get(answer.id).plusOne);
  const results = {};
  for (const section of form.sections) {
    const subjects = section.id === 'rsvp' ? guests : primary ? [primary] : [];
    for (const guest of subjects) {
      if (!guest || !known.has(guest.id)) continue;
      for (const item of section.components) {
        if (!customTypes.includes(item.type) ||
          (item.branch !== 'all' && item.branch !== responseStatus(guest))) continue;
        const key = section.id === 'rsvp' ? item.id + ':' + guest.id : item.id;
        const answer = clean(Object.hasOwn(raw, key) ? raw[key] : '', item.type === 'longText' ? 1000 : 160);
        if ((item.required && !answer) || (answer && item.type === 'choice' && !item.options.includes(answer))) {
          throw new ApiError(422, `Answer “${item.question}” before submitting.`);
        }
        if (answer) results[key] = { question: item.question, answer, guest: section.id === 'rsvp' ? known.get(guest.id).name : '' };
      }
    }
  }
  return results;
}
