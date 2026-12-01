// F08 · Admin Account Recovery via Email (end-to-end)
//
// REQUIRES the patched tests/e2e/start-e2e-server.js, which
//   1) seeds a dedicated admin  recoveryadmin / recovery-admin@plmb.test  (so 'plmbadmin' is never touched)
//   2) sets PUBLIC_BASE_URL (without it the controller silently sends no email)
//
// RATE LIMITS: the recovery endpoints are limited (5 requests / 15 min, 10 resets / 15 min per IP) and
// each account has a 60 s resend cooldown. This file uses 2 recovery requests and 3 reset attempts, so run it
// against a FRESH e2e server (stop any server left running from a previous run).
const { test, expect } = require('@playwright/test');

const RECOVERY_ADMIN = { username: 'recoveryadmin', email: 'recovery-admin@plmb.test' };
const GENERIC = 'If an administrator account is registered with that email, a recovery link will be sent.';
const NEW_PASSWORD = `Recover#${Date.now()}`; // unique per run: reset rejects "same as current"

test.describe.configure({ mode: 'serial' });

// values shared between the serial tests below
let unknownMessage;
let knownMessage;
let resetLink; // path + query of the emailed link

const recoveryEmails = async (request) => {
  const res = await request.get('/__e2e/outbox');
  return (await res.json()).filter((m) => m.fn === 'sendAdminRecoveryEmail');
};
const watchConsoleErrors = (page) => {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};

test.beforeAll(async ({ request }) => {
  await request.delete('/__e2e/outbox');
});

// SITUATION: admin is on the login page and forgot the password.
// CHECKS: the "Forgot Password?" link leads to the recovery page.
test('F08 · login page links to the recovery page', async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByRole('link', { name: 'Forgot Password?' }).click();
  await expect(page).toHaveURL(/\/admin\/forgot-password$/);
  await expect(page.getByRole('heading', { name: /admin account recovery/i })).toBeVisible();
});

// AC3 SITUATION: someone submits an email that is not an admin's.
// CHECKS: sees the generic confirmation; NO email is sent.
test('F08 ·  AC3: unknown email shows the generic confirmation and sends nothing', async ({ page, request }) => {
  await page.goto('/admin/forgot-password');
  await page.getByLabel('Email Address').fill('nobody@plmb.test');
  await page.getByRole('button', { name: 'Send Recovery Link' }).click();

  const status = page.getByRole('status');
  await expect(status).toHaveText(GENERIC);
  unknownMessage = (await status.textContent()).trim();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.waitForTimeout(500);
  expect(await recoveryEmails(request)).toHaveLength(0);
});

// AC1 SITUATION: the real admin submits their registered email.
// CHECKS: generic confirmation, exactly one email to that address, link points at the reset page.
test('F08 · AC1: registered email shows the generic confirmation and emails a reset link', async ({ page, request }) => {
  const consoleErrors = watchConsoleErrors(page);
  await page.goto('/admin/forgot-password');
  await page.getByLabel('Email Address').fill(RECOVERY_ADMIN.email);
  await page.getByRole('button', { name: 'Send Recovery Link' }).click();

  const status = page.getByRole('status');
  await expect(status).toHaveText(GENERIC);
  knownMessage = (await status.textContent()).trim();

  await expect.poll(async () => (await recoveryEmails(request)).length, {
    message: 'No recovery email was captured. Is PUBLIC_BASE_URL set (use the patched start-e2e-server.js) and the recovery admin seeded?',
    timeout: 10_000,
  }).toBe(1);

  const [mail] = await recoveryEmails(request);
  const [to, url] = mail.args;
  expect(to).toBe(RECOVERY_ADMIN.email);
  const link = new URL(url);
  expect(link.pathname).toBe('/admin/reset-password');
  expect(link.searchParams.get('token')).toMatch(/^[a-f0-9]{64}$/);
  resetLink = `${link.pathname}${link.search}`;

  expect(consoleErrors).toEqual([]);
});

// AC1 + AC3 SITUATION: compare what the user saw in the two cases above.
// CHECKS: word-for-word identical — nothing reveals whether the account exists.
test('F08 · AC3: known and unknown emails produce the identical on-screen message', async () => {
  expect(knownMessage).toBeTruthy();
  expect(unknownMessage).toBe(knownMessage);
});

