import { test, expect } from '@playwright/test';

test('editing reuses note rows and options and updates active search results', async ({ page }) => {
  await page.goto('./#notes');
  const list = page.locator('#notes-list');
  const picker = page.locator('#notes-select');
  await expect(list).toContainText('No notes yet');
  await page.locator('#notes-template').selectOption('markdown');
  await page.locator('#notes-name').fill('First draft');
  await page.locator('#notes-body').fill('Another topic');
  await page.locator('#notes-new').click();
  await page.locator('#notes-name').fill('Second draft');
  await page.locator('#notes-body').fill('Field notes');
  await expect(list.locator('strong')).toHaveText(['Second draft', 'First draft']);

  await page.evaluate(() => {
    window.firstRow = document.querySelector('#notes-list li:last-child');
    window.firstOption = document.querySelector('#notes-select option:last-child');
  });
  await page.locator('#notes-body').pressSequentially(' from today');
  expect(await page.evaluate(() => window.firstRow === document.querySelector('#notes-list li:last-child')
    && window.firstOption === document.querySelector('#notes-select option:last-child'))).toBe(true);

  await page.locator('#notes-search').fill('matrix');
  await expect(list).toHaveText('No matching notes.');
  await page.locator('#notes-body').fill('A MATRIX example');
  await expect(list.locator('strong')).toHaveText(['Second draft']);
  await page.locator('#notes-body').fill('Field notes');
  await expect(list).toHaveText('No matching notes.');
  await expect(picker.locator('option')).toHaveText(['Second draft', 'First draft']);

  await page.locator('#notes-search').fill('');
  await list.getByRole('button', { name: 'First draft' }).click();
  await page.locator('#notes-body').fill('Editing the older draft');
  await expect(list.locator('strong')).toHaveText(['First draft', 'Second draft']);
  await expect(picker.locator('option')).toHaveText(['First draft', 'Second draft']);
  expect(await page.evaluate(() => window.firstRow === document.querySelector('#notes-list li:first-child')
    && window.firstOption === document.querySelector('#notes-select').selectedOptions[0])).toBe(true);
});
