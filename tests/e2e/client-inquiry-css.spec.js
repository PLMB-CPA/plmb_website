// Loads the stylesheet into a static copy of the card markup. No server needed.
const path = require('path');
const { test, expect } = require('@playwright/test');

const css = path.join(__dirname, '../../client/src/components/client/ClientInquiryTracker.css');
const long = 'x'.repeat(300);
const html = `<div class="inquiries-client-page"><div class="inquiry-list"><article class="inquiry-card">
<div class="inquiry-card-header"><div class="inquiry-card-title-block"><span class="inquiry-ticket">INQ-0001</span>
<h2 class="inquiry-card-title">${long}</h2></div><span class="inquiry-status answered">Answered</span></div>
<p class="inquiry-message">line one\n${long}</p>
<section class="inquiry-reply"><div class="inquiry-reply-meta"><span class="inquiry-reply-badge">Reply from PLMB</span>
<span class="inquiry-reply-time">Nov 29, 2026</span></div><p class="inquiry-reply-message">${long}</p></section>
</article></div></div>`;

async function load(page, width) {
  await page.setViewportSize({ width, height: 800 });
  await page.setContent(html);
  await page.addStyleTag({ path: css });
}
const style = (page, sel, prop) => page.$eval(sel, (el, p) => getComputedStyle(el)[p], prop);

for (const width of [320, 375, 768, 1280]) {
  test(`F10 · long text does not cause horizontal scroll at ${width}px`, async ({ page }) => {
    await load(page, width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('F10 · card header stacks on mobile and is a row on desktop', async ({ page }) => {
  await load(page, 375);
  expect(await style(page, '.inquiry-card-header', 'flexDirection')).toBe('column');
  await load(page, 1280);
  expect(await style(page, '.inquiry-card-header', 'flexDirection')).toBe('row');
});

test('F10 · keeps line breaks in messages', async ({ page }) => {
  await load(page, 375);
  expect(await style(page, '.inquiry-message', 'whiteSpace')).toBe('pre-wrap');
});
