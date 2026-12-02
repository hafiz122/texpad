import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoteSaves } from '../../src/note-saves.js';

const observers = { onStatus() {}, onRecovered() {} };
const note = (id) => ({ id, title: id, body: 'original' });

test('coalesces pending edits and uses the acknowledged revision for the next write', async () => {
  const first = Promise.withResolvers();
  const writes = [];
  const saves = createNoteSaves({
    async write(record, revision) {
      writes.push([record.body, revision]);
      if (writes.length === 1) await first.promise;
      return { record: { ...record, revision: revision + 1 } };
    },
  }, observers);
  const a = note('A');
  saves.track(a);
  await saves.flush(a);
  assert.deepEqual(writes, []);
  a.body = 'first';
  saves.edited(a);
  const pending = saves.flush(a);
  for (const body of ['second', 'third']) {
    a.body = body;
    saves.edited(a);
  }
  first.resolve();
  await pending;
  assert.deepEqual(writes, [['first', 0], ['third', 1]]);
  assert.equal(saves.status(a), 'saved');
  await saves.flush(a);
  assert.equal(writes.length, 2);
});

test('a failed draft stays failed after saving another draft and retries its latest source', async () => {
  const writes = [];
  const first = Promise.withResolvers();
  const saves = createNoteSaves({
    async write(record, revision) {
      writes.push([record.body, revision]);
      if (writes.length === 1) await first.promise;
      return { record: { ...record, revision: (revision ?? 0) + 1 } };
    },
  }, observers);
  const a = note('A');
  const b = note('B');
  saves.track(a, true);
  saves.track(b);
  saves.edited(a);
  const pending = saves.flush(a);
  a.body = 'latest A';
  saves.edited(a);
  saves.edited(b);
  await saves.flush(b);
  first.reject(Error('Storage full'));
  await pending;
  assert.equal(saves.status(a), 'failed');
  assert.equal(saves.status(b), 'saved');
  await saves.flush(a);
  assert.equal(writes.length, 2);
  await saves.flush(a, true);
  assert.deepEqual(writes.at(-1), ['latest A', null]);
  assert.equal(saves.status(a), 'saved');
});

test('edits arriving during conflict recovery are saved on the same recovered copy', async () => {
  const first = Promise.withResolvers();
  const writes = [];
  const original = { ...note('A'), revision: 2 };
  let recovery;
  const saves = createNoteSaves({
    async write(snapshot, revision) {
      writes.push([snapshot.id, snapshot.body, revision]);
      if (writes.length === 1) {
        await first.promise;
        return { recovered: true, original, record: { ...snapshot, id: 'copy', title: 'A (recovered)', revision: 1 } };
      }
      return { record: { ...snapshot, revision: revision + 1 } };
    },
  }, { ...observers, onRecovered(oldId, copy, other) { recovery = [oldId, copy.id, other]; } });
  const a = { ...note('A'), revision: 1 };
  saves.track(a);
  saves.edited(a);
  const pending = saves.flush(a);
  a.body = 'typing during recovery';
  a.title = 'latest title';
  saves.edited(a);
  first.resolve();
  await pending;
  assert.deepEqual(writes, [['A', 'original', 1], ['copy', 'typing during recovery', 1]]);
  assert.deepEqual(recovery, ['A', 'copy', original]);
  assert.equal(a.title, 'latest title (recovered)');
  assert.equal(saves.status(original), 'saved');
});

test('delete cancels queued edits and waits for an in-flight write', async () => {
  const first = Promise.withResolvers();
  const calls = [];
  const saves = createNoteSaves({
    async write(snapshot, revision) {
      calls.push(['write', revision]);
      await first.promise;
      return { record: { ...snapshot, revision: 1 } };
    },
    async remove(id, revision) { calls.push(['delete', revision]); return null; },
  }, observers);
  const a = note('A');
  saves.track(a);
  saves.edited(a);
  saves.flush(a);
  a.body = 'more edits';
  saves.edited(a);
  const deleting = saves.remove(a);
  first.resolve();
  assert.equal((await deleting).kind, 'deleted');
  await saves.flush(a);
  assert.deepEqual(calls, [['write', 0], ['delete', 1]]);
});

test('a never-saved draft can be discarded with browser storage unavailable', async () => {
  const saves = createNoteSaves({ async write() { throw Error('Storage unavailable'); } }, observers);
  const a = note('A');
  saves.track(a, true);
  saves.edited(a);
  await saves.flush(a);
  assert.equal(saves.status(a), 'failed');
  assert.deepEqual(await saves.remove(a), { kind: 'deleted' });
});
