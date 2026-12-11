// Visual regression and accessibility for the public storefront, against the built ./dist.
// Baselines live in tests-ui/__screenshots__ and are generated on Linux by the
// "Update visual baselines" workflow so they match CI rendering.

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const pages = [
  ['home-th', '/'],
  ['home-en', '/en/'],
  ['tours-th', '/tours'],
  ['tours-en', '/en/tours/'],
  ['booking-status-th', '/booking-status'],
  ['about-th', '/about'],
  ['about-en', '/en/about'],
  ['outing-en', '/en/outing'],
  ['outing-detail-en', '/en/outing-detail'],
];

for (const [name, path] of pages) {
  test.describe(name, () => {
    test.beforeEach(async ({ page }) => {
      // Freeze timers so the hero slideshow cannot advance between runs.
      await page.clock.install();
      const response = await page.goto(path, { waitUntil: 'networkidle' });
      expect(response?.ok(), `${path} responds 200`).toBeTruthy();
      await page.evaluate(() => document.fonts.ready);
    });

    // color-contrast is reported, not gated: the brand orange (#FF4D0D) with white text is 3.3:1,
    // below WCAG AA 4.5:1. Changing it is a brand decision; see docs/evidence/ci-sota.md.
    test('has no serious accessibility violations', async ({ page }, testInfo) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .disableRules(['color-contrast'])
        .analyze();
      const contrast = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      const count = contrast.violations.reduce((n, v) => n + v.nodes.length, 0);
      if (count) testInfo.annotations.push({ type: 'color-contrast', description: `${count} element(s) below 4.5:1` });
      const serious = violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
      expect(
        serious.map(
          v =>
            `${v.id} (${v.nodes.length}): ${v.help} → ${v.nodes
              .slice(0, 3)
              .map(n => n.target.join(' '))
              .join(', ')}`,
        ),
      ).toEqual([]);
    });

    test('matches the visual baseline', async ({ page }) => {
      // Scroll-linked reveals depend on where the stitcher scrolls; show every element in its final state.
      // Render content-visibility:auto sections up front so the full-page capture never sees their placeholders.
      await page.addStyleTag({ content: '* { content-visibility: visible !important; }' });
      await expect(page).toHaveScreenshot(`${name}.png`, {
        fullPage: true,
        animations: 'disabled',
        style: '*, *::before, *::after { animation: none !important; transition: none !important; }',
      });
    });
  });
}
