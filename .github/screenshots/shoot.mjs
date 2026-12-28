// Takes phone-sized screenshots of the web build for review.
import { chromium } from 'playwright';
import fs from 'fs';

const t = JSON.parse(fs.readFileSync('tokens.json', 'utf8'));
const BASE = 'http://localhost:3000';
const report = `/report?year=${t.report_year}&month=${t.report_month}`;
fs.mkdirSync('shots', { recursive: true });

const browser = await chromium.launch();
const problems = [];

async function shoot(token, name, path, { height = 1500, action, dark = false, en = false } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height },
    deviceScaleFactor: 1,
    locale: en ? 'en-GB' : 'pl-PL',
    colorScheme: dark ? 'dark' : 'light',
  });
  await ctx.addInitScript(
    ([tok, english]) => {
      window.localStorage.setItem('authToken', tok);
      if (english) window.localStorage.setItem('preferences', JSON.stringify({ language: 'en', currency: 'GBP' }));
    },
    [token, en]
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${name} console: ${m.text().slice(0, 300)}`);
  });
  try {
    await page.goto(BASE + path, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1800);
    if (action) await action(page);
    await page.screenshot({ path: `shots/${name}.png` });
  } catch (e) {
    problems.push(`${name}: ${e.message.slice(0, 300)}`);
  }
  await ctx.close();
}

const pickSample = async (page) => {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10000 }),
    page.getByText('Wybierz plik CSV lub Excel').click(),
  ]);
  await chooser.setFiles('sample.csv');
  await page.waitForTimeout(3000);
};

// Pro user
await shoot(t.pro, '01-home', '/');
await shoot(t.pro, '02-transactions', '/transactions', { height: 900 });
await shoot(t.pro, '03-stats', '/stats');
await shoot(t.pro, '04-report-pro', report, { height: 2000 });
await shoot(t.pro, '05-recurring', '/recurring', { height: 1400 });
await shoot(t.pro, '06-recurring-new', '/recurring/edit', { height: 1300 });
await shoot(t.pro, '07-import-start', '/import', { height: 1100 });
await shoot(t.pro, '08-import-preview', '/import', { height: 1500, action: pickSample });
await shoot(t.pro, '09-import-category', '/import', {
  height: 900,
  action: async (page) => {
    await pickSample(page);
    await page.getByText('Jedzenie i Picie').first().click();
    await page.waitForTimeout(800);
  },
});
await shoot(t.pro, '10-budget-pro', '/budget/settings', { height: 1500 });
await shoot(t.pro, '11-more', '/more', { height: 1300 });
await shoot(t.pro, '12-add-transaction', '/transaction/add', { height: 1100 });
await shoot(t.pro, '13-home-dark', '/', { dark: true });
await shoot(t.pro, '14-add-subscription', '/transaction/add', {
  height: 1300,
  action: async (page) => {
    await page.getByPlaceholder('0,00').fill('43');
    await page.getByPlaceholder('np. zakupy w Lidlu').fill('Netflix');
    await page.getByRole('switch').first().click();
    await page.waitForTimeout(600);
  },
});

await shoot(t.pro, '18-purchase-check', '/', {
  height: 1100,
  action: async (page) => {
    await page.getByText('Czy mogę to kupić?').click();
    await page.getByPlaceholder('0').fill('400');
    await page.waitForTimeout(500);
  },
});
await shoot(t.pro, '15-plan-settings', '/plan/settings', { height: 1000 });

// Free user
await shoot(t.free, '16-home-warning', '/', { height: 1100 });
await shoot(t.free, '17-plan-settings-payday', '/plan/settings', { height: 1100 });
await shoot(t.free, '20-report-free', report, { height: 1700 });
await shoot(t.free, '21-pro-upgrade', '/pro/upgrade', { height: 1900 });
await shoot(t.free, '22-budget-free', '/budget/settings', { height: 1100 });
await shoot(t.free, '23-recurring-free', '/recurring', { height: 1200 });
await shoot(t.pro, '24-goals', '/goals', { height: 900 });
await shoot(t.pro, '25-categories', '/categories/manage', { height: 1300 });
await shoot(t.pro, '26-privacy', '/privacy', { height: 1600 });

// English version (account in pounds)
const en = { en: true };
await shoot(t.en, '30-en-home', '/', en);
await shoot(t.en, '31-en-transactions', '/transactions', { ...en, height: 900 });
await shoot(t.en, '32-en-stats', '/stats', en);
await shoot(t.en, '33-en-report', report, { ...en, height: 2000 });
await shoot(t.en, '34-en-recurring', '/recurring', { ...en, height: 1400 });
await shoot(t.en, '35-en-budget', '/budget/settings', { ...en, height: 1400 });
await shoot(t.en, '36-en-more', '/more', { ...en, height: 1500 });
await shoot(t.en, '37-en-add-transaction', '/transaction/add', { ...en, height: 1100 });
await shoot(t.en, '38-en-goals', '/goals', { ...en, height: 900 });
await shoot(t.en_free, '39-en-pro-upgrade', '/pro/upgrade', { ...en, height: 2000 });
await shoot(t.en, '40-en-privacy', '/privacy', { ...en, height: 1600 });
await shoot(t.en, '41-en-home-dark', '/', { ...en, dark: true });

await shoot(t.en, '42-en-plan-settings', '/plan/settings', { ...en, height: 1000 });
await shoot(t.en_free, '43-en-home-start', '/', { ...en, height: 1100 });

await browser.close();
fs.writeFileSync('shots/problems.txt', problems.join('\n') || 'none');
console.log(problems.join('\n') || 'no problems');
