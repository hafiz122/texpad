import { expect, test } from '@playwright/test';

async function openEditor(page, workspace) {
  if (workspace === 'Equation') {
    await page.goto('./#equation');
    await expect(page.locator('#vim-theme option').first()).toBeAttached();
    return { input: page.locator('#latex-input'), toggle: page.locator('#vim-toggle'), shell: page.locator('#vim-editor-shell') };
  }
  await page.goto('./#notes');
  await expect(page.locator('#notes-document')).toHaveAttribute('data-tab', 'edit');
  await page.locator('#notes-template').selectOption(workspace === 'Markdown' ? 'markdown' : 'article');
  await expect(page.locator('#notes-body')).toBeVisible();
  return { input: page.locator('#notes-body'), toggle: page.locator('#notes-vim-toggle'), shell: page.locator('#notes-vim-shell') };
}

test.beforeEach(async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/**', (route) => route.abort());
});

for (const workspace of ['Equation', 'Markdown', 'LaTeX']) {
  test(`${workspace} preserves the source and selection when toggling Vim`, async ({ page }) => {
    const { input, toggle } = await openEditor(page, workspace);
    if (workspace !== 'LaTeX') await input.fill('abcdefg');
    const source = await input.inputValue();
    for (const selection of [[3, 3, 'none'], [1, 5, 'forward'], [1, 5, 'backward']]) {
      await input.focus();
      await input.evaluate((el, range) => el.setSelectionRange(...range), selection);
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await toggle.click();
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(source);
      const range = await input.evaluate((el) => [el.selectionStart, el.selectionEnd, el.selectionDirection]);
      expect(range.slice(0, 2)).toEqual(selection.slice(0, 2));
      if (selection[0] !== selection[1]) expect(range[2]).toBe(selection[2]);
    }
  });
}

test('cursor follows focus and motion preferences across note and theme changes', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { input, toggle, shell } = await openEditor(page, 'Markdown');
  await input.fill('first note');
  await page.locator('#notes-name').fill('First note');
  await toggle.click();
  await expect(shell).toHaveClass(/smooth-cursor-active/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(shell).not.toHaveClass(/smooth-cursor-active/);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(shell).toHaveClass(/smooth-cursor-active/);

  await page.locator('#vim-theme').selectOption({ index: 1 });
  await page.locator('#notes-name').focus();
  await expect(shell).not.toHaveClass(/smooth-cursor-active/);
  await shell.locator('.cm-content').focus();
  await expect(shell).toHaveClass(/smooth-cursor-active/);
  await page.locator('#notes-new').click();
  await expect(shell.locator('.cm-content')).toHaveText('');
  await page.locator('#notes-list').getByRole('button', { name: /First note/ }).click();
  await expect(shell.locator('.cm-content')).toHaveText('first note');
  await expect(shell).toHaveClass(/smooth-cursor-active/);
  await toggle.click();
  await expect(input).toBeFocused();
  await expect(shell.locator('.cm-editor')).toHaveCount(0);
  await expect(shell).not.toHaveClass(/smooth-cursor-active/);
  expect(errors).toEqual([]);
});

test('queued events from an old Equation view leave the new cursor alone', async ({ page }) => {
  const { toggle, shell } = await openEditor(page, 'Equation');
  await toggle.click();
  await expect(shell).toHaveClass(/smooth-cursor-active/);
  const oldView = await shell.locator('.cm-editor').elementHandle();
  await toggle.click();
  await toggle.click();
  await expect(shell).toHaveClass(/smooth-cursor-active/);
  await oldView.evaluate(async (view) => {
    view.dispatchEvent(new FocusEvent('focusout'));
    view.querySelector('.cm-scroller').dispatchEvent(new Event('scroll'));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(shell).toHaveClass(/smooth-cursor-active/);
});

test('both workspaces can edit and leave Vim without a canvas context', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (...args) {
      if (this.classList.contains('vim-cursor-trail') && args[0] === '2d') return null;
      return getContext.apply(this, args);
    };
  });
  for (const workspace of ['Equation', 'Markdown']) {
    const { input, toggle, shell } = await openEditor(page, workspace);
    await toggle.click();
    const content = shell.locator('.cm-content');
    await expect(content).toBeFocused();
    await content.press('i');
    await page.keyboard.type('abc');
    await expect(content).toHaveText('abc');
    await expect(shell).not.toHaveClass(/smooth-cursor-active/);
    await toggle.click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('abc');
  }
  expect(errors).toEqual([]);
});
