import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validate, rules, normalizePhone } from '../src/services/validation.js';
import { HttpError } from '../src/lib/router.js';

describe('validate', () => {
  const schema = {
    email: [rules.required('Email'), rules.email],
    password: [rules.required('Password'), rules.password],
  };

  it('returns the body when every rule passes', () => {
    const body = { email: 'vendor01@palengkepay.test', password: 'Palengke@2026' };
    assert.equal(validate(body, schema), body);
  });

  it('throws a 400 HttpError that lists each bad field', () => {
    try {
      validate({ email: 'not-an-email', password: 'short' }, schema);
      assert.fail('should have thrown');
    } catch (err) {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      assert.deepEqual(Object.keys(err.details).sort(), ['email', 'password']);
    }
  });

  it('reports only the first failing rule per field', () => {
    assert.throws(() => validate({}, schema), (err) => err.details.email === 'Email is required');
  });
});

describe('rules', () => {
  it('accepts PH mobile numbers in both formats', () => {
    assert.equal(rules.phone('09171234567'), null);
    assert.equal(rules.phone('+639171234567'), null);
    assert.match(rules.phone('12345'), /PH mobile/);
  });
  it('requires letters and digits in passwords', () => {
    assert.match(rules.password('abcdefgh'), /letters and numbers/);
  });
  it('checks month, date, positive numbers and choices', () => {
    assert.equal(rules.month('2026-12'), null);
    assert.ok(rules.month('2026-13'));
    assert.ok(rules.date('Start')('12/01/2026'));
    assert.ok(rules.positive('Amount')(-5));
    assert.ok(rules.oneOf('Method', ['cash', 'gcash'])('card'));
  });
});

describe('normalizePhone', () => {
  it('stores +63 numbers in the local 09 format', () => {
    assert.equal(normalizePhone('+63 917 123 4567'), '09171234567');
    assert.equal(normalizePhone(''), null);
  });
});
