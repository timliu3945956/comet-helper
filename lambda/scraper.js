// scraper.js — fetches and parses UTD garage availability.
// Source: https://services.utdallas.edu/transit/garages/_code.php
// (the page that https://services.utdallas.edu/transit/garages/ pulls its numbers from)

const cheerio = require('cheerio');

const SOURCE_URL = 'https://services.utdallas.edu/transit/garages/_code.php';
const CACHE_MS = 60 * 1000; // don't hit UTD's server on every voice request

let cache = { data: null, fetchedAt: 0 };

/**
 * Normalize an "Option" cell to a permit key.
 * "Gold Permit" -> "gold", "Pay-By-Space" -> "paybyspace"
 */
function permitKey(option) {
  const o = option.toLowerCase();
  if (o.includes('gold')) return 'gold';
  if (o.includes('orange')) return 'orange';
  if (o.includes('purple')) return 'purple';
  if (o.includes('pay')) return 'paybyspace';
  return o.replace(/[^a-z]/g, '');
}

/** Work out which garage (PS1, PS3, ...) a table belongs to. */
function garageForTable($, table, index) {
  // 1. A "Check Again" link like _code.php/#ps1, or an element id, inside the table
  const anchor = $(table).find('a[href*="#ps"], [id^="ps"]').first();
  const fromAnchor = (anchor.attr('href') || anchor.attr('id') || '').match(/ps\s*(\d+)/i);
  if (fromAnchor) return `PS${fromAnchor[1]}`;

  // 2. A caption, or the nearest preceding element whose text is just "PS<n>"
  const caption = $(table).find('caption').text().match(/\bPS\s*(\d+)\b/i);
  if (caption) return `PS${caption[1]}`;
  let el = $(table);
  for (let depth = 0; depth < 4 && el.length; depth++) {
    let prev = el.prev();
    while (prev.length) {
      const m = prev.text().trim().match(/^PS\s*(\d+)$/i);
      if (m) return `PS${m[1]}`;
      prev = prev.prev();
    }
    el = el.parent();
  }

  // 3. Fall back to page order
  return ['PS1', 'PS3', 'PS4'][index] || `GARAGE${index + 1}`;
}

/**
 * Parse the _code.php HTML into:
 * {
 *   PS1: { lastChecked: "11:08:58 a.m.", levels: { "5": { gold: 0, orange: 0 }, "2": { paybyspace: 1, purple: 82 } } },
 *   ...
 * }
 */
function parse(html) {
  const $ = cheerio.load(html);
  const garages = {};

  $('table').each((i, table) => {
    const name = garageForTable($, table, i);
    const garage = { lastChecked: null, levels: {} };
    let currentLevel = null;

    $(table).find('tr').each((_, tr) => {
      const cells = $(tr).find('td, th').map((_, c) => $(c).text().replace(/\s+/g, ' ').trim()).get();
      if (!cells.length) return;
      const rowText = cells.join(' ');

      // "Last Checked 11:08:58 a.m. Check Again" row
      const checked = rowText.match(/last checked:?\s*([\d:]+\s*[ap]\.?m\.?)/i);
      if (checked) { garage.lastChecked = checked[1]; return; }

      // Header row
      if (/^level$/i.test(cells[0]) || /available spaces/i.test(rowText) && !/\d/.test(rowText)) return;

      // Data rows: [Level, Option, Spaces], or [Option, Spaces] when Level uses rowspan / is blank
      let level, option, spaces;
      if (cells.length >= 3) {
        [level, option, spaces] = cells;
        if (level) currentLevel = level.replace(/^level\s*/i, '');
      } else if (cells.length === 2) {
        [option, spaces] = cells;
      } else {
        return;
      }

      const count = parseInt(String(spaces).replace(/[^\d]/g, ''), 10);
      if (!currentLevel || !option || Number.isNaN(count)) return;

      garage.levels[currentLevel] = garage.levels[currentLevel] || {};
      garage.levels[currentLevel][permitKey(option)] = count;
    });

    if (Object.keys(garage.levels).length) garages[name] = garage;
  });

  return garages;
}

/** Fetch (with a short in-memory cache that survives warm Lambda invocations). */
async function getAvailability({ force = false } = {}) {
  if (!force && cache.data && Date.now() - cache.fetchedAt < CACHE_MS) return cache.data;

  const res = await fetch(SOURCE_URL, {
    headers: { 'User-Agent': 'CometHelper-AlexaSkill/1.0 (student project)' },
    signal: AbortSignal.timeout(4000), // Alexa gives the skill ~8s total
  });
  if (!res.ok) throw new Error(`UTD parking page returned ${res.status}`);

  const data = parse(await res.text());
  if (!Object.keys(data).length) throw new Error('No garage tables found — the page layout may have changed');

  cache = { data, fetchedAt: Date.now() };
  return data;
}

module.exports = { getAvailability, parse, permitKey, SOURCE_URL };

// `node scraper.js` prints the live data — run this first to confirm the parser matches the real page.
if (require.main === module) {
  getAvailability({ force: true })
    .then((d) => console.log(JSON.stringify(d, null, 2)))
    .catch((e) => { console.error(e.message); process.exit(1); });
}
