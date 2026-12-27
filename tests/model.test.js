'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { predict } = require('../public/model.js');

function invoice(line) {
  return [
    'Export invoice INV-204 | Invoice sent: 1 March 2026',
    'Exporter: North Loom',
    'Invoice total: USD 10,000.00',
    'Amount received: USD 9,770.00',
    line,
    'Bank charges: USD 30.00',
    'The seller bears bank charges.',
    'Payment advice sent to accounts.',
  ].join('\n');
}

test('browser and CommonJS expose the same classifier', () => {
  assert.equal(globalThis.ShortfallModel.predict, predict);
});

test('a one-word change in a full invoice changes the advisory and preserves the clause', () => {
  for (const basis of ['sent', 'received']) {
    const clause = 'Payment terms: 2% early payment discount if funds are ' + basis + ' by 10 March 2026.';
    assert.deepEqual(predict(invoice(clause)), { basis, clause });
  }
});

test('sender-based terms and inflections', () => {
  for (const clause of [
    'Deduct 2% if the wire was initiated by 10 March.',
    'A cash discount applies when the buyer remits funds within the first fortnight.',
    'Rebate based on the date payment leaves the payer account (debit date).',
    'EARLY PAYMENT DISCOUNT: FUNDS DISPATCHED BEFORE 8 APRIL.',
    'Send the payment by Thursday to earn a 1.5% discount.',
  ])
    assert.deepEqual(predict(invoice(clause)), { basis: 'sent', clause });
});

test('beneficiary-based conditions and inflections', () => {
  for (const clause of [
    'Payment terms: 2% discount if funds credited by 30 April.',
    'The wire must reach us within five days to earn a rebate.',
    'A 1% discount depends on the date of receipt of funds.',
    'Discount if transfer arrives within 15 days of invoice date.',
    '1.25% if payment reaches the beneficiary before 5 pm.',
  ])
    assert.deepEqual(predict(invoice(clause)), { basis: 'received', clause });
});

test('short discount heading wrapping onto another invoice line', () => {
  const clause = 'Early payment discount 2%\nif funds are received by 10 March 2026.';
  assert.deepEqual(predict(invoice(clause)), { basis: 'received', clause });
});

test('opposing evidence defers to the reviewer', () => {
  const one = 'Discount if funds were sent by Monday.';
  const two = 'Discount if funds were received by Friday.';
  assert.deepEqual(predict(invoice(one + '\n' + two)), { basis: 'unclear', clause: one + '\n' + two });
  for (const clause of [
    'Discount if payment sent by Friday and received by Monday.',
    'The transfer must be initiated and credited today to qualify for this discount.',
    'Discount when funds are sent or received.',
    'Early payment discount not based on date of receipt.',
    'Discount if payment is received by 10 March unless extended.',
  ])
    assert.equal(predict(invoice(clause)).basis, 'unclear', clause);
});

test('vague or out-of-scope condition cannot supply a basis', () => {
  for (const clause of [
    'Discount if funds are paid by 10 March.',
    'Discount for transfer by Friday.',
    'Discount if payment confirmation is sent before Friday.',
    'Early payment discount if invoice is sent by Friday.',
    'Discount of 2% when goods are received.',
    'Early payment discount for prompt settlement.',
    'Discount claimed on payment received.',
    '2% early payment discount.',
    'EARLY PAYMENT DISCOUNT: 2% 10 NET 30',
  ])
    assert.equal(predict(invoice(clause)).basis, 'unclear', clause);
});

test('invoice data without an applicable clause stays inconclusive', () => {
  for (const value of [
    null,
    123,
    '',
    invoice(''),
    invoice('Transfer fee: 3% if funds sent overseas.'),
    'Payment received by 20 March.',
  ]) {
    assert.deepEqual(predict(value), { basis: 'unclear', clause: '' });
  }
});
