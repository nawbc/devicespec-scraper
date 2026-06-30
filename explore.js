const { createBrowserContext, saveSession, gotoWithVerification, BASE_URL } = require('./src/browser');

(async () => {
  const { browser, context } = await createBrowserContext({ headless: false });
  const page = await context.newPage();

  try {
    await gotoWithVerification(page, `${BASE_URL}/`);
    console.log('Title:', await page.title());

    await gotoWithVerification(page, `${BASE_URL}/en/brand/cefa26`);
    console.log('Brand title:', await page.title());

    const devices = await page.$$eval('a[href*="/en/model/"]', (links) =>
      links.slice(0, 8).map((a) => ({ name: a.textContent.trim(), href: a.href }))
    );
    console.log('Sample devices:', JSON.stringify(devices, null, 2));

    if (devices.length === 0) {
      const html = await page.content();
      console.log('No devices found. HTML snippet:', html.slice(0, 1500));
      return;
    }

    await gotoWithVerification(page, devices[0].href);
    console.log('Device title:', await page.title());

    const pageInfo = await page.evaluate(() => {
      const specs = {};
      const categories = {};

      document.querySelectorAll('h2, h3').forEach((heading) => {
        const category = heading.textContent.trim();
        let el = heading.nextElementSibling;
        while (el && !/^H[23]$/.test(el.tagName)) {
          el.querySelectorAll('tr').forEach((row) => {
            const cells = row.querySelectorAll('td');
            if (cells.length >= 2) {
              const key = cells[0].textContent.trim();
              const val = cells[1].textContent.trim();
              if (key && val) {
                specs[key] = val;
                if (!categories[category]) categories[category] = {};
                categories[category][key] = val;
              }
            }
          });
          el = el.nextElementSibling;
        }
      });

      document.querySelectorAll('tr').forEach((row) => {
        const cells = row.querySelectorAll('td');
        if (cells.length >= 2) {
          const key = cells[0].textContent.trim();
          const val = cells[1].textContent.trim();
          if (key && val) specs[key] = val;
        }
      });

      const dateKeys = Object.keys(specs).filter((k) =>
        /date|announc|release|year/i.test(k)
      );

      return {
        specCount: Object.keys(specs).length,
        categories: Object.keys(categories),
        dateKeys: dateKeys.map((k) => [k, specs[k]]),
        sampleSpecs: Object.fromEntries(Object.entries(specs).slice(0, 40)),
        categoriesDetail: categories,
      };
    });

    console.log('Categories:', pageInfo.categories);
    console.log('Date keys:', pageInfo.dateKeys);
    console.log('Sample specs:', JSON.stringify(pageInfo.sampleSpecs, null, 2));

    await saveSession(context);
    console.log('Session saved.');
  } finally {
    await browser.close();
  }
})();
