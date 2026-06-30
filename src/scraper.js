const fs = require('fs');
const path = require('path');
const {
  gotoWithVerification,
  BASE_URL,
  BrowserSession,
  withReconnect,
  isDisconnectError,
} = require('./browser');
const {
  extractYear,
  isPhoneDevice,
  mapToSchema,
  isWithinYearRange,
} = require('./parser');

const DEFAULT_MIN_YEAR = new Date().getFullYear() - 3;
const DEFAULT_MAX_YEAR = new Date().getFullYear();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function extractSectionSpecs(page) {
  return page.evaluate(() => {
    const sections = {};
    let currentSection = 'General';

    document.querySelectorAll('h2, tr').forEach((element) => {
      if (element.tagName === 'H2') {
        currentSection = element.textContent.trim();
        if (!sections[currentSection]) sections[currentSection] = {};
        return;
      }

      const cells = element.querySelectorAll('td');
      if (cells.length < 2) return;

      const keyNode = cells[0].querySelector('a, strong, b');
      let key = keyNode ? keyNode.textContent.trim() : '';
      if (!key) {
        const clone = cells[0].cloneNode(true);
        clone.querySelectorAll('p').forEach((node) => node.remove());
        key = clone.textContent.trim();
      }
      const value = (cells[1].innerText || cells[1].textContent || '').trim();
      if (!key || !value) return;

      if (!sections[currentSection]) sections[currentSection] = {};
      sections[currentSection][key] = value;
    });

    return sections;
  });
}

