'use strict';

(() => {
  const types = { shortText: 'Short text', longText: 'Long text', choice: 'Radio choices', checkbox: 'Checkbox' };
  const core = {
    attendance: 'Attendance', companion: 'Plus-one name', meal: 'Meal choice',
    dietary: 'Dietary notes', reason: 'Reason', wish: 'Wishes', selfie: 'Selfie',
  };
  const locked = new Set(['attendance', 'wish', 'selfie']);
  const branches = { all: 'All paths', attending: 'Yes', declined: 'No', tentative: 'Tentative' };
  const outcomes = {
    attending: { summary: 'Guest details · Wishes · Selfie', status: 'Attending', title: 'confirmationTitle', message: 'confirmationMessage' },
    declined: { summary: 'Decline reason · Finish RSVP', status: 'Declined', title: 'declineConfirmationTitle', message: 'declineConfirmationMessage' },
    tentative: { summary: 'Tentative reason · Finish RSVP', status: 'Tentative', title: 'tentativeConfirmationTitle', message: 'tentativeConfirmationMessage' },
  };
  const variables = {
    displayName: { label: 'Display name (or guest name)', sample: 'Uncle Jeff' },
    guestName: { label: 'Guest name', sample: 'Jeff Alvarez' },
    coupleNames: { label: 'Couple’s names', sample: 'the couple' },
    weddingDate: { label: 'Wedding date and time', sample: 'Saturday, June 12 at 4:00 PM' },
    venueName: { label: 'Venue name', sample: 'the wedding venue' },
  };
  let state;
  let selection = { kind: 'intro' };
  let previewIndex = 0;
  const previewValues = new Map();
  let inspector = 'text';
  let dragging;
  let saving = false;

  function button(label, callback, disabled = false) {
    const item = node('button', label);
    item.type = 'button';
    item.onclick = callback;
    item.disabled = disabled;
    return item;
  }

  const clone = (value) => structuredClone(value);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const current = () => state.working;
  const sectionById = id => current().sections.find(section => section.id === id);
  const attendance = () => current().sections[0].components[0];
  const attendanceLabels = () => attendance().optionLabels;
  const attendanceSelection = { kind: 'field', section: 'rsvp', field: 'attendance' };
  const branchName = branch => attendanceLabels()?.[branch] || branches[branch];
  const copyLabels = {
    continueButton: 'Continue button', backButton: 'Back button', submitButton: 'Submit button',
    editButton: 'Edit response button', confirmationTitle: 'Confirmation heading',
    confirmationMessage: 'Confirmation message', declineConfirmationTitle: 'Decline confirmation heading',
    declineConfirmationMessage: 'Decline confirmation message', tentativeConfirmationTitle: 'Tentative confirmation heading',
    tentativeConfirmationMessage: 'Tentative confirmation message', takePhotoButton: 'Take photo button',
    choosePhotoButton: 'Choose photo button', skipOption: 'Skip option', noMealOption: 'No meal preference option',
    choiceRequired: 'Missing choice message', textRequired: 'Missing text message', photoRequired: 'Missing photo message',
  };

  function selectedSection() {
    return sectionById(selection.section) ?? current().sections[0];
  }

  function mark(message) {
    byId('builder-status').textContent = message;
  }

  function refreshButtons() {
    const dirty = !same(state.working, state.draft);
    const differs = !same(state.working, state.published);
    byId('builder-save').disabled = saving || !dirty;
    byId('builder-publish').disabled = saving || !differs;
    if (!saving) mark(dirty ? 'Unsaved changes.' : differs ? 'Draft saved. Publish to update guest links.' : 'This matches the live form.');
  }

  function changed(settings = false) {
    renderOutline();
    if (settings) renderSettings();
    renderPreview();
    refreshButtons();
  }

  function showBuilderPane(pane, focus = false) {
    byId('builder-panel').dataset.builderPane = pane;
    byId('builder-mobile-canvas').setAttribute('aria-pressed', String(pane === 'canvas'));
    byId('builder-mobile-settings').setAttribute('aria-pressed', String(pane === 'settings'));
    if (focus && pane === 'settings' && matchMedia('(max-width: 760px)').matches) {
      byId('builder-settings-title').focus();
    }
  }

  function choose(next, tab = 'text') {
    selection = next;
    inspector = tab;
    renderOutline();
    renderSettings();
    showBuilderPane('settings', true);
  }

  function addSection() {
    if (current().sections.length >= 7) {
      mark('You can have up to seven sections.');
      return;
    }
    const section = { id: crypto.randomUUID(), title: 'New section', components: [] };
    current().sections.splice(-1, 0, section);
    selection = { kind: 'section', section: section.id };
    changed(true);
    showBuilderPane('settings');
    byId('builder-settings').querySelector('input')?.focus();
  }

  function targetIndex(section, index) {
    const first = section.id === 'rsvp' ? 1 : 0;
    const last = section.id === 'closing' ? section.components.length - 2 : section.components.length;
    return Math.min(Math.max(index, first), last);
  }

  function addField(type, section, index = section.components.length, branch = 'all') {
    if (section.components.length >= 18 || current().sections.flatMap(item => item.components).length >= 30) {
      mark('The form has reached its field limit.');
      return;
    }
    const item = {
      id: crypto.randomUUID(), type, question: type === 'choice' ? 'Choose an option' : 'New question',
      hint: '', branch, required: false, spanish: {},
      ...(type === 'choice' ? { options: ['Option 1', 'Option 2'], spanish: { options: ['', ''] } } : {}),
      ...(type === 'checkbox' ? { checkboxLabel: 'Yes' } : {}),
    };
    section.components.splice(targetIndex(section, index), 0, item);
    selection = { kind: 'field', section: section.id, field: item.id,
      ...(branch !== 'all' && { fromBranch: branch }) };
    inspector = 'text';
    changed(true);
    showBuilderPane('settings');
    byId('builder-settings').querySelector('input')?.focus();
  }

  function moveField(source, id, target, index) {
    const from = source.components.findIndex(item => item.id === id);
    const item = source.components[from];
    if (!item || locked.has(id) || (source !== target && (core[id] || target.components.length >= 18))) return;
    if (source === target && from < index) index--;
    source.components.splice(from, 1);
    target.components.splice(targetIndex(target, index), 0, item);
    selection = { kind: 'field', section: target.id, field: item.id };
    changed(true);
  }

  function moveSection(id, before) {
    const sections = current().sections;
    const from = sections.findIndex(section => section.id === id);
    if (from <= 0 || from === sections.length - 1) return;
    const target = sections.findIndex(section => section.id === before);
    if (target === from) return;
    const [section] = sections.splice(from, 1);
    const adjusted = target > from ? target - 1 : target;
    sections.splice(Math.min(Math.max(1, adjusted), sections.length - 1), 0, section);
    changed(true);
  }

  function draggable(element, data) {
    element.draggable = true;
    element.ondragstart = event => {
      event.stopPropagation();
      dragging = data;
      event.dataTransfer.setData('text/plain', JSON.stringify(data));
      event.dataTransfer.effectAllowed = data.kind === 'palette' ? 'copy' : 'move';
    };
    element.ondragend = () => {
      dragging = undefined;
      byId('builder-outline').querySelectorAll('.builder-over').forEach(item => item.classList.remove('builder-over'));
    };
  }

  function dropTarget(element, accepts, drop) {
    element.ondragover = event => {
      if (!dragging || !accepts(dragging)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = dragging.kind === 'palette' ? 'copy' : 'move';
      element.classList.add('builder-over');
    };
    element.ondragleave = event => {
      if (!element.contains(event.relatedTarget)) element.classList.remove('builder-over');
    };
    element.ondrop = event => {
      if (!dragging || !accepts(dragging)) return;
      event.preventDefault();
      event.stopPropagation();
      const data = dragging;
      dragging = undefined;
      element.classList.remove('builder-over');
      drop(data);
    };
  }

  function acceptsField(section, data) {
    return data.kind === 'palette' ||
      (data.kind === 'field' && !locked.has(data.field) && (data.section === section.id || !core[data.field]));
  }

  function dropField(section, index, data) {
    if (data.kind === 'palette') addField(data.type, section, index);
    else moveField(sectionById(data.section), data.field, section, index);
  }

  function branchPicker() {
    const group = node('div', '');
    group.className = 'builder-branches';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Attendance paths');
    for (const [branch, outcome] of Object.entries(outcomes)) {
      const chain = node('section', '');
      chain.className = 'builder-chain';
      chain.dataset.branch = branch;
      const route = button(branchName(branch), () => choose({ kind: 'path', branch, section: 'rsvp' }));
      route.className = 'builder-branch';
      route.setAttribute('aria-pressed', String(selection.kind === 'path' && selection.branch === branch));
      route.append(node('small', outcome.status + ' path'));
      chain.append(route);
      const steps = document.createElement('ol');
      steps.className = 'builder-chain-steps';
      for (const step of pathQuestions(branch)) {
        const row = node('li', '');
        const label = step.type === 'reason' ? outcome.status + ' reason' : core[step.id] || step.wording;
        const edit = button(label, () => choose({ kind: 'field', section: step.sectionId, field: step.id, fromBranch: branch }));
        edit.setAttribute('aria-pressed', String(selection.field === step.id && selection.fromBranch === branch));
        if (step.type === 'meal') edit.append(node('small', current().mealOptions.length + ' meal options'));
        if (step.condition) edit.append(node('small', 'Conditional'));
        row.append(edit);
        steps.append(row);
      }
      const ending = node('li', '');
      ending.append(button(outcome.status + ' confirmation', () => choose({ kind: 'path', branch, section: 'rsvp' })));
      steps.append(ending);
      chain.append(steps);
      group.append(chain);
    }
    return group;
  }

  function renderOutline() {
    const outline = byId('builder-outline');
    const opening = button('Invitation opening', () => choose({ kind: 'intro' }));
    opening.className = 'builder-opening';
    opening.setAttribute('aria-pressed', String(selection.kind === 'intro'));
    outline.replaceChildren(opening);
    const attendanceStep = button('Attendance', () => choose(attendanceSelection));
    attendanceStep.className = 'builder-opening';
    attendanceStep.setAttribute('aria-pressed', String(selection.field === 'attendance'));
    attendanceStep.append(node('small', 'Edit answers & conditional logic'));
    outline.append(attendanceStep, branchPicker());
    const fieldOrder = document.createElement('details');
    fieldOrder.className = 'builder-field-order';
    fieldOrder.open = selection.kind === 'section' || Boolean(outline.dataset.fieldOrderOpen);
    fieldOrder.ontoggle = () => { if (fieldOrder.isConnected) outline.dataset.fieldOrderOpen = fieldOrder.open ? 'true' : ''; };
    fieldOrder.append(node('summary', 'Reorder fields and sections'));
    current().sections.forEach((section, sectionIndex, sections) => {
      const container = node('section', '');
      container.className = 'builder-section';
      const head = node('div', '');
      head.className = 'builder-row';
      const isCore = section.id === 'rsvp' || section.id === 'closing';
      const title = button(section.title || 'Untitled section', () => choose({ kind: 'section', section: section.id }));
      title.className = 'builder-select';
      title.setAttribute('aria-pressed', String(selection.kind === 'section' && selection.section === section.id));
      head.append(title);
      if (!isCore) {
        draggable(head, { kind: 'section', section: section.id });
        const moveUp = button('↑', () => moveSection(section.id, sections[sectionIndex - 1]?.id), sectionIndex === 1);
        const moveDown = button('↓', () => moveSection(section.id, sections[sectionIndex + 2]?.id), sectionIndex === sections.length - 2);
        moveUp.setAttribute('aria-label', 'Move section up');
        moveDown.setAttribute('aria-label', 'Move section down');
        head.append(moveUp, moveDown);
      }
      container.append(head);
      section.components.forEach((item, index) => {
        if (item.id === 'attendance') return;
        const row = node('div', '');
        row.className = 'builder-row builder-field';
        const chooseField = button(item.question || 'Untitled field', () => choose({ kind: 'field', section: section.id, field: item.id }));
        chooseField.className = 'builder-select';
        chooseField.setAttribute('aria-pressed', String(selection.field === item.id));
        const label = core[item.id] ?? (types[item.type] + ' · ' + branchName(item.branch));
        chooseField.append(node('small', label));
        row.append(chooseField);
        if (!locked.has(item.id)) {
          draggable(row, { kind: 'field', section: section.id, field: item.id });
          const lo = section.id === 'rsvp' ? 1 : 0;
          const hi = section.id === 'closing' ? section.components.length - 3 : section.components.length - 1;
          const up = button('↑', () => moveField(section, item.id, section, index - 1), index <= lo);
          const down = button('↓', () => moveField(section, item.id, section, index + 2), index >= hi);
          up.setAttribute('aria-label', 'Move field up');
          down.setAttribute('aria-label', 'Move field down');
          row.append(up, down);
        }
        dropTarget(row, data => acceptsField(section, data), data => dropField(section, index, data));
        container.append(row);
      });
      dropTarget(container, data => data.kind === 'section' ? section.id !== 'rsvp' : acceptsField(section, data),
        data => data.kind === 'section' ? moveSection(data.section, section.id) : dropField(section, section.components.length, data));
      fieldOrder.append(container);
    });
    outline.append(fieldOrder);
  }

  function variableMenu(input, fieldLabel, withDate) {
    const menu = document.createElement('details');
    menu.className = 'builder-variables';
    const summary = node('summary', 'Insert variable');
    summary.setAttribute('aria-label', 'Insert variable in ' + fieldLabel);
    const options = node('div', '');
    const entries = withDate ? { ...variables, date: { label: 'Date and time with “on”' } } : variables;
    for (const [key, { label }] of Object.entries(entries)) {
      options.append(button(label, () => {
        const token = '{' + key + '}';
        const { selectionStart, selectionEnd, maxLength } = input;
        if (maxLength >= 0 && input.value.length - (selectionEnd - selectionStart) + token.length > maxLength) {
          mark('Shorten the field before inserting this variable.');
          return;
        }
        input.setRangeText(token, selectionStart, selectionEnd, 'end');
        input.dispatchEvent(new Event('input'));
        menu.open = false;
        input.focus();
      }));
    }
    menu.append(summary, options);
    return menu;
  }

  function settingField(parent, label, value, update, options = {}) {
    const wrapper = node('label', label);
    const input = document.createElement(options.multiline ? 'textarea' : 'input');
    input.value = value ?? '';
    if (options.max) input.maxLength = options.max;
    if (options.multiline) input.rows = 3;
    input.oninput = () => {
      update(input.value);
      changed();
    };
    wrapper.append(input);
    if (!options.spanish) {
      parent.append(wrapper);
      return;
    }
    const [translations, key] = options.spanish;
    const pair = node('div', '');
    pair.className = 'builder-language-field';
    const toggle = document.createElement('details');
    toggle.append(node('summary', 'Spanish'));
    const spanishLabel = node('label', label + ' in Spanish');
    const spanishInput = document.createElement(options.multiline ? 'textarea' : 'input');
    spanishInput.lang = 'es';
    spanishInput.value = translations[key] ?? '';
    spanishInput.placeholder = 'Uses English when blank';
    if (options.max) spanishInput.maxLength = options.max;
    if (options.multiline) spanishInput.rows = 3;
    spanishInput.oninput = () => { translations[key] = spanishInput.value; changed(); };
    spanishLabel.append(spanishInput);
    toggle.append(spanishLabel);
    pair.append(wrapper);
    if (options.variables) {
      pair.append(variableMenu(input, label, options.withDate));
      toggle.append(variableMenu(spanishInput, label + ' in Spanish', options.withDate));
    }
    pair.append(toggle);
    parent.append(pair);
  }

  function answerRoutes(settings) {
    const routes = node('fieldset', '');
    routes.className = 'builder-setting-group builder-answer-routes';
    routes.append(node('legend', 'Answer options & conditional logic'));
    for (const [branch, outcome] of Object.entries(outcomes)) {
      const route = node('div', '');
      route.className = 'builder-answer-route';
      settingField(route, outcome.status + ' answer label', attendanceLabels()[branch],
        value => { attendanceLabels()[branch] = value; }, { max: 80, spanish: [attendance().spanish.optionLabels, branch] });
      route.append(node('small', outcome.summary),
        button('Edit ' + outcome.status.toLowerCase() + ' path',
          () => choose({ kind: 'path', branch, section: 'rsvp' })));
      routes.append(route);
    }
    settings.append(routes);
  }

  function renderSettings() {
    const settings = byId('builder-settings');
    settings.replaceChildren();
    const labels = byId('builder-inspector-tabs');
    labels.hidden = selection.kind !== 'field';
    for (const tab of labels.querySelectorAll('button')) {
      tab.setAttribute('aria-pressed', String(tab.dataset.inspector === inspector));
    }
    byId('builder-settings-title').textContent = {
      intro: 'Invitation opening', section: 'Section settings',
      field: selection.field === 'attendance' ? 'Attendance' : 'Field settings', copy: 'Form settings',
      path: selection.kind === 'path' ? outcomes[selection.branch].status + ' path' : '',
    }[selection.kind];
    if (selection.kind === 'copy') {
      const languages = node('fieldset', '');
      languages.className = 'builder-setting-group';
      languages.append(node('legend', 'Supported languages'),
        node('p', 'Enable at least one language. With both enabled, invitations open in the guest’s preferred language.'));
      const options = [['en', 'English'], ['es', 'Spanish']];
      const enabled = current().supportedLanguages;
      const controls = options.map(([language, title]) => {
        const label = node('label', title);
        label.className = 'checkbox';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = enabled.includes(language);
        label.prepend(input);
        languages.append(label);
        return input;
      });
      function requireOne() {
        const checked = controls.filter(control => control.checked);
        for (const control of controls) control.disabled = control.checked && checked.length === 1;
      }
      for (const control of controls) control.onchange = () => {
        current().supportedLanguages = options.filter((_, index) => controls[index].checked).map(([language]) => language);
        current().spanishEnabled = current().supportedLanguages.includes('es');
        requireOne();
        changed();
      };
      requireOne();
      settings.append(languages);
      const groups = {
        'Navigation buttons': ['continueButton', 'backButton', 'submitButton', 'editButton'],
        'Photo buttons': ['takePhotoButton', 'choosePhotoButton'],
        'Option labels': ['skipOption', 'noMealOption'],
        'Attending confirmation': ['confirmationTitle', 'confirmationMessage'],
        'Declined confirmation': ['declineConfirmationTitle', 'declineConfirmationMessage'],
        'Tentative confirmation': ['tentativeConfirmationTitle', 'tentativeConfirmationMessage'],
        'Validation messages': ['choiceRequired', 'textRequired', 'photoRequired'],
      };
      for (const [title, keys] of Object.entries(groups)) {
        const fields = node('fieldset', '');
        fields.className = 'builder-setting-group';
        fields.append(node('legend', title));
        for (const key of keys) {
          settingField(fields, copyLabels[key], current().copy[key], value => { current().copy[key] = value; },
            { max: key.endsWith('Message') ? 250 : 100, multiline: key.endsWith('Message'), variables: key.toLowerCase().includes('confirmation'), spanish: [current().spanish.copy, key] });
        }
        settings.append(fields);
      }
      return;
    }
    if (selection.kind === 'intro') {
      const basics = button('Edit couple names and wedding date', () => action(basics, () => openWeddingContent(true)));
      settings.append(node('p', 'The couple names and wedding date come from Wedding content → Wedding basics.'), basics);
      settingField(settings, 'Opening with couple names', current().introduction,
        value => { current().introduction = value; }, { multiline: true, max: 250, variables: true, spanish: [current().spanish, 'introduction'] });
      settingField(settings, 'Opening without couple names', current().introductionFallback,
        value => { current().introductionFallback = value; }, { multiline: true, max: 250, variables: true, spanish: [current().spanish, 'introductionFallback'] });
      return;
    }
    if (selection.kind === 'path') {
      const branch = selection.branch;
      const outcome = outcomes[branch];
      settings.append(button('Back to attendance options', () => choose(attendanceSelection, 'logic')));
      settingField(settings, 'Answer label', attendanceLabels()[branch],
        value => { attendanceLabels()[branch] = value; }, { max: 80, spanish: [attendance().spanish.optionLabels, branch] });
      const heading = node('h3', 'Questions on this path');
      const steps = document.createElement('ol');
      steps.className = 'builder-path-steps';
      for (const step of pathQuestions(branch)) {
        const followUp = node('li', '');
        followUp.append(button(step.wording || 'Untitled field', () => choose({
          kind: 'field', section: step.sectionId, field: step.id, fromBranch: branch,
        })));
        if (step.condition) followUp.append(node('small', 'Conditional question'));
        steps.append(followUp);
      }
      const addLabel = node('label', 'Add a question to this path');
      const fieldType = document.createElement('select');
      fieldType.append(new Option('Choose a field type', ''), ...Object.entries(types).map(([key, name]) => new Option(name, key)));
      addLabel.append(fieldType);
      const add = button('Add question', () => {
        if (fieldType.value) addField(fieldType.value, selectedSection(), undefined, branch);
      }, true);
      fieldType.onchange = () => { add.disabled = !fieldType.value; };
      settings.append(heading, steps, addLabel, add, node('p', 'After the last step, save as ' + outcome.status + '.'));
      settingField(settings, 'Confirmation heading', current().copy[outcome.title],
        value => { current().copy[outcome.title] = value; }, { max: 100, variables: true, spanish: [current().spanish.copy, outcome.title] });
      settingField(settings, 'Confirmation message', current().copy[outcome.message],
        value => { current().copy[outcome.message] = value; }, { max: 250, multiline: true, variables: true, spanish: [current().spanish.copy, outcome.message] });
      settings.append(button('Preview this path', () => showPreview(branch)));
      return;
    }
    const section = selectedSection();
    if (selection.kind === 'section') {
      settingField(settings, 'Section name', section.title, value => { section.title = value; }, { max: 80 });
      if (!['rsvp', 'closing'].includes(section.id)) {
        settings.append(button('Remove section', () => {
          const index = current().sections.indexOf(section);
          current().sections.splice(index, 1);
          choose({ kind: 'section', section: current().sections[Math.max(0, index - 1)].id });
          changed();
        }));
      }
      return;
    }
    const item = section.components.find(component => component.id === selection.field);
    if (selection.fromBranch) {
      settings.append(button('Back to path', () => choose({ kind: 'path', branch: selection.fromBranch, section: 'rsvp' })));
    }
    if (inspector === 'buttons') {
      settingField(settings, 'Continue button override', item.continueLabel,
        value => { item.continueLabel = value; }, { max: 50, spanish: [item.spanish, 'continueLabel'] });
      settingField(settings, 'Back button override', item.backLabel,
        value => { item.backLabel = value; }, { max: 50, spanish: [item.spanish, 'backLabel'] });
      settings.append(node('p', 'Leave blank to use the wording in Form settings.'));
      return;
    }
    if (inspector === 'logic') {
      if (core[item.id]) {
        if (item.type === 'attendance') {
          answerRoutes(settings);
        } else {
          const notes = {
            companion: 'Shown when a plus-one is attending.', meal: 'Shown to attending guests when meals are configured.',
            dietary: 'Optional for attending guests.', reason: 'Required for tentative guests and named guests who decline.',
            wish: 'Required for guests who say Yes and includes the public-display acknowledgement.', selfie: 'Required for guests who say Yes.',
          };
          settings.append(node('p', notes[item.type]));
        }
        return;
      }
      const branchLabel = node('label', 'Show this field for');
      const branch = document.createElement('select');
      branch.setAttribute('aria-label', 'Show this field for');
      for (const value of Object.keys(branches)) branch.append(new Option(branchName(value), value));
      branch.value = item.branch;
      branch.onchange = () => { item.branch = branch.value; changed(); };
      branchLabel.append(branch);
      const requiredLabel = node('label', '');
      requiredLabel.className = 'checkbox';
      const required = document.createElement('input');
      required.type = 'checkbox';
      required.checked = item.required;
      required.onchange = () => { item.required = required.checked; changed(); };
      requiredLabel.append(required, document.createTextNode('Required'));
      settings.append(branchLabel, requiredLabel);

      const eligible = section.components.slice(0, section.components.indexOf(item))
        .filter(field => ['choice', 'checkbox'].includes(field.type));
      const conditionLabel = node('label', 'Show only when');
      const conditionField = document.createElement('select');
      conditionField.setAttribute('aria-label', 'Show only when');
      conditionField.append(new Option('No additional condition', ''));
      for (const candidate of eligible) conditionField.append(new Option(candidate.question, candidate.id));
      if (item.condition && !eligible.some(field => field.id === item.condition.field)) {
        conditionField.append(new Option('Earlier field missing', item.condition.field));
      }
      conditionField.value = item.condition?.field ?? '';
      conditionField.onchange = () => {
        const source = eligible.find(field => field.id === conditionField.value);
        if (!source) delete item.condition;
        else item.condition = { field: source.id, value: source.type === 'checkbox' ? 'checked' : (source.options[0] || '') };
        changed(true);
      };
      conditionLabel.append(conditionField);
      settings.append(conditionLabel);
      const source = eligible.find(field => field.id === item.condition?.field);
      if (source) {
        const valueLabel = node('label', 'Answer is');
        const value = document.createElement('select');
        value.setAttribute('aria-label', 'Answer is');
        if (source.type === 'checkbox') value.append(new Option(source.checkboxLabel, 'checked'));
        else for (const option of source.options) value.append(new Option(option, option));
        if (!Array.from(value.options).some(choice => choice.value === item.condition.value)) {
          value.append(new Option('Pick a current choice', item.condition.value));
        }
        value.value = item.condition.value;
        value.onchange = () => { item.condition.value = value.value; changed(); };
        valueLabel.append(value);
        settings.append(valueLabel);
      }
      settings.append(node('p', 'Radio and checkbox answers earlier in this section can show or hide this field.'));
      return;
    }
    if (item.type === 'reason' && selection.fromBranch === 'tentative') {
      settingField(settings, 'Tentative question', item.tentativeQuestion,
        value => { item.tentativeQuestion = value; }, { max: 180, variables: true, spanish: [item.spanish, 'tentativeQuestion'] });
    } else {
      settingField(settings, item.type === 'reason' && selection.fromBranch ? 'Decline question' : 'Question',
        item.question, value => { item.question = value; }, { max: 180, variables: true, withDate: item.type === 'attendance', spanish: [item.spanish, 'question'] });
    }
    settingField(settings, 'Helper text', item.hint, value => { item.hint = value; }, { max: 250, multiline: true, variables: true, spanish: [item.spanish, 'hint'] });
    if (item.type === 'attendance') {
      settings.append(node('p', 'Use {date} to insert the date and time, including “on”.'));
      answerRoutes(settings);
    }
    if (item.type === 'meal') {
      const menu = node('fieldset', '');
      menu.className = 'builder-setting-group';
      menu.append(node('legend', 'Meal options'));
      menu.append(node('p', 'Guests and attending plus-ones see these choices in this order. Leave the list empty to skip the meal question.'));
      const options = current().mealOptions;
      const translated = current().spanish.mealOptions;
      options.forEach((option, index) => {
        const row = node('div', '');
        row.className = 'builder-choice-row';
        settingField(row, 'Meal option ' + (index + 1), option, value => { options[index] = value; }, { max: 100, spanish: [translated, index] });
        const remove = button('Remove', () => { options.splice(index, 1); translated.splice(index, 1); changed(true); });
        remove.setAttribute('aria-label', 'Remove meal option ' + (index + 1));
        row.append(remove);
        menu.append(row);
      });
      menu.append(button('Add meal option', () => {
        options.push('');
        translated.push('');
        changed(true);
        byId('builder-settings').querySelector('.builder-setting-group .builder-choice-row:last-of-type input')?.focus();
      }, options.length >= 12));
      settingField(menu, 'No preference label', current().copy.noMealOption,
        value => { current().copy.noMealOption = value; }, { max: 100, spanish: [current().spanish.copy, 'noMealOption'] });
      settings.append(menu);
    }
    if (item.companionQuestion !== undefined) {
      settingField(settings, 'Plus-one wording', item.companionQuestion, value => { item.companionQuestion = value; }, { max: 180, variables: true, spanish: [item.spanish, 'companionQuestion'] });
    }
    if (item.tentativeQuestion !== undefined && !selection.fromBranch) {
      settingField(settings, 'Tentative wording', item.tentativeQuestion, value => { item.tentativeQuestion = value; }, { max: 180, variables: true, spanish: [item.spanish, 'tentativeQuestion'] });
    }
    if (core[item.id]) return;
    if (item.type === 'choice') {
      const translated = item.spanish.options;
      item.options.forEach((option, index) => {
        const row = node('div', '');
        row.className = 'builder-choice-row';
        settingField(row, 'Choice ' + (index + 1), option, value => {
          const old = item.options[index];
          item.options[index] = value;
          for (const field of section.components) {
            if (field.condition?.field === item.id && field.condition.value === old && value.trim()) {
              field.condition.value = value.trim();
            }
          }
        }, { max: 80, spanish: [translated, index] });
        const remove = button('Remove', () => { item.options.splice(index, 1); translated.splice(index, 1); changed(true); }, item.options.length < 3);
        remove.setAttribute('aria-label', 'Remove choice ' + (index + 1));
        row.append(remove);
        settings.append(row);
      });
      settings.append(button('Add choice', () => { item.options.push(''); translated.push(''); changed(true); }, item.options.length >= 8));
    }
    if (item.type === 'checkbox') {
      settingField(settings, 'Checkbox label', item.checkboxLabel, value => { item.checkboxLabel = value; }, { max: 100, spanish: [item.spanish, 'checkboxLabel'] });
    }
    settings.append(button('Remove field', () => {
      section.components.splice(section.components.indexOf(item), 1);
      choose({ kind: 'section', section: section.id });
      changed();
    }));
  }

  function previewSteps(
    branch = byId('builder-preview-choices').querySelector(':checked').value,
    withCompanion = byId('builder-preview-companion').checked,
    showConditional = false,
  ) {
    const steps = [];
    for (const section of current().sections) {
      if (branch !== 'attending' && section.id === 'closing') continue;
      const subjects = section.id === 'rsvp' && branch === 'attending' && withCompanion ? [false, true] : [false];
      for (const companion of subjects) {
        const active = new Map();
        for (const item of section.components) {
          if (item.type === 'companion' && (!companion || branch !== 'attending')) continue;
          if (['meal', 'dietary'].includes(item.type) && branch !== 'attending') continue;
          if (item.type === 'meal' && !showConditional && !current().mealOptions.length) continue;
          if (item.type === 'reason' && (branch === 'attending' || (branch === 'declined' && companion))) continue;
          if (item.branch && !['all', branch].includes(item.branch)) continue;
          if (!showConditional && item.condition && active.get(item.condition.field) !== item.condition.value) continue;
          const key = item.id + ':' + companion;
          const chosen = previewValues.get(key);
          if (chosen !== undefined) active.set(item.id, chosen);
          const wording = item.type === 'reason' && branch === 'tentative' ? item.tentativeQuestion :
            companion && item.companionQuestion ? item.companionQuestion : item.question;
          steps.push({ ...item, key, sectionId: section.id, wording, opening: item.type === 'attendance' && !companion });
        }
      }
    }
    const outcome = outcomes[branch];
    steps.push({ type: 'confirmation', wording: current().copy[outcome.title], hint: current().copy[outcome.message] });
    return steps;
  }

  function pathQuestions(branch) {
    return previewSteps(branch, false, true).filter(item => !item.opening && item.type !== 'confirmation');
  }

  function sampleText(text) {
    return text.replace(/\{(displayName|guestName|coupleNames|venueName|weddingDate|date)\}/g,
      (_, key) => key === 'date' ? ' on ' + variables.weddingDate.sample : variables[key].sample);
  }

  function renderPreview() {
    const steps = previewSteps();
    previewIndex = Math.max(0, Math.min(previewIndex, steps.length - 1));
    const step = steps[previewIndex];
    const preview = byId('builder-preview');
    preview.replaceChildren();
    if (step.opening) preview.append(node('p', sampleText(current().introduction)));
    preview.append(node('h3', sampleText(step.wording || 'Untitled field')));
    if (step.hint) preview.append(node('p', sampleText(step.hint)));
    const copy = current().copy;
    for (const label of byId('builder-preview-choices').querySelectorAll('[data-preview-branch]')) {
      label.textContent = branchName(label.dataset.previewBranch);
    }
    const options = step.type === 'attendance' ? ['attending', 'declined', 'tentative'].map(key => [key, branchName(key)]) :
      step.type === 'choice' ? step.options.map(value => [value, value]) :
      step.type === 'meal' ? [...current().mealOptions.map(value => [value, value]), ['', copy.noMealOption]] :
      step.type === 'checkbox' ? [['checked', step.checkboxLabel]] : [];
    if (options.length) {
      const list = node('div', '');
      list.className = 'builder-preview-options';
      for (const [value, text] of options) {
        const label = node('label', text);
        const input = document.createElement('input');
        input.type = step.type === 'checkbox' ? 'checkbox' : 'radio';
        input.name = 'builder-sample-option';
        const selected = step.type === 'attendance'
          ? byId('builder-preview-choices').querySelector(':checked').value : previewValues.get(step.key);
        input.checked = selected === value;
        input.onchange = () => {
          if (step.type === 'attendance') {
            byId('builder-preview-choices').querySelector(`input[value="${value}"]`).checked = true;
          } else {
            previewValues.set(step.key, input.checked ? value : '');
          }
        };
        label.prepend(input);
        list.append(label);
      }
      preview.append(list);
    } else if (step.type === 'selfie') {
      preview.append(button(copy.takePhotoButton, () => {}, true), button(copy.choosePhotoButton, () => {}, true));
    } else if (step.type === 'confirmation') {
      preview.append(button(copy.editButton, () => {}, true));
    } else {
      const input = document.createElement(['reason', 'dietary', 'wish', 'longText'].includes(step.type) ? 'textarea' : 'input');
      input.setAttribute('aria-label', 'Sample answer');
      input.value = previewValues.get(step.key) || '';
      input.oninput = () => previewValues.set(step.key, input.value);
      preview.append(input);
      if (step.type === 'wish') preview.append(node('p', 'The guest acknowledges public display before continuing.'));
    }
    const last = previewIndex === steps.length - 1;
    byId('builder-preview-back').textContent = step.backLabel || copy.backButton;
    byId('builder-preview-next').textContent = step.continueLabel || (steps[previewIndex + 1]?.type === 'confirmation' ? copy.submitButton : copy.continueButton);
    byId('builder-preview-next').hidden = last;
    byId('builder-preview-back').disabled = previewIndex === 0;
    byId('builder-preview-next').disabled = last;
  }

  async function load() {
    const result = await api('rsvp-form');
    state = { ...result, working: clone(result.draft) };
    selection = { kind: 'intro' };
    previewIndex = 0;
    byId('builder-reload').hidden = true;
    showBuilderPane('canvas');
    changed(true);
  }

  async function save(publish) {
    if (!state || saving) return;
    const draftSent = clone(current());
    saving = true;
    refreshButtons();
    mark(publish ? 'Publishing…' : 'Saving draft…');
    try {
      const result = await api('rsvp-form', 'PUT', { form: draftSent, revision: state.revision, publish });
      if (!state) return;
      const working = same(draftSent, current()) ? clone(result.draft) : current();
      state = { ...result, working };
      saving = false;
      changed(true);
      if (same(working, result.draft)) mark(publish ? 'Published to guest links.' : 'Draft saved. Guest links still use the published form.');
    } catch (error) {
      saving = false;
      if (!state) return;
      refreshButtons();
      mark(error.message);
      byId('builder-reload').hidden = error.status !== 409;
    }
  }

  byId('show-builder').onclick = event => action(event.currentTarget, async () => {
    if (!state) await load();
    showPanel('builder');
  });
  byId('builder-add-section').onclick = addSection;
  byId('builder-form-settings').onclick = () => choose({ kind: 'copy' });
  for (const tab of byId('builder-inspector-tabs').querySelectorAll('button')) {
    tab.onclick = () => { inspector = tab.dataset.inspector; renderSettings(); };
  }
  function showPreview(branch) {
    if (branch) byId('builder-preview-choices').querySelector(`input[value="${branch}"]`).checked = true;
    previewIndex = 0;
    previewValues.clear();
    renderPreview();
    byId('builder-preview-dialog').showModal();
  }
  byId('builder-show-preview').onclick = () => showPreview(selection.branch);
  byId('builder-mobile-canvas').onclick = () => showBuilderPane('canvas');
  byId('builder-mobile-settings').onclick = () => showBuilderPane('settings', true);
  byId('builder-close-preview').onclick = () => byId('builder-preview-dialog').close();
  byId('builder-close-history').onclick = () => byId('builder-history-dialog').close();
  byId('builder-show-history').onclick = event => action(event.currentTarget, async () => {
    const { versions } = await api('rsvp-form/history');
    const history = byId('builder-history');
    history.replaceChildren();
    for (const version of versions) {
      const row = node('div', '');
      row.className = 'builder-version';
      const date = new Date(version.published_at).toLocaleString();
      const label = 'Version ' + version.version + (version.version === state.publishedRevision ? ' · Live' : '') + ' · ' + date;
      const restore = button('Use as draft', () => action(restore, async () => {
        const { form } = await api('rsvp-form/history/' + version.version);
        state.working = clone(form);
        previewIndex = 0;
        choose({ kind: 'intro' });
        changed(true);
        byId('builder-history-dialog').close();
        mark('Version ' + version.version + ' loaded. Save the draft or publish when ready.');
      }));
      row.append(node('span', label), restore);
      history.append(row);
    }
    byId('builder-history-dialog').showModal();
  });
  byId('builder-save').onclick = () => save(false);
  byId('builder-publish').onclick = () => save(true);
  byId('builder-reload').onclick = event => action(event.currentTarget, load);
  byId('builder-preview-back').onclick = () => { previewIndex--; renderPreview(); };
  byId('builder-preview-next').onclick = () => { previewIndex++; renderPreview(); };
  const resetPreview = () => { previewIndex = 0; previewValues.clear(); renderPreview(); };
  byId('builder-preview-choices').onchange = resetPreview;
  byId('builder-preview-companion').onchange = resetPreview;
  for (const [type, label] of Object.entries(types)) {
    const item = button(label, () => addField(type, selectedSection()));
    draggable(item, { kind: 'palette', type });
    byId('builder-palette').append(item);
  }
  window.resetRsvpBuilder = () => {
    state = undefined;
    saving = false;
    byId('builder-outline').replaceChildren();
    byId('builder-settings').replaceChildren();
    byId('builder-preview').replaceChildren();
    mark('');
  };
})();
