const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE_URL = 'https://www.devicespecifications.com';
const SESSION_PATH = path.join(__dirname, '..', 'data', 'session.json');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const DISCONNECT_PATTERN =
  /closed|detached|disconnected|crashed|ERR_ABORTED|ERR_HTTP|ERR_CONNECTION|Connection refused|Connection closed|Target page|Target closed|Browser has been|context or browser|Session closed|ETIMEDOUT|ENOTFOUND|ECONNRESET/i;

function isDisconnectError(error) {
  if (!error) return false;
  const message = `${error.message || ''} ${error.name || ''}`;
  return DISCONNECT_PATTERN.test(message);
}

async function isVerificationPage(page) {
  const title = await page.title();
  const hasCheckbox = (await page.locator('.checkbox > div').count()) > 0;
  const bodyText = await page.locator('body').innerText().catch(() => '');
  return (
    hasCheckbox ||
    title.trim() === '' ||
    /verify you are human/i.test(bodyText)
  );
}

async function passVerification(page) {
  const checkbox = page.locator('.checkbox > div');
  if ((await checkbox.count()) === 0) return false;

  await checkbox.first().click();
  await page.waitForTimeout(1500);

  try {
    await page.waitForFunction(
      () => {
        const box = document.querySelector('.checkbox > div');
        return box?.classList.contains('checked');
      },
      { timeout: 5000 }
    );
  } catch {
    // Some pages redirect immediately after click.
  }

  await page.waitForTimeout(2000);
  return true;
}

async function waitForRealContent(page, timeout = 30000) {
  await page.waitForFunction(
    () => {
      const title = document.title || '';
      const hasSearch = !!document.querySelector('input[placeholder="Search"], input[name="search"]');
      const hasBrandLinks = document.querySelectorAll('a[href*="/en/brand/"], a[href*="/en/model/"]').length > 0;
      const isVerify = !!document.querySelector('.checkbox > div');
      return !isVerify && title.length > 0 && (hasSearch || hasBrandLinks);
    },
    { timeout }
  );
}

async function createBrowserContext(options = {}) {
  const { headless = false } = options;
  const browser = await chromium.launch({
    channel: 'chrome',
    headless,
    args: ['--disable-blink-features=AutomationControlled'],
  });

  const contextOptions = {
    userAgent: USER_AGENT,
    viewport: { width: 1366, height: 768 },
    locale: 'en-US',
  };

  if (fs.existsSync(SESSION_PATH)) {
    contextOptions.storageState = SESSION_PATH;
  }

  const context = await browser.newContext(contextOptions);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  return { browser, context };
}

async function saveSession(context) {
  fs.mkdirSync(path.dirname(SESSION_PATH), { recursive: true });
  await context.storageState({ path: SESSION_PATH });
}

async function gotoWithVerification(page, url, options = {}) {
  const { timeout = 60000, retries = 3 } = options;
  let lastError;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      if (page.isClosed()) {
        throw new Error('Target page has been closed');
      }

      await page.goto(url, { waitUntil: 'domcontentloaded', timeout });

      if (await isVerificationPage(page)) {
        await passVerification(page);
        await page.waitForTimeout(2000);
      }

      if (await isVerificationPage(page)) {
        throw new Error(`Verification not passed for ${url}`);
      }

      await waitForRealContent(page, timeout).catch(() => {});
      return page;
    } catch (error) {
      lastError = error;
      if (isDisconnectError(error)) throw error;
      if (attempt < retries) {
        await page.waitForTimeout(1500 * attempt);
      }
    }
  }

  throw lastError;
}

class BrowserSession {
  constructor(options = {}) {
    this.headless = options.headless ?? false;
    this.browser = null;
    this.context = null;
    this.page = null;
  }

  async connect() {
    await this.close();
    const { browser, context } = await createBrowserContext({ headless: this.headless });
    this.browser = browser;
    this.context = context;
    this.page = await context.newPage();
    await gotoWithVerification(this.page, `${BASE_URL}/`);
    await saveSession(this.context);
    return this.page;
  }

  async reconnect(attempt = 1) {
    const waitMs = Math.min(2000 * attempt, 15000);
    console.warn(`[断连] 浏览器已断开，${waitMs / 1000}s 后重连 (第 ${attempt} 次)...`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return this.connect();
  }

  async ensurePage() {
    if (!this.page || this.page.isClosed()) {
      return this.connect();
    }

    try {
      await this.page.evaluate(() => true);
      return this.page;
    } catch (error) {
      if (isDisconnectError(error)) {
        return this.reconnect();
      }
      throw error;
    }
  }

  async saveSessionState() {
    if (this.context) {
      await saveSession(this.context);
    }
  }

  async close() {
    if (this.browser) {
      await this.browser.close().catch(() => {});
    }
    this.browser = null;
    this.context = null;
    this.page = null;
  }
}

async function withReconnect(session, fn, options = {}) {
  const { maxRetries = 5, label = 'operation' } = options;
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const page = await session.ensurePage();
      return await fn(page);
    } catch (error) {
      lastError = error;
      if (isDisconnectError(error) && attempt < maxRetries) {
        console.warn(`[断连] ${label} 失败 (${attempt}/${maxRetries}): ${error.message}`);
        await session.reconnect(attempt);
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}

module.exports = {
  BASE_URL,
  SESSION_PATH,
  createBrowserContext,
  saveSession,
  gotoWithVerification,
  isVerificationPage,
  passVerification,
  isDisconnectError,
  BrowserSession,
  withReconnect,
};
