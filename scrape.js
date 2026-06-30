#!/usr/bin/env node
const path = require('path');
const { scrapePhones, DEFAULT_MIN_YEAR, DEFAULT_MAX_YEAR } = require('./src/scraper');
const { isDisconnectError } = require('./src/browser');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseArgs(argv) {
  const args = {
    headless: false,
    minYear: DEFAULT_MIN_YEAR,
    maxYear: DEFAULT_MAX_YEAR,
    includeUnknownYear: true,
    brandLimit: null,
    deviceLimit: null,
    delayMs: 800,
    brandFilter: null,
    output: path.join(__dirname, 'data', 'phones.json'),
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--headless') args.headless = true;
    else if (arg === '--strict-year') args.includeUnknownYear = false;
    else if (arg === '--min-year') args.minYear = Number(argv[++i]);
    else if (arg === '--max-year') args.maxYear = Number(argv[++i]);
    else if (arg === '--brand-limit') args.brandLimit = Number(argv[++i]);
    else if (arg === '--device-limit') args.deviceLimit = Number(argv[++i]);
    else if (arg === '--delay') args.delayMs = Number(argv[++i]);
    else if (arg === '--brands') args.brandFilter = argv[++i];
    else if (arg === '--output') args.output = argv[++i];
    else if (arg === '--help') args.help = true;
  }

  return args;
}

function printHelp() {
  console.log(`Usage: node scrape.js [options]

Options:
  --headless           Run browser headless (needs saved session in data/session.json)
  --min-year <year>    Minimum release year (default: ${DEFAULT_MIN_YEAR})
  --max-year <year>    Maximum release year (default: ${DEFAULT_MAX_YEAR})
  --strict-year        Skip devices without parseable year when out of range
  --brand-limit <n>    Limit number of brands
  --device-limit <n>   Limit number of saved devices
  --brands <names>     Comma-separated brand name filter, e.g. Samsung,Apple
  --delay <ms>         Delay between device pages (default: 800)
  --output <file>      Output JSON file (default: data/phones.json)
  --help               Show help

Resume:
  Progress is saved to data/progress.json after each device.
  Re-run the same command to continue after disconnect or Ctrl+C.

Examples:
  node scrape.js --brands Samsung,Apple --device-limit 20
  node scrape.js --min-year 2023 --max-year 2026
`);
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    printHelp();
    return;
  }

  console.log(`Scraping phones from ${args.minYear} to ${args.maxYear}`);
  console.log(`Output: ${args.output}`);

  let disconnectAttempts = 0;

  while (true) {
    try {
      const records = await scrapePhones({
        headless: args.headless,
        minYear: args.minYear,
        maxYear: args.maxYear,
        includeUnknownYear: args.includeUnknownYear,
        brandLimit: args.brandLimit,
        deviceLimit: args.deviceLimit,
        delayMs: args.delayMs,
        brandFilter: args.brandFilter,
        outputFile: args.output,
      });

      console.log(`\nDone. Saved ${records.length} phones to ${args.output}`);
      break;
    } catch (error) {
      if (isDisconnectError(error)) {
        disconnectAttempts += 1;
        const waitSec = Math.min(5 * disconnectAttempts, 60);
        console.warn(`\n[断连] 全局中断 (第 ${disconnectAttempts} 次)，${waitSec}s 后自动续爬...`);
        await sleep(waitSec * 1000);
        continue;
      }
      throw error;
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
