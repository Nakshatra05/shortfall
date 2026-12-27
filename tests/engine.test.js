'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../public/engine.js');
const sample = Object.freeze({
  invoice: 10000,
  credit: 9770,
  fee: 30,
  feeBearer: 'seller',
  discountPct: 2,
  basis: 'sent',
  deadline: '2026-03-10',
  sent: '2026-03-09',
  received: '2026-03-12',
});
const run = (changes) => evaluate({ ...sample, ...changes });
const cents = (n) => Math.round(n * 100);

test('browser global and CommonJS both expose evaluate', () => {
  assert.equal(globalThis.ShortfallEngine.evaluate, evaluate);
});

test('sent by deadline qualifies despite later credit', () => {
  const result = evaluate(sample);
  assert.match(result.reason, /9 Mar 2026, before/);
  assert.deepEqual(result, {
    gap: 230,
    allowedFee: 30,
    discount: 200,
    discountStatus: 'eligible',
    explained: 230,
    unresolved: 0,
    amountToQuery: 0,
    reason: result.reason,
  });
});

test('changing only the clause changes the amount to question', () => {
  const result = run({ basis: 'received' });
  assert.equal(result.amountToQuery, 200);
  assert.equal(result.explained, 30);
  assert.equal(result.unresolved, 0);
  assert.equal(result.discountStatus, 'ineligible');
  assert.match(result.reason, /12 Mar 2026, after/);
});

test('the last day counts, regardless of timezone', () => {
  assert.equal(run({ sent: sample.deadline }).discountStatus, 'eligible');
  assert.equal(run({ received: sample.deadline, basis: 'received' }).discountStatus, 'eligible');
});

test('the relevant date, condition or deadline must be present before rejecting a discount', () => {
  for (const changes of [
    { sent: '' },
    { basis: 'received', received: '' },
    { basis: 'unclear' },
    { deadline: '' },
  ]) {
    const result = run(changes);
    assert.equal(result.discountStatus, 'unknown');
    assert.equal(result.explained, 30);
    assert.equal(result.amountToQuery, 0);
    assert.equal(result.unresolved, 200);
  }
  assert.equal(run({ basis: 'received', sent: '' }).discountStatus, 'ineligible');
});

test('buyer-borne fee, unknown discount and residual are handled independently', () => {
  const result = run({ feeBearer: 'buyer', sent: '', credit: 9700 });
  assert.equal(result.allowedFee, 0);
  assert.equal(result.amountToQuery, 30);
  assert.equal(result.unresolved, 270);
  assert.equal(result.explained, 0);
  assert.equal(run({ feeBearer: 'buyer', basis: 'received' }).amountToQuery, 230);
});

test('precise decimal strings round half a cent up', () => {
  const result = run({ invoice: '100.50', credit: '99.49', fee: '0', discountPct: '1' });
  assert.equal(result.discount, 1.01);
  assert.equal(result.unresolved, 0);
  assert.equal(result.explained, 1.01);
  assert.equal(run({ invoice: '100.49', credit: '99.49', fee: '0', discountPct: '1' }).discount, 1);
});

test('a fully paid invoice needs no discount evidence', () => {
  const result = run({ credit: 10000, fee: 0, discountPct: 0, sent: '' });
  assert.equal(result.amountToQuery, 0);
  assert.equal(result.unresolved, 0);
  assert.equal(result.gap, 0);
  assert.match(result.reason, /No discount/);
});

test('mismatched amounts, impossible dates and invalid inputs fail clearly', () => {
  for (const [data, pattern] of [
    [{ invoice: 0 }, /greater than zero/],
    [{ invoice: '' }, /invoice amount/],
    [{ credit: 9800 }, /exceed the payment gap/],
    [{ credit: 10001 }, /exceeds the invoice/],
    [{ credit: NaN }, /amount received/],
    [{ fee: -1 }, /bank fee/],
    [{ fee: 1.234 }, /decimal places/],
    [{ feeBearer: 'both' }, /bank fees/],
    [{ discountPct: 101 }, /100%/],
    [{ basis: 'created' }, /discount condition/],
    [{ sent: '2026-02-29' }, /valid transfer date/],
    [{ sent: '2026-03-15' }, /after the credit date/],
  ])
    assert.throws(() => run(data), pattern);
});

test('every cent goes to a single category for varied fee and evidence cases', () => {
  for (const basis of ['sent', 'received', 'unclear']) {
    for (const sent of ['', '2026-03-10', '2026-03-11']) {
      for (const feeBearer of ['buyer', 'seller']) {
        for (const fee of [0, 0.01, 3.64, 30.9]) {
          const r = run({ basis, sent, feeBearer, fee, credit: 9711.25, discountPct: 2.0456 });
          assert.equal(cents(r.explained) + cents(r.unresolved) + cents(r.amountToQuery), cents(r.gap));
        }
      }
    }
  }
});
