'use strict';

(() => {
  const types = { shortText: 'Short text', longText: 'Long text', choice: 'Radio choices' };
  const core = {
    attendance: 'Attendance', companion: 'Plus-one name', meal: 'Meal choice',
    dietary: 'Dietary notes', reason: 'Reason', wish: 'Wishes', selfie: 'Selfie',
  };
  const locked = new Set(['attendance', 'wish', 'selfie']);
  const branches = { all: 'All paths', attending: 'Yes', declined: 'No', tentative: 'Tentative' };
  let state;
  let selection = { kind: 'intro' };
  let previewIndex = 0;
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

  function choose(next) {
    selection = next;
    renderOutline();
    renderSettings();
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
    byId('builder-settings').querySelector('input')?.focus();
  }

  function targetIndex(section, index) {
    const first = section.id === 'rsvp' ? 1 : 0;
    const last = section.id === 'closing' ? section.components.length - 2 : section.components.length;
    return Math.min(Math.max(index, first), last);
  }

  function addField(type, section, index = section.components.length) {
    if (section.components.length >= 18 || current().sections.flatMap(item => item.components).length >= 30) {
      mark('The form has reached its field limit.');
      return;
    }
    const item = {
      id: crypto.randomUUID(), type, question: type === 'choice' ? 'Choose an option' : 'New question',
      hint: '', branch: 'all', required: false,
      ...(type === 'choice' ? { options: ['Option 1', 'Option 2'] } : {}),
    };
    section.components.splice(targetIndex(section, index), 0, item);
    selection = { kind: 'field', section: section.id, field: item.id };
    changed(true);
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

  function renderOutline() {
    const outline = byId('builder-outline');
    const opening = button('Invitation opening', () => choose({ kind: 'intro' }));
    opening.className = 'builder-opening';
    opening.setAttribute('aria-pressed', String(selection.kind === 'intro'));
    outline.replaceChildren(opening);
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
        const row = node('div', '');
        row.className = 'builder-row builder-field';
        const chooseField = button(item.question || 'Untitled field', () => choose({ kind: 'field', section: section.id, field: item.id }));
        chooseField.className = 'builder-select';
        chooseField.setAttribute('aria-pressed', String(selection.field === item.id));
        const label = core[item.id] ?? (types[item.type] + ' · ' + branches[item.branch]);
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
      outline.append(container);
    });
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
    parent.append(wrapper);
  }

  function renderSettings() {
    const settings = byId('builder-settings');
    settings.replaceChildren();
    if (selection.kind === 'intro') {
      settingField(settings, 'Opening with couple names', current().introduction,
        value => { current().introduction = value; }, { multiline: true, max: 250 });
      settingField(settings, 'Opening without couple names', current().introductionFallback,
        value => { current().introductionFallback = value; }, { multiline: true, max: 250 });
      settings.append(node('p', 'Use {coupleNames} to insert the names from Wedding content.'));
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
    settingField(settings, 'Question', item.question, value => { item.question = value; }, { max: 180 });
    settingField(settings, 'Helper text', item.hint, value => { item.hint = value; }, { max: 250, multiline: true });
    if (item.type === 'attendance') settings.append(node('p', 'Use {date} to insert the date and time, including “on”.'));
    if (item.companionQuestion !== undefined) {
      settingField(settings, 'Plus-one wording', item.companionQuestion, value => { item.companionQuestion = value; }, { max: 180 });
    }
    if (item.tentativeQuestion !== undefined) {
      settingField(settings, 'Tentative wording', item.tentativeQuestion, value => { item.tentativeQuestion = value; }, { max: 180 });
    }
    if (core[item.id]) return;

    const branchLabel = node('label', 'Show this field for');
    const branch = document.createElement('select');
    for (const [value, text] of Object.entries(branches)) branch.append(new Option(text, value));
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
    if (item.type === 'choice') {
      settingField(settings, 'Choices, one per line', item.options.join('\n'),
        value => { item.options = value.split('\n').map(option => option.trim()).filter(Boolean); }, { multiline: true, max: 660 });
    }
    settings.append(button('Remove field', () => {
      section.components.splice(section.components.indexOf(item), 1);
      choose({ kind: 'section', section: section.id });
      changed();
    }));
  }

  function previewSteps() {
    const branch = byId('builder-preview-choices').querySelector(':checked').value;
    const withCompanion = byId('builder-preview-companion').checked;
    const steps = [];
    for (const section of current().sections) {
      const subjects = section.id === 'rsvp' && withCompanion ? [false, true] : [false];
      for (const companion of subjects) {
        for (const item of section.components) {
          if (item.type === 'companion' && (!companion || branch !== 'attending')) continue;
          if (['meal', 'dietary'].includes(item.type) && branch !== 'attending') continue;
          if (item.type === 'reason' && (branch === 'attending' || (branch === 'declined' && companion))) continue;
          if (item.branch && !['all', branch].includes(item.branch)) continue;
          const wording = item.type === 'reason' && branch === 'tentative' ? item.tentativeQuestion :
            companion && item.companionQuestion ? item.companionQuestion : item.question;
          steps.push({ ...item, wording: wording?.replaceAll('{date}', ' on the wedding date'), opening: item.type === 'attendance' && !companion });
        }
      }
    }
    return steps;
  }

  function renderPreview() {
    const steps = previewSteps();
    previewIndex = Math.max(0, Math.min(previewIndex, steps.length - 1));
    const step = steps[previewIndex];
    const preview = byId('builder-preview');
    preview.replaceChildren();
    if (step.opening) preview.append(node('p', current().introduction.replaceAll('{coupleNames}', 'the couple')));
    preview.append(node('h3', step.wording || 'Untitled field'));
    if (step.hint) preview.append(node('p', step.hint));
    const options = step.type === 'attendance' ? ['Yes', 'No', 'Tentative'] :
      step.type === 'choice' ? step.options : step.type === 'meal' ? ['Sample meal', 'No preference'] : [];
    if (options.length) {
      const list = node('div', '');
      list.className = 'builder-preview-options';
      for (const option of options) {
        const label = node('label', option);
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'builder-sample-option';
        label.prepend(radio);
        list.append(label);
      }
      preview.append(list);
    } else if (step.type === 'selfie') {
      preview.append(button('Take a selfie', () => {}, true), button('Choose a photo', () => {}, true));
    } else {
      const input = document.createElement(['reason', 'dietary', 'wish', 'longText'].includes(step.type) ? 'textarea' : 'input');
      input.setAttribute('aria-label', 'Sample answer');
      preview.append(input);
      if (step.type === 'wish') preview.append(node('p', 'The guest acknowledges public display before continuing.'));
    }
    byId('builder-preview-back').disabled = previewIndex === 0;
    byId('builder-preview-next').disabled = previewIndex === steps.length - 1;
  }

  async function load() {
    const result = await api('rsvp-form');
    state = { ...result, working: clone(result.draft) };
    selection = { kind: 'intro' };
    previewIndex = 0;
    byId('builder-reload').hidden = true;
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
  byId('builder-save').onclick = () => save(false);
  byId('builder-publish').onclick = () => save(true);
  byId('builder-reload').onclick = event => action(event.currentTarget, load);
  byId('builder-preview-back').onclick = () => { previewIndex--; renderPreview(); };
  byId('builder-preview-next').onclick = () => { previewIndex++; renderPreview(); };
  const resetPreview = () => { previewIndex = 0; renderPreview(); };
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