// AC2 SITUATION: link with no token, a truncated token, or junk.
// CHECKS: invalid-link screen with an option to request a new link; no password form.
for (const [label, query] of [['no token', ''], ['a truncated token', '?token=abc123'], ['a junk token', `?token=${'z'.repeat(64)}`]]) {
  test(`F08 · AC2: ${label} shows the invalid-link screen with a way to request a new link`, async ({ page }) => {
    await page.goto(`/admin/reset-password${query}`);
    await expect(page.getByRole('alert')).toContainText(/invalid/i);
    await expect(page.getByLabel('New Password', { exact: true })).toHaveCount(0);
    await page.getByRole('link', { name: /request a new recovery link/i }).click();
    await expect(page).toHaveURL(/\/admin\/forgot-password$/);
  });
}

// SITUATION: admin follows the emailed link and sets a new password.
// CHECKS: token is stripped from the URL; weak + mismatched passwords are rejected with messages;
// a strong one succeeds; the new password logs in; the same link cannot be used again (AC2 "already used")
// and the admin is offered a new link.
test('F08 · full journey: reset password, log in, and the link is single-use', async ({ page, request }) => {
  expect(resetLink, 'previous test must have captured the link').toBeTruthy();

  await page.goto(resetLink);
  await expect(page).toHaveURL(/\/admin\/reset-password$/); // ?token=... removed from the address bar
  const newPw = page.getByLabel('New Password', { exact: true });
  const confirmPw = page.getByLabel('Confirm New Password');

  // mismatch (client-side)
  await newPw.fill(NEW_PASSWORD);
  await confirmPw.fill(`${NEW_PASSWORD}x`);
  await page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(page.getByRole('alert')).toHaveText('Passwords do not match.');

  // weak (server-side) — form must stay so the admin can retry
  await newPw.fill('short');
  await confirmPw.fill('short');
  await page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(page.getByRole('alert')).toContainText(/at least 10 characters/i);
  await expect(newPw).toBeVisible();

  // strong
  await newPw.fill(NEW_PASSWORD);
  await confirmPw.fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(page.getByRole('status')).toContainText('Password reset successfully');

  // new password logs in
  await page.getByRole('link', { name: /return to sign-in/i }).click();
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByPlaceholder('Username').fill(RECOVERY_ADMIN.username);
  await page.getByPlaceholder('Password').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Log-in' }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard$/);

  // old password no longer works
  const old = await request.post('/api/admin/login', { data: { username: RECOVERY_ADMIN.username, password: 'OldPass#2026' } });
  expect(old.ok()).toBe(false);

  // same link again -> rejected, and a new link is offered
  await page.goto(resetLink);
  await page.getByLabel('New Password', { exact: true }).fill(`${NEW_PASSWORD}2`);
  await page.getByLabel('Confirm New Password').fill(`${NEW_PASSWORD}2`);
  await page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(page.getByRole('alert')).toContainText(/invalid or has expired/i);
  await expect(page.getByRole('alert')).not.toContainText(/stack|MongoServerError|TypeError/i);
  await page.getByRole('link', { name: /request a new recovery link/i }).click();
  await expect(page).toHaveURL(/\/admin\/forgot-password$/);
});

// NFR SITUATION: phone-sized screen (375 px wide).
// CHECKS: both recovery pages fit without sideways scrolling and load without console errors.
test.describe('F08 · mobile (375 px)', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  for (const path of ['/admin/forgot-password', '/admin/reset-password?token=abc']) {
    test(`no horizontal scroll and no console errors on ${path.split('?')[0]}`, async ({ page }) => {
      const consoleErrors = watchConsoleErrors(page);
      await page.goto(path);
      await expect(page.getByRole('heading').first()).toBeVisible();
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      expect(fits).toBe(true);
      expect(consoleErrors).toEqual([]);
    });
  }

  test('forgot-password form is usable at 375 px', async ({ page }) => {
    await page.goto('/admin/forgot-password');
    await expect(page.getByLabel('Email Address')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send Recovery Link' })).toBeVisible();
    const box = await page.getByRole('button', { name: 'Send Recovery Link' }).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  });
});

// NFR: the valid reset form works on small screens with no console errors.
test.describe('F08 · valid reset form on small screens', () => {
  for (const width of [320, 375]) {
    test(`fits at ${width}px with no console errors`, async ({ page }) => {
      const consoleErrors = watchConsoleErrors(page);
      await page.setViewportSize({ width, height: 667 });
      await page.goto(`/admin/reset-password?token=${'a'.repeat(64)}`);

      await expect(page.getByLabel('New Password', { exact: true })).toBeVisible();
      await expect(page.getByLabel('Confirm New Password')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Reset Password' })).toBeVisible();

      const fits = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      );
      expect(fits).toBe(true);
      expect(consoleErrors).toEqual([]);
    });
  }
});
