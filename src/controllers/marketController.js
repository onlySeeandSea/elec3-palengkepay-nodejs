import { HttpError } from '../lib/router.js';
import { sendJson, sendNoContent } from '../lib/http.js';
import { validate, rules, SECTIONS, METHODS } from '../services/validation.js';
import * as market from '../services/marketService.js';
import { currentMonth } from '../services/dueDates.js';

const STALL_STATUSES = ['available', 'occupied', 'maintenance'];

export const marketController = ({ db, holidays, audit, settings, today }) => {
  const asOf = () => today();
  const rate = settings.penaltyRatePerMonth;
  const id = (req) => {
    validate(req.params, { id: [rules.integer('ID')] });
    return Number(req.params.id);
  };

  return {
    /* Stalls */
    listStalls: (req, res) => sendJson(res, 200, { stalls: market.listStalls(db, req.query) }),
    getStall: (req, res) => sendJson(res, 200, { stall: market.getStall(db, id(req)) }),

    createStall: (req, res) => {
      const body = validate(req.body, {
        code: [rules.required('Stall code'), rules.text('Stall code', 2, 20)],
        section: [rules.required('Section'), rules.oneOf('Section', SECTIONS)],
        sizeSqm: [rules.required('Size'), rules.positive('Size', 200)],
        monthlyRate: [rules.required('Monthly rate'), rules.positive('Monthly rate', 100000)],
      });
      const stall = market.createStall(db, body);
      audit.emit('stall:changed', { action: 'create', id: stall.id, by: req.user.id });
      sendJson(res, 201, { stall });
    },

    updateStall: (req, res) => {
      const schema = {};
      if (req.body.code !== undefined) schema.code = [rules.text('Stall code', 2, 20)];
      if (req.body.section !== undefined) schema.section = [rules.oneOf('Section', SECTIONS)];
      if (req.body.sizeSqm !== undefined) schema.sizeSqm = [rules.positive('Size', 200)];
      if (req.body.monthlyRate !== undefined) schema.monthlyRate = [rules.positive('Monthly rate', 100000)];
      if (req.body.status !== undefined) schema.status = [rules.oneOf('Status', STALL_STATUSES)];
      validate(req.body, schema);
      const stall = market.updateStall(db, id(req), req.body);
      audit.emit('stall:changed', { action: 'update', id: stall.id, by: req.user.id });
      sendJson(res, 200, { stall });
    },

    deleteStall: (req, res) => {
      const stallId = id(req);
      market.deleteStall(db, stallId);
      audit.emit('stall:changed', { action: 'delete', id: stallId, by: req.user.id });
      sendNoContent(res);
    },

    /* Leases */
    listLeases: (req, res) => sendJson(res, 200, { leases: market.listLeases(db, req.query) }),

    createLease: (req, res) => {
      const body = validate(req.body, {
        stallId: [rules.required('Stall'), rules.integer('Stall')],
        vendorId: [rules.required('Vendor'), rules.integer('Vendor')],
        startDate: [rules.required('Start date'), rules.date('Start date')],
      });
      const lease = market.createLease(db, { stallId: Number(body.stallId), vendorId: Number(body.vendorId), startDate: body.startDate });
      audit.emit('lease:changed', { action: 'create', id: lease.id, by: req.user.id });
      sendJson(res, 201, { lease });
    },

    endLease: (req, res) => {
      const endDate = req.body.endDate || asOf();
      validate({ endDate }, { endDate: [rules.date('End date')] });
      const lease = market.endLease(db, id(req), endDate);
      audit.emit('lease:changed', { action: 'end', id: lease.id, by: req.user.id });
      sendJson(res, 200, { lease });
    },

    /* Bills */
    generateBills: async (req, res) => {
      const { month } = validate(req.body, { month: [rules.required('Billing month'), rules.month] });
      const holidaySet = await holidays.holidaySet(Number(month.slice(0, 4)));
      const result = market.generateBills(db, month, holidaySet, settings.dueDay);
      audit.emit('bills:generated', { ...result, by: req.user.id });
      sendJson(res, 201, { ...result, holidaySource: holidays.lastSource() });
    },

    listBills: (req, res) => {
      if (req.query.month) validate(req.query, { month: [rules.month] });
      sendJson(res, 200, { asOf: asOf(), bills: market.listBills(db, req.query, asOf(), rate) });
    },

    getBill: (req, res) => {
      const bill = market.getBill(db, id(req), asOf(), rate);
      if (req.user.role === 'vendor' && bill.vendorId !== req.user.id) throw new HttpError(403, 'You can only view your own bills');
      sendJson(res, 200, { bill });
    },

    /* Payments */
    recordPayment: (req, res) => {
      const body = validate(req.body, {
        billId: [rules.required('Bill'), rules.integer('Bill')],
        amount: [rules.required('Amount'), rules.positive('Amount', 100000)],
        method: [rules.required('Payment method'), rules.oneOf('Payment method', METHODS)],
      });
      const receipt = market.recordPayment(db, { ...body, billId: Number(body.billId), collectorId: req.user.id }, asOf(), rate);
      audit.emit('payment:recorded', { receiptNo: receipt.receiptNo, billId: body.billId, amount: receipt.amount, by: req.user.id });
      sendJson(res, 201, { receipt });
    },

    listPayments: (req, res) => {
      const filter = { limit: req.query.limit };
      if (req.query.mine === '1') filter.collectorId = req.user.id;
      sendJson(res, 200, { payments: market.listPayments(db, filter) });
    },

    /* Vendors */
    myStatement: (req, res) => sendJson(res, 200, { asOf: asOf(), ...market.vendorStatement(db, req.user.id, asOf(), rate) }),
    vendorStatement: (req, res) => sendJson(res, 200, { asOf: asOf(), ...market.vendorStatement(db, id(req), asOf(), rate) }),

    /* Reports and external data */
    stats: (req, res) => {
      const month = req.query.month || currentMonth();
      validate({ month }, { month: [rules.month] });
      sendJson(res, 200, { asOf: asOf(), ...market.marketStats(db, month, asOf(), rate) });
    },

    holidays: async (req, res) => {
      const year = Number(req.params.year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, 'Year must be between 2000 and 2100');
      sendJson(res, 200, await holidays.getHolidays(year));
    },
  };
};
