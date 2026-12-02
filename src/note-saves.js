import { openDB } from 'idb';

function recoveredTitle(title) {
  const suffix = ' (recovered)';
  return (title.trim() || 'Untitled note').slice(0, 120 - suffix.length) + suffix;
}

export function noteDatabase() {
  let connection;
  function open() {
    connection ??= openDB('texpad-notes', 1, {
      upgrade(db) { db.createObjectStore('notes', { keyPath: 'id' }); },
    }).catch((error) => {
      connection = null;
      throw error;
    });
    return connection;
  }

  return {
    async load() { return (await open()).getAll('notes'); },
    async write(snapshot, expectedRevision) {
      const tx = (await open()).transaction('notes', 'readwrite');
      const stored = await tx.store.get(snapshot.id);
      const currentRevision = stored ? stored.revision ?? 0 : null;
      const recovered = currentRevision !== expectedRevision;
      const record = recovered
        ? { ...snapshot, id: crypto.randomUUID(), title: recoveredTitle(snapshot.title), revision: 1 }
        : { ...snapshot, revision: (expectedRevision ?? 0) + 1 };
      await Promise.all([recovered ? tx.store.add(record) : tx.store.put(record), tx.done]);
      return { record, recovered, original: stored };
    },
    async remove(id, expectedRevision) {
      const tx = (await open()).transaction('notes', 'readwrite');
      const stored = await tx.store.get(id);
      if (stored && (stored.revision ?? 0) !== expectedRevision) {
        await tx.done;
        return stored;
      }
      await Promise.all([tx.store.delete(id), tx.done]);
      return null;
    },
  };
}

export function createNoteSaves(database, { onStatus, onRecovered }, delay = 500) {
  const entries = new WeakMap();

  function track(note, isNew = false) {
    entries.set(note, {
      revision: isNew ? null : note.revision ?? 0,
      generation: 0, committed: 0, timer: null, writing: null, deleting: false,
      status: 'saved',
    });
  }

  function setStatus(note, value) {
    const entry = entries.get(note);
    if (entry.status !== value) {
      entry.status = value;
      onStatus(note);
    }
  }

  async function writeChanges(note, entry) {
    while (!entry.deleting && entry.committed < entry.generation) {
      const generation = entry.generation;
      const oldId = note.id;
      const result = await database.write({ ...note }, entry.revision);
      entry.revision = result.record.revision;
      note.revision = entry.revision;
      entry.committed = generation;
      if (result.recovered) {
        note.id = result.record.id;
        note.title = generation === entry.generation ? result.record.title : recoveredTitle(note.title);
        if (result.original) track(result.original);
        onRecovered(oldId, note, result.original);
      }
    }
    if (entry.committed === entry.generation) setStatus(note, 'saved');
  }

  function flush(note, retry = false) {
    if (!note) return;
    const entry = entries.get(note);
    clearTimeout(entry.timer);
    if (entry.writing) return entry.writing;
    if (entry.deleting || entry.committed === entry.generation || (entry.status === 'failed' && !retry)) return;
    setStatus(note, 'saving');
    entry.writing = writeChanges(note, entry).catch(() => setStatus(note, 'failed')).finally(() => {
      entry.writing = null;
    });
    return entry.writing;
  }

  function edited(note) {
    const entry = entries.get(note);
    entry.generation++;
    setStatus(note, 'saving');
    clearTimeout(entry.timer);
    if (!entry.writing && !entry.deleting) entry.timer = setTimeout(() => flush(note), delay);
  }

  async function remove(note) {
    const entry = entries.get(note);
    const id = note.id;
    if (entry.deleting) return { kind: 'pending' };
    entry.deleting = true;
    let deleted = false;
    clearTimeout(entry.timer);
    try {
      await entry.writing;
      if (note.id !== id) return { kind: 'recovered' };
      const original = entry.revision === null ? null : await database.remove(id, entry.revision);
      if (!original) {
        deleted = true;
        return { kind: 'deleted' };
      }
      if (entry.committed < entry.generation) {
        // Preserve the local source using the same conflict check as a normal save.
        entry.deleting = false;
        await flush(note, true);
        return { kind: note.id === id ? 'failed' : 'recovered' };
      }
      Object.assign(note, original);
      entry.revision = original.revision ?? 0;
      return { kind: 'changed' };
    } catch {
      return { kind: 'failed' };
    } finally {
      entry.deleting = deleted;
      if (!deleted && entry.status === 'saving' && entry.committed < entry.generation) flush(note);
    }
  }

  return { track, edited, flush, remove, status: (note) => entries.get(note).status };
}
