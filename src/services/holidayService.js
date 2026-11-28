import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FALLBACK_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ph-holidays-fallback.json');
const CACHE_MS = 12 * 60 * 60 * 1000;

// fs.readFile with a callback, wrapped in a Promise.
const readJson = (file) => new Promise((resolve, reject) => {
  fs.readFile(file, 'utf8', (err, text) => {
    if (err) return reject(err);
    try {
      return resolve(JSON.parse(text));
    } catch (parseErr) {
      return reject(parseErr);
    }
  });
});

const lastMondayOfAugust = (year) => {
  const d = new Date(Date.UTC(year, 7, 31));
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

export const fallbackHolidays = async (year) => {
  const data = await readJson(FALLBACK_FILE);
  const list = data.fixed.map((h) => ({ date: `${year}-${h.monthDay}`, name: h.name }));
  list.push({ date: lastMondayOfAugust(year), name: data.lastMondayOfAugust });
  return list.sort((a, b) => a.date.localeCompare(b.date));
};

// External API integration: Nager.Date public holidays for the Philippines.
// fetchImpl is injectable so unit tests can replace the network call with a mock.
export const createHolidayService = ({ baseUrl, countryCode = 'PH', fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) => {
  const cache = new Map(); // year -> { at, data, source }
  let lastSource = 'none';

  const fromApi = (year) => fetchImpl(`${baseUrl}/${year}/${countryCode}`, { signal: AbortSignal.timeout(timeoutMs) })
    .then((res) => {
      if (!res.ok) throw new Error(`Holiday API returned HTTP ${res.status}`);
      return res.json();
    })
    .then((rows) => {
      if (!Array.isArray(rows)) throw new Error('Holiday API returned an unexpected format');
      return rows.map((h) => ({ date: h.date, name: h.localName || h.name }));
    });

  const getHolidays = (year) => {
    const hit = cache.get(year);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      return Promise.resolve({ year, source: hit.source, holidays: hit.data });
    }
    let source = 'api';
    return fromApi(year)
      .catch((err) => {
        source = 'fallback';
        console.warn(`[holidays] ${err.message}. Using the built-in fixed-date list.`);
        return fallbackHolidays(year);
      })
      .then((data) => {
        cache.set(year, { at: Date.now(), data, source });
        return { year, source, holidays: data };
      })
      .finally(() => {
        lastSource = source;
      });
  };

  const holidaySet = async (year) => new Set((await getHolidays(year)).holidays.map((h) => h.date));

  return { getHolidays, holidaySet, lastSource: () => lastSource, clearCache: () => cache.clear() };
};
