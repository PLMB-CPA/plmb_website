// F06 Admin processing-time analytics
const { test, expect } = require('@playwright/test');

const ADMIN = {
  username: process.env.E2E_ADMIN_USER || 'plmbadmin',
  password: process.env.E2E_ADMIN_PASS || 'plmb2026.',
};
const PROTECTED_PAGES = ['/admin/dashboard', '/admin/remittances', '/admin/inquiries'];
const PROTECTED_APIS = ['/api/admin/stats', '/api/admin/remittances', '/api/inquiries', '/api/inquiries/stats'];

const watchConsoleErrors = (page) => {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};
// logs in through the API using the page's own cookie jar, so page.goto() is authenticated afterwards
async function loginAsAdmin(page) {
  const res = await page.request.post('/api/admin/login', { data: ADMIN });
  expect(res.ok(), 'admin login must succeed').toBe(true);
}

// ------------------------------------------------------------------ AC3
test.describe('F06 AC3 · unauthorized access', () => {
  // SITUATION: logged-out visitor opens an analytics page directly.
  // CHECKS: bounced to the login page and no analytics content is rendered.
  for (const path of PROTECTED_PAGES) {
    test(`guest is redirected from ${path} and sees no analytics`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/admin\/login/);
      await expect(page.getByText('Avg Response Time')).toHaveCount(0);
      await expect(page.getByText('Needs Attention')).toHaveCount(0);
    });
  }

  // SITUATION: logged-out visitor calls the data endpoints directly.
  // CHECKS: 401 and a body with no analytics fields.
  for (const path of PROTECTED_APIS) {
    test(`guest gets 401 and no data from GET ${path}`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(401);
      const text = await res.text();
      expect(text).not.toMatch(/byStatus|avgResponseMinutes|totalAdmins|overdue/);
    });
  }

  // SITUATION: admin logs out, then presses Back / revisits the dashboard.
  // CHECKS: access is gone.
  test('after logout the dashboard is no longer reachable', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/admin/dashboard');
    await expect(page.getByText('Avg Response Time')).toBeVisible();
    await page.request.get('/api/admin/logout');
    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/admin\/login/);
  });
});

test.describe('F06 · dashboard as a logged-in admin', () => {
  // SITUATION: admin opens the dashboard on desktop.
  // CHECKS: the inquiry and remittance analytics sections render, and the page logs no console errors.
  test('dashboard renders analytics sections with no console errors', async ({ page }) => {
    const consoleErrors = watchConsoleErrors(page);
    await loginAsAdmin(page);
    await page.goto('/admin/dashboard');

    await expect(page.getByText('Inquiries', { exact: true })).toBeVisible();
    await expect(page.getByText('Remittances', { exact: true })).toBeVisible();
    await expect(page.getByText('Avg Response Time')).toBeVisible();
    await expect(page.getByText('Overdue Inquiries')).toBeVisible();
    await expect(page.getByText('Overdue Remittances')).toBeVisible();
    await expect(page.getByText('Could not load stats.')).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });

  // AC2 SITUATION: fresh database with no remittances or inquiries.
  // CHECKS: clear "nothing here" states rather than blanks or errors.
  // (Only meaningful on a fresh e2e server; skipped automatically if other specs already created data.)
  test('AC2: empty data shows clear empty states', async ({ page }) => {
    await loginAsAdmin(page);
    const stats = await (await page.request.get('/api/admin/stats')).json();
    const hasData = stats.inquiries.overdue + Object.values(stats.inquiries.byStatus).reduce((a, b) => a + b, 0)
      + Object.values(stats.remittances.byStatus).reduce((a, b) => a + b, 0) > 0;
    test.skip(hasData, 'Database already has data — run on a fresh e2e server to check the no-data state');

    await page.goto('/admin/dashboard');
    await expect(page.getByText('No overdue inquiries.')).toBeVisible();
    await expect(page.getByText('No overdue remittances.')).toBeVisible();
    await expect(page.getByText('N/A')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/NaN|undefined/);
  });

  // NFR SITUATION: a server failure on the stats call.
  // CHECKS: friendly line, no raw error or stack on screen.
  test('stats failure shows a friendly message, not a raw error', async ({ page }) => {
    await loginAsAdmin(page);
    await page.route('**/api/admin/stats', (route) => route.fulfill({ status: 500, json: { error: 'Internal server error' } }));
    await page.goto('/admin/dashboard');
    await expect(page.getByText('Could not load stats.')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/Internal server error|stack|MongoServerError/i);
  });

  // NFR SITUATION: phone-sized screen (375 px).
  // CHECKS: dashboard fits without sideways scrolling and stays readable.
  test.describe('mobile (375 px)', () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test('dashboard has no horizontal scroll and no console errors', async ({ page }) => {
      const consoleErrors = watchConsoleErrors(page);
      await loginAsAdmin(page);
      await page.goto('/admin/dashboard');
      await expect(page.getByText('Avg Response Time')).toBeVisible();
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      expect(fits).toBe(true);
      expect(consoleErrors).toEqual([]);
    });

    test('remittance tracker has no horizontal page scroll at 375 px', async ({ page }) => {
      await loginAsAdmin(page);
      await page.goto('/admin/remittances');
      await expect(page).toHaveURL(/\/admin\/remittances$/);
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      expect(fits).toBe(true);
    });
  });
});
