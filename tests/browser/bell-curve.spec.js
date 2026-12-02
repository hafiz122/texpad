import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { makeBellCurveLatex } from '../../src/bell-curve.js';

const curves = [
  { name: 'no interval', mean: 0, sigma: 1, bounds: [], area: null, shade: null },
  { name: 'central interval', mean: 0, sigma: 1, bounds: [-1, 1], area: '68.3%', shade: [-1, 1] },
  { name: 'zero width', mean: 0, sigma: 1, bounds: [0, 0], area: '0.0%', shade: null },
  { name: 'outside the plot', mean: 0, sigma: 1, bounds: [5, 6], area: '0.0%', shade: null },
  { name: 'clipped interval', mean: 0, sigma: 1, bounds: [-8, 0.32], area: '62.6%', shade: [-4, 0.32] },
  {
    name: 'narrow shifted distribution', mean: 100, sigma: 0.0001,
    bounds: [99.9999, 100.0001], area: '68.3%', shade: [-1, 1],
    ticks: ['99.9997', '99.9998', '99.9999', '100', '100.0001', '100.0002', '100.0003'],
  },
];

test.beforeEach(async ({ page }) => {
  if (!process.env.TEXPAD_TEST_URL) await page.route('https://cdn.jsdelivr.net/**', (route) => route.abort());
});

test('bell curve SVG shows the interval, its full probability and distinct axis values', async ({ page }) => {
  await page.goto('./#curve');
  for (const curve of curves) {
    await test.step(curve.name, async () => {
      await page.getByLabel('Mean (μ)').fill(String(curve.mean));
      await page.getByLabel('Standard deviation (σ)').fill(String(curve.sigma));
      await page.getByLabel('Lower bound').fill(String(curve.bounds[0] ?? ''));
      await page.getByLabel('Upper bound').fill(String(curve.bounds[1] ?? ''));

      const svg = page.getByRole('img', { name: /Normal distribution/ });
      const area = svg.locator('text').filter({ hasText: 'Area' });
      if (curve.area) await expect(area).toHaveText(`Area ≈ ${curve.area}`);
      else await expect(area).toHaveCount(0);
      const fills = svg.locator('path[fill]:not([fill="none"])');
      await expect(fills).toHaveCount(curve.shade ? 2 : 1);
      if (curve.shade) {
        const [left, right] = await fills.evaluateAll(([distribution, interval]) => {
          const plot = distribution.getBBox();
          const shade = interval.getBBox();
          const z = (x) => (x - plot.x) * 8 / plot.width - 4;
          return [z(shade.x), z(shade.x + shade.width)];
        });
        expect(left).toBeCloseTo(curve.shade[0], 3);
        expect(right).toBeCloseTo(curve.shade[1], 3);
      }
      if (curve.ticks) {
        const ticks = svg.locator('text').filter({ hasText: /^-?[\d.]+$/ });
        await expect(ticks).toHaveText(curve.ticks);
      }
    });
  }

  await page.getByLabel('Lower bound').fill('2');
  await page.getByLabel('Upper bound').fill('1');
  await expect(page.locator('#curve-status')).toContainText('lower bound no greater');
  await expect(page.getByRole('button', { name: 'Insert into LaTeX note' })).toBeDisabled();
});

test('compiled LaTeX note reports the same probabilities as the browser curves', async ({ page }) => {
  test.setTimeout(90_000);
  const commands = curves.map(({ mean, sigma, bounds }) => makeBellCurveLatex(mean, sigma, ...bounds));
  const source = [
    '\\documentclass{article}', '\\usepackage{texpadbellcurve}', '\\begin{document}',
    commands.join('\n\\newpage\n'), '\\end{document}',
  ].join('\n');
  await page.goto('./#notes');
  await expect(page.locator('#notes-list')).toContainText('No notes yet');
  const fileChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import .tex / .md' }).click();
  await (await fileChooser).setFiles({ name: 'curves.tex', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.locator('#notes-pdf-page-count')).toHaveText(`/ ${curves.length}`, { timeout: 60_000 });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const path = await (await download).path();
  const task = getDocument({ data: new Uint8Array(await readFile(path)) });
  try {
    const pdf = await task.promise;
    expect(pdf.numPages).toBe(curves.length);
    for (const [index, curve] of curves.entries()) {
      const pageContent = await (await pdf.getPage(index + 1)).getTextContent();
      const text = pageContent.items.map((item) => item.str).join('').replace(/\s/g, '');
      expect(text, curve.name).toContain('Normaldistribution');
      if (curve.area) expect(text, curve.name).toContain(`Area≈${curve.area}`);
      else expect(text, curve.name).not.toContain('Area');
    }
  } finally {
    await task.destroy();
  }
});
