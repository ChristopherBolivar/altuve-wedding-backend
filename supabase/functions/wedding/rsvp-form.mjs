import { ApiError, clean } from './domain.mjs';

export const defaultRsvpCopy = {
  continueButton: 'Continue', backButton: 'Back', submitButton: 'Submit RSVP', editButton: 'Edit my response',
  confirmationTitle: 'Thank you for your response.',
  confirmationMessage: 'Your RSVP, wishes, and photo have been saved.',
  declineConfirmationTitle: 'Thank you for letting us know.',
  declineConfirmationMessage: 'We’ve saved your response. You can update it from this invitation if your plans change.',
  tentativeConfirmationTitle: 'Tentative RSVP saved.',
  tentativeConfirmationMessage: 'Open this invitation again when you’re ready to confirm.',
  takePhotoButton: 'Take a selfie', choosePhotoButton: 'Choose a photo',
  skipOption: 'Skip', noMealOption: 'No preference',
  choiceRequired: 'Choose a response to continue.', textRequired: 'Enter an answer to continue.',
  photoRequired: 'Add your selfie to submit the RSVP.',
};

export const defaultAttendanceLabels = { attending: 'Yes', declined: 'No', tentative: 'Tentative' };

const englishOpening = {
  introduction: 'You are formally invited to celebrate the wedding of {coupleNames}.',
  introductionFallback: 'You are formally invited to celebrate our wedding.',
};
const spanishOpening = {
  introduction: 'Te invitamos cordialmente a celebrar la boda de {coupleNames}.',
  introductionFallback: 'Te invitamos cordialmente a celebrar nuestra boda.',
};

function openingCopy(current, defaults, greeting) {
  return Object.fromEntries(Object.entries(defaults).map(([key, text]) => [
    key, current[key] && current[key] !== text ? current[key] : greeting + text[0].toLowerCase() + text.slice(1),
  ]));
}

