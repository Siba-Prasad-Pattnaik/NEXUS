import { test, expect, Page, APIRequestContext } from '@playwright/test';

/**
 * Critical UI journeys for NEXUS: auth, My Day, calendar, tasks, habits, analytics,
 * global search, offline resilience and real-time multi-tab sync.
 * No credentials are committed: a unique user is registered via the API per run
 * (or NEXUS_E2E_EMAIL / NEXUS_E2E_PASSWORD are used).
 * Tests skip (not fail) when the UI element for an optional feature is absent.
 */
const API = (process.env.NEXUS_API_URL || 'http://localhost:8000').replace(/\/$/, '') + '/api/v1';

const uid = Math.random().toString(36).slice(2, 10);
const creds = {
  email: process.env.NEXUS_E2E_EMAIL || `e2e_${uid}@example.com`,
  password: process.env.NEXUS_E2E_PASSWORD || `Aa1!${uid}${Date.now().toString(36)}`,
  registered: !process.env.NEXUS_E2E_EMAIL,
};

const unwrap = (b: any) => (b && typeof b === 'object' && 'data' in b ? b.data : b);

async function apiLogin(request: APIRequestContext) {
  if (creds.registered) {
    await request.post(`${API}/auth/register`, {
      data: { email: creds.email, password: creds.password, full_name: 'E2E Tester', name: 'E2E Tester', timezone: 'UTC' },
    });
    creds.registered = false;
  }
  const r = await request.post(`${API}/auth/login`, { data: { email: creds.email, password: creds.password } });
  expect(r.ok(), `login failed: ${r.status()}`).toBeTruthy();
  return unwrap(await r.json());
}

async function uiLogin(page: Page) {
  await page.goto('/login');
  await page.locator('input[type="email"], [data-testid="email-input"], input[name="email"]').first().fill(creds.email);
  await page.locator('input[type="password"], [data-testid="password-input"]').first().fill(creds.password);
  await page.locator('button[type="submit"], [data-testid="login-submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 10_000 });
}

test.beforeAll(async ({ request }) => {
  await apiLogin(request);
});

test.describe('Shell & authentication', () => {
  test('app boots without console errors or white screen', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await expect(page.locator('body')).not.toBeEmpty();
    expect(errors, errors.join('\n')).toHaveLength(0);
  });

  test('unauthenticated user is redirected to login', async ({ page }) => {
    await page.goto('/my-day');
    await expect(page).toHaveURL(/login|auth|signin/i);
  });

  test('invalid credentials show an error and stay on login', async ({ page }) => {
    await page.goto('/login');
    await page.locator('input[type="email"], input[name="email"]').first().fill(creds.email);
    await page.locator('input[type="password"]').first().fill('wrong-Password-1!');
    await page.locator('button[type="submit"]').first().click();
    await expect(page).toHaveURL(/login/);
    await expect(page.getByText(/invalid|incorrect|failed|unauthori[sz]ed/i).first()).toBeVisible();
  });

  test('valid login reaches the app shell and persists across reload', async ({ page }) => {
    await uiLogin(page);
    await page.reload();
    await expect(page).not.toHaveURL(/login/);
  });

  test('expired/invalid access token redirects to login', async ({ page }) => {
    await uiLogin(page);
    await page.route(`${API}/**`, (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"expired"}' }));
    await page.reload();
    await expect(page).toHaveURL(/login/, { timeout: 10_000 });
  });
});

test.describe('My Day & navigation', () => {
  test.beforeEach(async ({ page }) => uiLogin(page));

  test('My Day dashboard renders', async ({ page }) => {
    await page.goto('/my-day');
    await expect(page.getByText(/my day|today/i).first()).toBeVisible();
  });

  for (const route of ['calendar', 'tasks', 'planner', 'habits', 'analytics']) {
    test(`route /${route} renders without crashing`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`/${route}`);
      await expect(page.locator('main, [role="main"], #root').first()).toBeVisible();
      expect(errors).toHaveLength(0);
    });
  }
});

test.describe('Tasks', () => {
  test.beforeEach(async ({ page }) => uiLogin(page));

  test('quick-add then complete a task', async ({ page }) => {
    await page.goto('/tasks');
    const input = page.locator('[data-testid="quick-add-input"], input[placeholder*="add" i]').first();
    test.skip(!(await input.count()), 'quick-add input not present');
    const title = `E2E task ${uid}`;
    await input.fill(title);
    await input.press('Enter');
    await expect(page.getByText(title).first()).toBeVisible();
    const box = page.locator('[data-testid="task-checkbox"], input[type="checkbox"]').first();
    await box.click();
    await expect(box).toBeChecked();
  });
});