async function collectBrandLinks(page) {
  const fromHome = await page
    .$$eval('a[href*="/en/brand/"]', (links) =>
      links
        .map((a) => ({
          name: a.textContent.trim(),
          url: a.href.split('?')[0],
        }))
        .filter((b) => b.name && !b.url.includes('brand-more'))
    )
    .catch(() => []);

  await gotoWithVerification(page, `${BASE_URL}/en/brand-more/1`);
  const fromMore = await page
    .$$eval('a[href*="/en/brand/"]', (links) =>
      links
        .map((a) => ({
          name: a.textContent.trim(),
          url: a.href.split('?')[0],
        }))
        .filter((b) => b.name && !b.url.includes('brand-more'))
    )
    .catch(() => []);

  const map = new Map();
  for (const brand of [...fromHome, ...fromMore]) {
    map.set(brand.url, brand);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function collectDeviceLinksFromBrand(page, brandUrl) {
  const devices = [];
  const seen = new Set();
  let pageNum = 1;
  let stalePages = 0;

  while (pageNum <= 50 && stalePages < 2) {
    const url = pageNum === 1 ? brandUrl : `${brandUrl}/${pageNum}`;
    await gotoWithVerification(page, url);

    const batch = await page.$$eval('a[href*="/en/model/"]', (links) => {
      const localSeen = new Set();
      return links
        .map((a) => ({
          name: a.textContent.trim(),
          url: a.href.split('?')[0],
        }))
        .filter((d) => d.name && !localSeen.has(d.url) && localSeen.add(d.url));
    });

    if (batch.length === 0) {
      stalePages += 1;
      pageNum += 1;
      continue;
    }

    let added = 0;
    for (const device of batch) {
      if (seen.has(device.url)) continue;
      seen.add(device.url);
      devices.push(device);
      added += 1;
    }

    if (added === 0) break;
    pageNum += 1;
    await sleep(400);
  }

  return devices;
}

async function scrapeDevicePage(page, device, brandName, options) {
  const { minYear, maxYear, includeUnknownYear } = options;

  if (!isPhoneDevice(device.name, device.name)) {
    return { skipped: true, reason: 'not-phone' };
  }

  const releaseYear = extractYear(device.name);
  if (!includeUnknownYear && releaseYear != null && !isWithinYearRange(releaseYear, minYear, maxYear)) {
    return { skipped: true, reason: 'year-out-of-range', releaseYear };
  }

  await gotoWithVerification(page, device.url);
  const title = await page.title();
  if (!isPhoneDevice(device.name, title)) {
    return { skipped: true, reason: 'not-phone-title' };
  }

  const rows = await extractSectionSpecs(page);
  const modelId = device.url.split('/').pop();

  const record = mapToSchema(rows, {
    name: device.name,
    brand: brandName,
    url: device.url,
    modelId,
    releaseYear: releaseYear ?? extractYear(device.name),
  });

  if (!includeUnknownYear && record.release_year != null && !isWithinYearRange(record.release_year, minYear, maxYear)) {
    return { skipped: true, reason: 'year-out-of-range-after-parse', releaseYear: record.release_year };
  }

  return { skipped: false, record };
}

function loadProgress(progressFile) {
  if (!fs.existsSync(progressFile)) {
    return {
      completedModels: [],
      records: [],
      stats: { saved: 0, skipped: 0, errors: 0, reconnects: 0 },
      lastBrand: null,
      lastDevice: null,
      updatedAt: null,
    };
  }
  const data = JSON.parse(fs.readFileSync(progressFile, 'utf8'));
  return {
    completedModels: data.completedModels || [],
    records: data.records || [],
    stats: data.stats || { saved: 0, skipped: 0, errors: 0, reconnects: 0 },
    lastBrand: data.lastBrand || null,
    lastDevice: data.lastDevice || null,
    updatedAt: data.updatedAt || null,
  };
}

function saveProgress(progressFile, progress) {
  fs.mkdirSync(path.dirname(progressFile), { recursive: true });
  progress.updatedAt = new Date().toISOString();
  fs.writeFileSync(progressFile, JSON.stringify(progress, null, 2), 'utf8');
}

function saveOutput(outputFile, records) {
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, JSON.stringify(records, null, 2), 'utf8');
}

function markDeviceDone(progress, deviceUrl, result) {
  progress.completedModels = [...new Set([...(progress.completedModels || []), deviceUrl])];
  if (result.skipped) {
    progress.stats.skipped += 1;
  } else {
    progress.records.push(result.record);
    progress.stats.saved += 1;
  }
}

async function scrapePhones(options = {}) {
  const {
    headless = false,
    minYear = DEFAULT_MIN_YEAR,
    maxYear = DEFAULT_MAX_YEAR,
    includeUnknownYear = true,
    brandLimit = null,
    deviceLimit = null,
    delayMs = 800,
    maxReconnectRetries = 8,
    outputFile = path.join(__dirname, '..', 'data', 'phones.json'),
    progressFile = path.join(__dirname, '..', 'data', 'progress.json'),
    brandFilter = null,
  } = options;

  const progress = loadProgress(progressFile);
  const completed = new Set(progress.completedModels || []);

  if (completed.size > 0) {
    console.log(`[续爬] 从进度恢复，已完成 ${completed.size} 台，已有 ${progress.records.length} 条记录`);
    if (progress.lastBrand) {
      console.log(`[续爬] 上次位置: ${progress.lastBrand} / ${progress.lastDevice || '-'}`);
    }
  }

  const session = new BrowserSession({ headless });

  try {
    let brands = await withReconnect(
      session,
      async (page) => {
        await gotoWithVerification(page, `${BASE_URL}/`);
        await session.saveSessionState();
        return collectBrandLinks(page);
      },
      { maxRetries: maxReconnectRetries, label: 'collect brands' }
    );

    if (brandFilter) {
      const filters = brandFilter.split(',').map((s) => s.trim().toLowerCase());
      brands = brands.filter((b) => filters.some((f) => b.name.toLowerCase().includes(f)));
    }
    if (brandLimit) brands = brands.slice(0, brandLimit);

    console.log(`Found ${brands.length} brands`);

    let deviceCount = progress.records.length;

    for (const brand of brands) {
      console.log(`\nBrand: ${brand.name}`);
      progress.lastBrand = brand.name;

      const devices = await withReconnect(
        session,
        (page) => collectDeviceLinksFromBrand(page, brand.url),
        { maxRetries: maxReconnectRetries, label: `list devices ${brand.name}` }
      );
      console.log(`  Devices listed: ${devices.length}`);

      for (const device of devices) {
        if (deviceLimit && deviceCount >= deviceLimit) break;
        if (completed.has(device.url)) continue;

        progress.lastDevice = device.name;
        saveProgress(progressFile, { ...progress, completedModels: [...completed] });

        try {
          const result = await withReconnect(
            session,
            (page) =>
              scrapeDevicePage(page, device, brand.name, {
                minYear,
                maxYear,
                includeUnknownYear,
              }),
            { maxRetries: maxReconnectRetries, label: device.name }
          );

          if (result.skipped) {
            console.log(`  skip ${device.name} (${result.reason}${result.releaseYear ? `, ${result.releaseYear}` : ''})`);
          } else {
            deviceCount += 1;
            console.log(`  saved ${result.record.name} (${deviceCount})`);
          }

          markDeviceDone(progress, device.url, result);
          completed.add(device.url);
          progress.completedModels = [...completed];
          saveProgress(progressFile, progress);
          saveOutput(outputFile, progress.records);
          await session.saveSessionState();
        } catch (error) {
          progress.stats.errors += 1;
          saveProgress(progressFile, { ...progress, completedModels: [...completed] });

          if (isDisconnectError(error)) {
            progress.stats.reconnects += 1;
            console.error(`  [断连] ${device.name}: ${error.message}，下次运行将从此机型继续`);
            throw error;
          }

          console.error(`  error ${device.name}: ${error.message}`);
        }

        await sleep(delayMs);
      }

      if (deviceLimit && deviceCount >= deviceLimit) break;
    }

    return progress.records;
  } catch (error) {
    saveProgress(progressFile, {
      ...progress,
      records: progress.records,
      completedModels: [...completed],
    });
    saveOutput(outputFile, progress.records);

    if (isDisconnectError(error)) {
      console.error('\n[断连] 爬取中断，进度已保存。重新运行 node scrape.js 即可继续。');
    }
    throw error;
  } finally {
    await session.close();
  }
}

module.exports = {
  scrapePhones,
  collectBrandLinks,
  collectDeviceLinksFromBrand,
  loadProgress,
  DEFAULT_MIN_YEAR,
  DEFAULT_MAX_YEAR,
};
