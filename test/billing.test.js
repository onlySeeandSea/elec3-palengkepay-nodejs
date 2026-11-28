import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  latePeriods, computePenalty, summarizeBill, totals, validatePaymentAmount, generateReceiptNo, formatPeso, MAX_PENALTY_PERIODS,
} from '../src/services/billing.js';

const bill = { id: 1, billing_month: '2026-11', amount: 3000, due_date: '2026-11-05' };

describe('latePeriods', () => {
  it('is 0 on or before the due date', () => {
    assert.equal(latePeriods('2026-11-05', '2026-11-01'), 0);
    assert.equal(latePeriods('2026-11-05', '2026-11-05'), 0);
  });
  it('counts every started 30-day period', () => {
    assert.equal(latePeriods('2026-11-05', '2026-11-06'), 1);
    assert.equal(latePeriods('2026-11-05', '2026-12-05'), 1);
    assert.equal(latePeriods('2026-11-05', '2026-12-06'), 2);
  });
  it('stops at the cap', () => {
    assert.equal(latePeriods('2020-01-05', '2026-01-05'), MAX_PENALTY_PERIODS);
  });
});

describe('computePenalty', () => {
  it('charges 2% of the unpaid rent per late period', () => {
    assert.equal(computePenalty(3000, '2026-11-05', '2026-12-06', 0.02), 120);
  });
  it('is 0 when nothing is unpaid', () => {
    assert.equal(computePenalty(0, '2026-01-05', '2026-12-06', 0.02), 0);
  });
  it('rejects a negative rate', () => {
    assert.throws(() => computePenalty(100, '2026-01-05', '2026-12-06', -0.1), RangeError);
  });
});

describe('summarizeBill', () => {
  it('marks a fully paid bill as paid with no penalty', () => {
    const s = summarizeBill(bill, [{ amount: 3000 }], '2027-01-01', 0.02);
    assert.equal(s.status, 'paid');
    assert.equal(s.totalDue, 0);
  });
  it('marks a half-paid bill before the due date as partial', () => {
    const s = summarizeBill(bill, [{ amount: 1500 }], '2026-11-02', 0.02);
    assert.deepEqual([s.status, s.unpaid, s.penalty], ['partial', 1500, 0]);
  });
  it('marks an unpaid late bill as overdue and adds the penalty', () => {
    const s = summarizeBill(bill, [], '2026-11-20', 0.02);
    assert.deepEqual([s.status, s.penalty, s.totalDue], ['overdue', 60, 3060]);
  });
  it('uses partial-overdue for late partial payments', () => {
    assert.equal(summarizeBill(bill, [{ amount: 1000 }], '2026-11-20', 0.02).status, 'partial-overdue');
  });
});

describe('totals', () => {
  it('adds every money column', () => {
    const a = summarizeBill(bill, [], '2026-11-20', 0.02);
    const b = summarizeBill({ ...bill, id: 2 }, [{ amount: 3000 }], '2026-11-20', 0.02);
    assert.deepEqual(totals([a, b]), { amount: 6000, paid: 3000, unpaid: 3000, penalty: 60, totalDue: 3060 });
  });
  it('returns zeros for an empty list', () => {
    assert.equal(totals([]).totalDue, 0);
  });
});

describe('validatePaymentAmount', () => {
  const open = summarizeBill(bill, [], '2026-11-20', 0.02);
  it('accepts an amount up to the total due', () => {
    assert.equal(validatePaymentAmount(3060, open), true);
  });
  it('rejects zero, overpayment and paying a paid bill', () => {
    assert.throws(() => validatePaymentAmount(0, open), /greater than 0/);
    assert.throws(() => validatePaymentAmount(5000, open), /cannot exceed/);
    const paid = summarizeBill(bill, [{ amount: 3000 }], '2026-11-20', 0.02);
    assert.throws(() => validatePaymentAmount(10, paid), /already fully paid/);
  });
});

describe('receipts and formatting', () => {
  it('builds OR numbers from the date', () => {
    assert.match(generateReceiptNo(new Date('2026-12-09T03:00:00Z')), /^OR-20261209-[0-9A-F]{6}$/);
  });
  it('formats pesos', () => {
    assert.equal(formatPeso(3500), '₱3,500.00');
  });
});