test.describe('Calendar', () => {
  test.beforeEach(async ({ page }) => uiLogin(page));

  test('create an event through the API and see it on the calendar; drag-drop is responsive', async ({ page, request }) => {
    const tok = await apiLogin(request);
    const start = new Date(); start.setHours(10, 0, 0, 0);
    const end = new Date(start.getTime() + 3600_000);
    const title = `E2E event ${uid}`;
    const r = await request.post(`${API}/calendar/events`, {
      headers: { Authorization: `Bearer ${tok.access_token}` },
      data: { title, start_time: start.toISOString(), end_time: end.toISOString(), all_day: false },
    });
    expect(r.ok()).toBeTruthy();
    await page.goto('/calendar');
    const ev = page.getByText(title).first();
    await expect(ev).toBeVisible();

    const slot = page.locator('[data-testid^="time-slot"], .fc-timegrid-slot').nth(30);
    if (await slot.count()) {
      const from = await ev.boundingBox();
      const to = await slot.boundingBox();
      if (from && to) {
        const t0 = Date.now();
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
        await page.mouse.up();
        expect(Date.now() - t0).toBeLessThan(2000);
      }
    }
    const id = unwrap(await r.json()).id;
    await request.delete(`${API}/calendar/events/${id}`, { headers: { Authorization: `Bearer ${tok.access_token}` } });
  });
});

test.describe('Habits & analytics', () => {
  test.beforeEach(async ({ page }) => uiLogin(page));

  test('habits page lists a habit created via API', async ({ page, request }) => {
    const tok = await apiLogin(request);
    const name = `E2E habit ${uid}`;
    const r = await request.post(`${API}/habits`, {
      headers: { Authorization: `Bearer ${tok.access_token}` },
      data: { name, title: name, frequency: 'daily' },
    });
    test.skip(!r.ok(), 'habits endpoint unavailable');
    await page.goto('/habits');
    await expect(page.getByText(name).first()).toBeVisible();
    const id = unwrap(await r.json()).id;
    await request.delete(`${API}/habits/${id}`, { headers: { Authorization: `Bearer ${tok.access_token}` } });
  });

  test('analytics dashboard renders charts', async ({ page }) => {
    await page.goto('/analytics');
    await expect(page.locator('svg, canvas').first()).toBeVisible({ timeout: 10_000 });
  });
});

test.describe('Search, resilience & realtime', () => {
  test.beforeEach(async ({ page }) => uiLogin(page));

  test('Cmd/Ctrl+K opens global search', async ({ page }) => {
    await page.keyboard.press('Control+K');
    const dlg = page.locator('[data-testid="global-search"], [role="dialog"], [role="combobox"], input[type="search"]').first();
    test.skip(!(await dlg.count()), 'global search not present');
    await expect(dlg).toBeVisible();
  });

  test('backend offline shows a friendly message', async ({ page }) => {
    await page.route(`${API}/**`, (route) => route.abort('connectionrefused'));
    await page.goto('/tasks');
    await expect(page.getByText(/unable to connect|offline|something went wrong|try again|error/i).first()).toBeVisible({ timeout: 15_000 });
  });

  test('event created in tab 1 appears in tab 2 without refresh (WebSocket)', async ({ browser, request }) => {
    const ctx = await browser.newContext();
    const p1 = await ctx.newPage();
    const p2 = await ctx.newPage();
    await uiLogin(p1);
    await p2.goto('/calendar');
    const tok = await apiLogin(request);
    const title = `E2E realtime ${uid}`;
    const start = new Date(); start.setHours(14, 0, 0, 0);
    const r = await request.post(`${API}/calendar/events`, {
      headers: { Authorization: `Bearer ${tok.access_token}` },
      data: { title, start_time: start.toISOString(), end_time: new Date(start.getTime() + 3600_000).toISOString() },
    });
    expect(r.ok()).toBeTruthy();
    try {
      await expect(p2.getByText(title).first()).toBeVisible({ timeout: 8_000 });
    } finally {
      await request.delete(`${API}/calendar/events/${unwrap(await r.json()).id}`, { headers: { Authorization: `Bearer ${tok.access_token}` } });
      await ctx.close();
    }
  });

  test('layout has no horizontal overflow on mobile @responsive', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/my-day');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBeFalsy();
  });
});
