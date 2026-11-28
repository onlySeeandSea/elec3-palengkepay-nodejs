import crypto from 'node:crypto';
import { daysBetween, todayIso } from './dueDates.js';

// Business rules for stall rent (pure functions, easy to unit test).
// - A bill is "paid" when payments cover the rent.
// - Late bills get a penalty: PENALTY_RATE_PER_MONTH of the unpaid rent for every
//   started 30-day period after the due date, capped at 12 periods.

export const MAX_PENALTY_PERIODS = 12;

export const roundPeso = (value) => Math.round(value * 100) / 100;

export const latePeriods = (dueDate, asOf) => {
  const days = daysBetween(dueDate, asOf);
  if (days <= 0) return 0;
  return Math.min(Math.ceil(days / 30), MAX_PENALTY_PERIODS);
};

export const computePenalty = (unpaid, dueDate, asOf, ratePerMonth) => {
  if (unpaid <= 0) return 0;
  if (ratePerMonth < 0) throw new RangeError('Penalty rate cannot be negative');
  return roundPeso(unpaid * ratePerMonth * latePeriods(dueDate, asOf));
};

export const summarizeBill = (bill, payments, asOf, ratePerMonth) => {
  const paid = roundPeso(payments.reduce((sum, p) => sum + p.amount, 0));
  const unpaid = roundPeso(Math.max(bill.amount - paid, 0));
  const penalty = computePenalty(unpaid, bill.due_date, asOf, ratePerMonth);
  let status = 'unpaid';
  if (unpaid === 0) status = 'paid';
  else if (paid > 0) status = 'partial';
  if (status !== 'paid' && daysBetween(bill.due_date, asOf) > 0) status = status === 'partial' ? 'partial-overdue' : 'overdue';
  return {
    id: bill.id,
    billingMonth: bill.billing_month,
    dueDate: bill.due_date,
    amount: bill.amount,
    paid,
    unpaid,
    penalty,
    totalDue: roundPeso(unpaid + penalty),
    status,
  };
};

export const totals = (summaries) => summaries.reduce((acc, s) => ({
  amount: roundPeso(acc.amount + s.amount),
  paid: roundPeso(acc.paid + s.paid),
  unpaid: roundPeso(acc.unpaid + s.unpaid),
  penalty: roundPeso(acc.penalty + s.penalty),
  totalDue: roundPeso(acc.totalDue + s.totalDue),
}), { amount: 0, paid: 0, unpaid: 0, penalty: 0, totalDue: 0 });

// The amount a collector may accept: no overpayment beyond rent + penalty.
export const validatePaymentAmount = (amount, summary) => {
  if (!(amount > 0)) throw new RangeError('Payment must be greater than 0');
  if (summary.status === 'paid') throw new RangeError('This bill is already fully paid');
  if (amount > summary.totalDue) {
    throw new RangeError(`Payment cannot exceed the amount due (${formatPeso(summary.totalDue)})`);
  }
  return true;
};

// Receipt numbers look like OR-20261205-7F3A9C
// The date part uses Philippine time, so a 7 AM payment is not stamped with yesterday's UTC date.
export const generateReceiptNo = (date = new Date()) => {
  const stamp = todayIso(date).replaceAll('-', '');
  return `OR-${stamp}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
};

export const formatPeso = (value) => `₱${Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
