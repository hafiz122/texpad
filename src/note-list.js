export function compareNotes(a, b) {
  return b.updatedAt - a.updatedAt || a.title.localeCompare(b.title);
}

function makeEntry(ordinal, id) {
  const row = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.noteId = id;
  const title = document.createElement('strong');
  const date = document.createElement('small');
  button.append(title, date);
  row.append(button);
  const option = document.createElement('option');
  option.value = id;
  return { ordinal, row, button, title, date, option };
}

function placeBefore(parent, node, next) {
  if (node.parentNode !== parent || node.nextElementSibling !== next) {
    parent.insertBefore(node, next);
  }
}

export function createNoteList(list, picker, search, titleOf) {
  const entries = new Map();
  let ordered = [];
  let term = '';
  const empty = document.createElement('li');
  empty.className = 'notes-list-empty';

  function matches(note) {
    return !term || note.title.toLowerCase().includes(term) || note.body.toLowerCase().includes(term);
  }

  function updateLabels(entry, note) {
    const name = titleOf(note);
    if (entry.title.textContent !== name) {
      entry.title.textContent = name;
      entry.option.textContent = name;
    }
    const date = new Date(note.updatedAt).toLocaleDateString();
    if (entry.date.textContent !== date) entry.date.textContent = date;
  }

  function updateEmpty() {
    if (list.querySelector('button')) {
      empty.remove();
    } else {
      empty.textContent = entries.size ? 'No matching notes.' : 'No notes yet.';
      if (!empty.parentNode) list.append(empty);
    }
  }

  function refresh(notes, activeId) {
    for (const [id, entry] of entries) {
      if (notes.has(id)) continue;
      entry.row.remove();
      entry.option.remove();
      entries.delete(id);
    }
    let ordinal = 0;
    for (const id of notes.keys()) {
      if (!entries.has(id)) entries.set(id, makeEntry(ordinal, id));
      entries.get(id).ordinal = ordinal++;
    }

    term = search.value.trim().toLowerCase();
    ordered = [...notes.values()].sort(compareNotes);
    let nextRow = null;
    let nextOption = null;
    for (let i = ordered.length - 1; i >= 0; i--) {
      const note = ordered[i];
      const entry = entries.get(note.id);
      updateLabels(entry, note);
      if (note.id === activeId) entry.button.setAttribute('aria-current', 'true');
      else entry.button.removeAttribute('aria-current');
      placeBefore(picker, entry.option, nextOption);
      nextOption = entry.option;
      if (matches(note)) {
        placeBefore(list, entry.row, nextRow);
        nextRow = entry.row;
      } else {
        entry.row.remove();
      }
    }
    picker.value = activeId || '';
    picker.disabled = !notes.size;
    updateEmpty();
  }

  function compare(a, b) {
    return compareNotes(a, b) || entries.get(a.id).ordinal - entries.get(b.id).ordinal;
  }

  function update(note) {
    const entry = entries.get(note.id);
    updateLabels(entry, note);
    let index = ordered.indexOf(note);
    const moved = (index > 0 && compare(ordered[index - 1], note) > 0)
      || (index + 1 < ordered.length && compare(note, ordered[index + 1]) > 0);
    if (moved) {
      ordered.splice(index, 1);
      index = ordered.findIndex((other) => compare(note, other) < 0);
      if (index === -1) index = ordered.length;
      ordered.splice(index, 0, note);
      const next = ordered[index + 1];
      placeBefore(picker, entry.option, next ? entries.get(next.id).option : null);
      picker.value = note.id;
    }

    const visible = matches(note);
    if (visible === (entry.row.parentNode === list) && !moved) return;
    if (visible) {
      let nextRow = null;
      for (let i = index + 1; i < ordered.length; i++) {
        const row = entries.get(ordered[i].id).row;
        if (row.parentNode === list) { nextRow = row; break; }
      }
      placeBefore(list, entry.row, nextRow);
    } else {
      entry.row.remove();
    }
    updateEmpty();
  }

  return { refresh, update };
}