export const defaultRsvpForm = {
  copy: defaultRsvpCopy,
  mealOptions: ['Chicken', 'Vegetarian'],
  ...openingCopy({}, englishOpening, '{displayName}, '),
  sections: [
    { id: 'rsvp', title: 'RSVP', components: [
      { id: 'attendance', type: 'attendance', question: 'Can you attend{date}?', companionQuestion: 'Will you be bringing your plus-one?', optionLabels: defaultAttendanceLabels },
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

const spanishCopy = {
  continueButton: 'Continuar', backButton: 'Atrás', submitButton: 'Enviar confirmación',
  editButton: 'Editar mi respuesta', confirmationTitle: 'Gracias por tu respuesta.',
  confirmationMessage: 'Guardamos tu confirmación, tu mensaje y tu foto.',
  declineConfirmationTitle: 'Gracias por avisarnos.',
  declineConfirmationMessage: 'Guardamos tu respuesta. Puedes actualizarla desde esta invitación si cambian tus planes.',
  tentativeConfirmationTitle: 'Guardamos tu respuesta provisional.',
  tentativeConfirmationMessage: 'Abre esta invitación de nuevo cuando puedas confirmar.',
  takePhotoButton: 'Tomar una selfie', choosePhotoButton: 'Elegir una foto',
  skipOption: 'Omitir', noMealOption: 'Sin preferencia',
  choiceRequired: 'Selecciona una respuesta para continuar.', textRequired: 'Escribe una respuesta para continuar.',
  photoRequired: 'Agrega tu selfie para enviar tu confirmación.',
};
const spanishFields = {
  attendance: { question: '¿Podrás acompañarnos{date}?', companionQuestion: '¿Vendrás con acompañante?',
    optionLabels: { attending: 'Sí', declined: 'No', tentative: 'Aún no lo sé' } },
  companion: { question: '¿Cómo se llama tu acompañante?' },
  meal: { question: '¿Qué te gustaría cenar?', companionQuestion: '¿Qué le gustaría cenar a tu acompañante?' },
  dietary: { question: '¿Tienes alguna restricción alimentaria?', companionQuestion: '¿Tu acompañante tiene alguna restricción alimentaria?',
    hint: 'Opcional. Cuéntanos si tienes alguna alergia alimentaria.' },
  reason: { question: 'Te vamos a extrañar. ¿Nos cuentas por qué no podrás venir?',
    tentativeQuestion: '¿Qué te impide confirmar por ahora?', hint: 'Con una nota breve basta.' },
  wish: { question: '¿Qué les deseas a los novios?' },
  selfie: { question: 'Una última cosa. ¿Puedes compartir una selfie?',
    hint: 'Toma una selfie o elige una foto de tu teléfono. Aparecerá en tu invitación privada.' },
};
const spanishMeals = new Map([['Chicken', 'Pollo'], ['Vegetarian', 'Vegetariano']]);

function translationFields(source, limits) {
  return Object.fromEntries(Object.entries(limits).flatMap(([key, limit]) =>
    Object.hasOwn(source ?? {}, key) ? [[key, clean(source[key], limit)]] : []));
}

function fieldSpanish(item) {
  const source = item.spanish;
  const result = translationFields(source, {
    question: 180, hint: 250, continueLabel: 50, backLabel: 50,
    companionQuestion: 180, tentativeQuestion: 180, checkboxLabel: 100,
  });
  if (item.type === 'attendance') {
    result.optionLabels = translationFields(source?.optionLabels, { attending: 80, declined: 80, tentative: 80 });
  }
  if (item.type === 'choice' && Array.isArray(item.options) && Array.isArray(source?.options)) {
    result.options = item.options.map((_, index) => clean(source.options[index] ?? '', 80));
  }
  return result;
}

const customTypes = ['shortText', 'longText', 'choice', 'checkbox'];
const languages = ['en', 'es'];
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

function supportedLanguages(form) {
  if (form.supportedLanguages === undefined) {
    return form.spanishEnabled === false ? ['en'] : [...languages];
  }
  const supported = form.supportedLanguages;
  if (!Array.isArray(supported) || supported.length < 1 || supported.length > languages.length ||
      new Set(supported).size !== supported.length || supported.some(language => !languages.includes(language))) {
    throw new ApiError(422, 'Enable English, Spanish, or both.');
  }
  return languages.filter(language => supported.includes(language));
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
      const buttons = {
        continueLabel: clean(item.continueLabel ?? '', 50),
        backLabel: clean(item.backLabel ?? '', 50),
      };
      if (core) {
        if (core.section !== section.id || item.type !== core.component.type) {
          throw new ApiError(422, 'Built-in fields must stay in their original section.');
        }
        const result = { id, type: item.type, question, hint, spanish: fieldSpanish(item), ...buttons };
        for (const key of ['companionQuestion', 'tentativeQuestion']) {
          if (core.component[key]) result[key] = clean(item[key] ?? core.component[key], 180, true);
        }
        if (item.type === 'attendance') {
          result.optionLabels = Object.fromEntries(Object.entries(defaultAttendanceLabels).map(
            ([key, fallback]) => [key, clean(item.optionLabels?.[key] ?? fallback, 80, true)],
          ));
          if (new Set(Object.values(result.optionLabels)).size !== 3) {
            throw new ApiError(422, 'The attendance choices must have distinct labels.');
          }
        }
        return result;
      }
      if (!customTypes.includes(item.type) || !branches.includes(item.branch) || typeof item.required !== 'boolean') {
        throw new ApiError(422, 'Choose a valid field type, branch, and requirement setting.');
      }
      const result = { id, type: item.type, question, hint, branch: item.branch, required: item.required, spanish: fieldSpanish(item), ...buttons };
      if (item.type === 'checkbox') result.checkboxLabel = clean(item.checkboxLabel ?? 'Yes', 100, true);
      if (item.condition != null) {
        result.condition = { field: clean(item.condition.field, 60, true), value: clean(item.condition.value, 80, true) };
      }
      if (item.type === 'choice') {
        if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 8) {
          throw new ApiError(422, 'Radio fields need two to eight choices.');
        }
        result.options = item.options.map(option => clean(option, 80, true));
        if (new Set(result.options).size !== result.options.length) throw new ApiError(422, 'Radio choices must be unique.');
      }
      return result;
    });
    for (const [index, item] of components.entries()) {
      if (!item.condition) continue;
      const source = components.slice(0, index).find(candidate => candidate.id === item.condition.field);
      const valid = source?.type === 'choice' ? source.options.includes(item.condition.value) :
        source?.type === 'checkbox' && item.condition.value === 'checked';
      if (!valid) throw new ApiError(422, `Choose an earlier radio or checkbox answer for the logic on “${item.question}”.`);
    }
    return { id, title: clean(section.title, 80, true), components };
  });
  if (componentIds.size > 30 || sections[0].id !== 'rsvp' || sections.at(-1).id !== 'closing' ||
    sections[0].components[0]?.id !== 'attendance' || sections.at(-1).components.at(-2)?.id !== 'wish' ||
    sections.at(-1).components.at(-1)?.id !== 'selfie' || [...reference.keys()].some(id => !componentIds.has(id))) {
    throw new ApiError(422, 'Keep RSVP first and finish with wishes and selfie. The form can contain up to 30 fields.');
  }
  const mealInput = form.mealOptions ?? defaultRsvpForm.mealOptions;
  if (!Array.isArray(mealInput) || mealInput.length > 12) {
    throw new ApiError(422, 'Add up to 12 meal choices.');
  }
  const mealOptions = mealInput.map(option => clean(option, 100, true));
  if (new Set(mealOptions.map(option => option.toLowerCase())).size !== mealOptions.length) {
    throw new ApiError(422, 'Use a different name for each meal choice.');
  }
  const enabledLanguages = supportedLanguages(form);
  return {
    mealOptions,
    supportedLanguages: enabledLanguages,
    spanishEnabled: enabledLanguages.includes('es'),
    spanish: {
      ...translationFields(form.spanish, { introduction: 250, introductionFallback: 250 }),
      copy: translationFields(form.spanish?.copy, Object.fromEntries(Object.keys(defaultRsvpCopy)
        .map(key => [key, key.endsWith('Message') ? 250 : 100]))),
      mealOptions: mealOptions.map((_, index) => clean(form.spanish?.mealOptions?.[index] ?? '', 100)),
    },
    copy: Object.fromEntries(Object.entries(defaultRsvpCopy).map(([key, fallback]) =>
      [key, clean(form.copy?.[key] ?? fallback, key.endsWith('Message') ? 250 : 100, true)])),
    introduction: clean(form.introduction, 250, true),
    introductionFallback: clean(form.introductionFallback, 250, true),
    sections,
  };
}

