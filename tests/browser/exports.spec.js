import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const mathJaxScript = fileURLToPath(import.meta.resolve('mathjax/tex-svg.js'));

async function exportFile(page, workspace, format) {
  const download = page.waitForEvent('download');
  await page.locator('#' + workspace + '-view [data-format="' + format + '"]').click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('texpad-' + (workspace === 'curve' ? 'bell-curve' : workspace) + '.' + format);
  return readFile(await file.path());
}

for (const first of ['equation', 'curve']) {
  test('PDF code loads only when first requested from ' + first, async ({ page }) => {
    if (!process.env.TEXPAD_TEST_URL) {
      await page.route('https://cdn.jsdelivr.net/npm/mathjax@4.1.3/tex-svg.js',
        (route) => route.fulfill({ path: mathJaxScript, contentType: 'text/javascript' }));
    }
    const pdfRequests = [];
    page.on('request', (request) => {
      if (/\/assets\/jspdf[^/]*\.js$/.test(new URL(request.url()).pathname)) pdfRequests.push(request.url());
    });
    await page.goto('./');
    await page.locator('#latex-input').fill('x^2+1');
    await expect(page.locator('#equation-view [data-format="pdf"]')).toBeEnabled();
    const workspaces = first === 'equation' ? ['equation', 'curve'] : ['curve', 'equation'];
    for (const workspace of workspaces) {
      await page.locator('#' + workspace + '-link').click();
      expect((await exportFile(page, workspace, 'png')).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect((await exportFile(page, workspace, 'jpg')).subarray(0, 2).toString('hex')).toBe('ffd8');
    }
    expect(pdfRequests).toEqual([]);

    for (const workspace of workspaces) {
      await page.locator('#' + workspace + '-link').click();
      for (let i = 0; i < 2; i++) {
        const bytes = await exportFile(page, workspace, 'pdf');
        const loading = getDocument({ data: new Uint8Array(bytes) });
        try {
          const pdf = await loading.promise;
          expect(pdf.numPages).toBe(1);
          const viewport = (await pdf.getPage(1)).getViewport({ scale: 1 });
          expect(viewport.width).toBeGreaterThan(0);
          expect(viewport.height).toBeGreaterThan(0);
        } finally {
          await loading.destroy();
        }
        expect(pdfRequests).toHaveLength(1);
      }
    }
  });
}
