const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../public/engine.js');
const { parse, samples } = require('../public/extract.js');
const { predict } = require('../public/model.js');

function review(invoice, buyer = samples.buyer, bank = samples.bank) {
  const terms = parse(invoice, 'invoice');
  const claim = parse(buyer, 'buyer');
  const { basis, clause } = predict(invoice);
  assert.equal(basis, terms.basis);
  assert.match(clause, /discount/i);
  assert.equal(terms.discountPct, claim.discountPct);
  const result = evaluate({ ...terms, ...claim, ...parse(bank, 'bank'), basis });
  assert.equal(result.gap, result.explained + result.amountToQuery + result.unresolved);
  return [basis, result.discountStatus, result.explained, result.amountToQuery, result.unresolved];
}

const sentBy = samples.invoice.replace('received by', 'sent by');

test('only the discount is questionable when the funds arrive late', () => {
  assert.deepEqual(review(samples.invoice), ['received', 'ineligible', 30, 200, 0]);
});

test('same records qualify when dispatch controls', () => {
  assert.deepEqual(review(sentBy), ['sent', 'eligible', 230, 0, 0]);
});

test('missing proof of dispatch leaves the discount open until the record arrives', () => {
  const pending = samples.buyer.replace(/Transfer date:.*/, '');
  assert.deepEqual(review(sentBy, pending), ['sent', 'unknown', 30, 0, 200]);
  assert.deepEqual(review(sentBy, pending + 'Sent: 2026-03-10'), ['sent', 'eligible', 230, 0, 0]);
});

test('ambiguous timing cannot establish a disputed balance', () => {
  const ambiguous = samples.invoice.replace('funds are received by', 'payment is made by');
  assert.deepEqual(review(ambiguous), ['unclear', 'unknown', 30, 0, 200]);
});

test('buyer bears the fee even when the discount qualifies on another invoice', () => {
  assert.deepEqual(
    review(
      'Invoice total: US$4,000\n2.5% discount if funds are credited by 14 May 2026.\nBuyer pays bank fees.',
      'Discount claimed: 2.5%\nTransfer date: 12 May 2026',
      'Net credit: USD 3,875\nFees: USD 25\nCredit date: 14 May 2026',
    ),
    ['received', 'eligible', 100, 25, 0],
  );
});
