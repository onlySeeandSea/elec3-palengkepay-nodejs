import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHolidayService, fallbackHolidays } from '../src/services/holidayService.js';

const okResponse = (rows) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(rows) });

describe('holiday service (external API)', () => {
  let warn;
  beforeEach(() => {
    warn = mock.method(console, 'warn', () => {});
  });

  it('uses the API result when the request works', async () => {
    const fetchImpl = mock.fn(() => okResponse([{ date: '2026-12-08', localName: 'Feast of the Immaculate Conception', name: 'x' }]));
    const service = createHolidayService({ baseUrl: 'https://example.test/api', fetchImpl });
    const result = await service.getHolidays(2026);
    assert.equal(result.source, 'api');
    assert.equal(result.holidays[0].name, 'Feast of the Immaculate Conception');
    assert.equal(fetchImpl.mock.calls[0].arguments[0], 'https://example.test/api/2026/PH');
    assert.equal(service.lastSource(), 'api');
  });

  it('caches results so the API is called once per year', async () => {
    const fetchImpl = mock.fn(() => okResponse([]));
    const service = createHolidayService({ baseUrl: 'https://example.test', fetchImpl });
    await service.getHolidays(2026);
    await service.getHolidays(2026);
    assert.equal(fetchImpl.mock.callCount(), 1);
    service.clearCache();
    await service.getHolidays(2026);
    assert.equal(fetchImpl.mock.callCount(), 2);
  });

  it('falls back to the built-in list when the network fails', async () => {
    const service = createHolidayService({ baseUrl: 'https://example.test', fetchImpl: () => Promise.reject(new Error('offline')) });
    const result = await service.getHolidays(2026);
    assert.equal(result.source, 'fallback');
    assert.ok(result.holidays.some((h) => h.date === '2026-12-30' && h.name === 'Rizal Day'));
    assert.equal(warn.mock.callCount(), 1);
  });

  it('falls back on an HTTP error status', async () => {
    const service = createHolidayService({ baseUrl: 'https://example.test', fetchImpl: () => Promise.resolve({ ok: false, status: 503 }) });
    assert.equal((await service.getHolidays(2026)).source, 'fallback');
  });

  it('returns a Set of dates for due-date checks', async () => {
    const service = createHolidayService({ baseUrl: 'https://example.test', fetchImpl: () => okResponse([{ date: '2026-12-25', name: 'Christmas Day' }]) });
    const set = await service.holidaySet(2026);
    assert.ok(set.has('2026-12-25'));
  });
});

describe('fallbackHolidays', () => {
  it('computes National Heroes Day (last Monday of August)', async () => {
    const list = await fallbackHolidays(2026);
    assert.ok(list.some((h) => h.date === '2026-08-31' && h.name === 'National Heroes Day'));
  });
});
