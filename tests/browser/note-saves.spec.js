import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

const draft = (id) => ({ id, title: id, body: 'initial ' + id, createdAt: 1, updatedAt: 1 });

async function records(page, seed) {
  return page.evaluate((seed) => new Promise((resolve, reject) => {
    const request = indexedDB.open('texpad-notes', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('notes', { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('notes', seed ? 'readwrite' : 'readonly');
      const store = tx.objectStore('notes');
      for (const note of seed || []) store.put(note);
      const all = store.getAll();
      tx.oncomplete = () => { db.close(); resolve(all.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), seed);
}

async function openDrafts(page, seed) {
  await page.goto('./');
  await records(page, seed);
  await page.goto('./#notes');
  await expect(page.locator('#notes-body')).toHaveValue('initial A');
}

async function openOtherTab(context) {
  const page = await context.newPage();
  await page.goto('./#notes');
  await expect(page.locator('#notes-body')).toHaveValue('initial A');
  return page;
}

async function editAndSave(page, text, message = 'Saved') {
  await page.locator('#notes-body').fill(text);
  await expect(page.locator('#notes-save-state')).toHaveText(message);
}

test('clean tabs leave a legacy Markdown draft intact; concurrent edits get a recovered copy', async ({ page, context }) => {
  await openDrafts(page, [draft('A')]);
  await expect(page.locator('#notes-download')).toHaveText('Download .md');
  const stale = await openOtherTab(context);
  await editAndSave(page, 'first writer');
  await stale.bringToFront();
  await page.bringToFront();
  expect((await records(page))[0]).toMatchObject({ body: 'first writer', revision: 1 });
  await stale.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const [original] = await records(page);
  expect(original).toMatchObject({ id: 'A', title: 'A', body: 'first writer', revision: 1 });
  await editAndSave(stale, 'second writer', 'Saved as a recovered copy.');
  await expect(stale.locator('#notes-name')).toHaveValue('A (recovered)');
  await editAndSave(stale, 'later edit to the copy', 'Saved as a recovered copy.');
  await expect.poll(async () => (await records(page)).map((note) => note.body).sort())
    .toEqual(['first writer', 'later edit to the copy']);
  await stale.reload();
  await expect(stale.locator('#notes-body')).toHaveValue('later edit to the copy');
});

test('a stale delete needs fresh confirmation and an edit after deletion never recreates the deleted ID', async ({ page, context }) => {
  await openDrafts(page, [draft('A')]);
  const stale = await openOtherTab(context);
  const writer = await openOtherTab(context);
  await editAndSave(page, 'changed remotely');
  await stale.locator('#notes-delete').click();
  await stale.locator('#notes-delete-confirm').click();
  await expect(stale.locator('#notes-delete-message')).toContainText('changed in another tab');
  expect((await records(page))[0].body).toBe('changed remotely');
  await stale.locator('#notes-delete-confirm').click();
  await expect(stale.locator('#notes-document')).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(await records(page)).toEqual([]);
  await editAndSave(writer, 'local changes after deletion', 'Saved as a recovered copy.');
  const remaining = await records(page);
  expect(remaining).toHaveLength(1);
  expect(remaining[0]).toMatchObject({ title: 'A (recovered)', body: 'local changes after deletion' });
  expect(remaining[0].id).not.toBe('A');
});

test('failed writes are scoped to one note, remain downloadable, and retry successfully', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (record, ...args) {
      if (window.failSave && record.id === 'A') throw new DOMException('Storage full', 'QuotaExceededError');
      return put.call(this, record, ...args);
    };
  });
  await openDrafts(page, [draft('A'), draft('B')]);
  await page.evaluate(() => { window.failSave = true; });
  await page.locator('#notes-body').fill('recoverable work');
  await expect(page.locator('#notes-save-retry')).toBeVisible();
  await page.locator('[data-note-id="B"]').click();
  await editAndSave(page, 'committed B');
  await page.locator('[data-note-id="A"]').click();
  await expect(page.locator('#notes-save-state')).toContainText('Save failed');
  const download = page.waitForEvent('download');
  await page.locator('#notes-download').click();
  expect(await readFile(await (await download).path(), 'utf8')).toBe('recoverable work');
  await page.evaluate(() => { window.failSave = false; });
  await page.locator('#notes-save-retry').click();
  await expect(page.locator('#notes-save-state')).toHaveText('Saved');
  await page.reload();
  await expect(page.locator('#notes-body')).toHaveValue('recoverable work');
});