export function rsvpFormWithDefaults(form) {
  form ??= defaultRsvpForm;
  const mealOptions = form.mealOptions ?? defaultRsvpForm.mealOptions;
  const enabledLanguages = supportedLanguages(form);
  return {
    ...form,
    mealOptions,
    supportedLanguages: enabledLanguages,
    spanishEnabled: enabledLanguages.includes('es'),
    ...openingCopy(form, englishOpening, '{displayName}, '),
    spanish: {
      ...form.spanish,
      ...openingCopy(form.spanish ?? {}, spanishOpening, '{displayName}, '),
      mealOptions: mealOptions.map((meal, index) => form.spanish?.mealOptions?.[index] || spanishMeals.get(meal) || ''),
      copy: { ...spanishCopy, ...form.spanish?.copy },
    },
    copy: { ...defaultRsvpCopy, ...form.copy },
    sections: form.sections.map(section => ({
      ...section,
      components: section.components.map(item => {
        const defaults = spanishFields[item.id];
        const spanish = { ...defaults, ...item.spanish };
        if (item.type === 'attendance') {
          return { ...item, optionLabels: { ...defaultAttendanceLabels, ...item.optionLabels },
            spanish: { ...spanish, optionLabels: { ...defaults.optionLabels, ...item.spanish?.optionLabels } } };
        }
        if (item.type === 'choice') spanish.options = item.options.map((_, index) => spanish.options?.[index] ?? '');
        return { ...item, spanish };
      }),
    })),
  };
}

function responseStatus(answer) {
  return answer.status ?? (answer.attending === true ? 'attending' : answer.attending === false ? 'declined' : '');
}

export function validateFormAnswers(form, guests, roster, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError(422, 'Submit valid form answers.');
  const known = new Map(roster.map(guest => [guest.id, guest]));
  const namedGuests = roster.filter(guest => !guest.plusOne);
  const primary = guests.find(answer => answer?.id === namedGuests[0]?.id);
  const shortPath = namedGuests.length === 1 && primary && ['declined', 'tentative'].includes(responseStatus(primary));
  const results = {};
  for (const section of form.sections) {
    if (shortPath && section.id === 'closing') continue;
    const subjects = section.id === 'rsvp' ? (shortPath ? [primary] : guests) : primary ? [primary] : [];
    for (const guest of subjects) {
      if (!guest || !known.has(guest.id)) continue;
      for (const item of section.components) {
        if (!customTypes.includes(item.type) ||
          (item.branch !== 'all' && item.branch !== responseStatus(guest))) continue;
        const answerKey = (id) => section.id === 'rsvp' ? id + ':' + guest.id : id;
        const key = answerKey(item.id);
        if (item.condition && results[answerKey(item.condition.field)]?.value !== item.condition.value) continue;
        const answer = clean(Object.hasOwn(raw, key) ? raw[key] : '', item.type === 'longText' ? 1000 : 160);
        if ((item.required && !answer) || (answer && item.type === 'choice' && !item.options.includes(answer)) ||
          (answer && item.type === 'checkbox' && answer !== 'checked')) {
          throw new ApiError(422, `Answer “${item.question}” before submitting.`);
        }
        if (answer) results[key] = { question: item.question, answer: item.type === 'checkbox' ? item.checkboxLabel : answer, value: answer, guest: section.id === 'rsvp' ? known.get(guest.id).name : '' };
      }
    }
  }
  return results;
}
