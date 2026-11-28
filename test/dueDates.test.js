import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeDueDate, daysBetween, monthsBack, isWeekend } from '../src/services/dueDates.js';

describe('computeDueDate', () => {
  it('keeps the 5th when it is a weekday', () => {
    assert.equal(computeDueDate('2026-11'), '2026-11-05'); // Thursday
  });
  it('moves a Saturday due date to Monday', () => {
    assert.equal(computeDueDate('2026-12'), '2026-12-07'); // Dec 5, 2026 is a Saturday
  });
  it('skips a holiday as well as the weekend', () => {
    const holidays = new Set(['2026-12-07']);
    assert.equal(computeDueDate('2026-12', holidays), '2026-12-08');
  });
  it('accepts a different due day', () => {
    assert.equal(computeDueDate('2026-11', new Set(), 30), '2026-11-30');
  });
});

describe('date helpers', () => {
  it('detects weekends in UTC', () => {
    assert.equal(isWeekend(new Date(Date.UTC(2026, 11, 6))), true);
    assert.equal(isWeekend(new Date(Date.UTC(2026, 11, 7))), false);
  });
  it('counts days between two dates', () => {
    assert.equal(daysBetween('2026-11-05', '2026-12-05'), 30);
    assert.equal(daysBetween('2026-12-05', '2026-11-05'), -30);
  });
  it('lists previous months across a year boundary', () => {
    assert.deepEqual(monthsBack('2027-01', 3), ['2026-11', '2026-12', '2027-01']);
  });
});

describe('Philippine time', () => {
  it('uses the Manila date even when UTC is still on the previous day', async () => {
    const { todayIso, currentMonth } = await import('../src/services/dueDates.js');
    const lateUtc = new Date('2026-11-30T17:30:00Z'); // 1:30 AM on Dec 1 in Manila
    assert.equal(todayIso(lateUtc), '2026-12-01');
    assert.equal(currentMonth(lateUtc), '2026-12');
  });
});
