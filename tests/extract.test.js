const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, samples } = require('../public/extract.js');

test('fictional invoice, credit advice and buyer note supply the expected data', () => {
  assert.deepEqual(parse(samples.invoice, 'invoice'), {
    invoice: 10000,
    invoiceNo: 'INV-1042',
    buyer: 'Alder & Finch',
    discountPct: 2,
    deadline: '2026-03-10',
    basis: 'received',
    feeBearer: 'seller',
  });
  assert.deepEqual(parse(samples.bank, 'bank'), { fee: 30, credit: 9770, received: '2026-03-12' });
  assert.deepEqual(parse(samples.buyer, 'buyer'), { sent: '2026-03-09', discountPct: 2 });
});
test('alternate labels, short month name, decimal percentage and USD prefix', () => {
  assert.deepEqual(
    parse(
      [
        'INVOICE NO. IN/2026/77',
        'Customer name: Island Trading',
        'Invoice date: 2026-01-07',
        'Grand Total (USD): US$10,000.00',
        'Payment terms: 1.75% if sent by Mar 10, 2026.',
        'All bank fees shall be borne by the buyer.',
      ].join('\n'),
      'invoice',
    ),
    {
      invoice: 10000,
      invoiceNo: 'IN/2026/77',
      buyer: 'Island Trading',
      discountPct: 1.75,
      deadline: '2026-03-10',
      basis: 'sent',
      feeBearer: 'buyer',
    },
  );
});
test('sentence containing both net credit and trailing fees in USD', () => {
  assert.deepEqual(parse('Bank credit USD 9770 on 12 March 2026 after USD 30 fees.', 'bank'), {
    credit: 9770,
    received: '2026-03-12',
    fee: 30,
  });
  assert.deepEqual(parse('Buyer sent USD 9800 on 9 March 2026 and claimed a 2% discount.', 'buyer'), {
    sent: '2026-03-09',
    discountPct: 2,
  });
});
test('handles line breaks, ISO dates, short month name and zero fees', () => {
  assert.deepEqual(parse('Amount credited:\n$5,000.00\nCharges: 0 USD\nCredit date: 2026-05-03', 'bank'), {
    credit: 5000,
    fee: 0,
    received: '2026-05-03',
  });
  assert.deepEqual(parse('Sent: 24-Sep-2026', 'buyer'), { sent: '2026-09-24' });
  assert.deepEqual(parse('Transfer date: 13/02/2026', 'buyer'), { sent: '2026-02-13' });
});
test('no default amount, rate or date when evidence is missing or ambiguous', () => {
  for (const k of ['invoice', 'bank', 'buyer']) assert.deepEqual(parse('', k), {});
  assert.deepEqual(parse('Amount sent: USD 9800.00', 'buyer'), {});
  assert.deepEqual(parse('Buyer: Islet\nDue date: 17 Jan 2027\nTax: 5%', 'invoice'), { buyer: 'Islet' });
  assert.deepEqual(parse('Transfer date: 03/05/2026', 'buyer'), {});
  assert.deepEqual(parse('Credit date: 31 February 2026', 'bank'), {});
  assert.deepEqual(parse('Sent: 2026-01-04\nSent: 2026-01-05', 'buyer'), {});
  assert.deepEqual(parse('Discount of 2% if paid by 2026-04-10', 'invoice'), {
    basis: 'unclear',
    deadline: '2026-04-10',
    discountPct: 2,
  });
  assert.throws(() => parse('test', 'other'), /invoice/);
});
test('does not infer a fee payer from a buyer name or a shared charge', () => {
  assert.deepEqual(parse('Buyer pays bank charges.', 'invoice'), { feeBearer: 'buyer' });
  assert.deepEqual(parse('Bank charges are shared by buyer and seller.', 'invoice'), {});
});
test('omits conflicting figures, non-USD currencies and malformed money', () => {
  assert.deepEqual(parse('Total: 200\nTotal: 300', 'invoice'), {});
  assert.deepEqual(parse('Total: 230.00 EUR', 'invoice'), {});
  assert.deepEqual(parse('Total: INR 25000', 'invoice'), {});
  assert.deepEqual(parse('Net amount: 1000.1212', 'bank'), {});
  assert.deepEqual(parse('Total: 20,50.00', 'invoice'), {});
});
test('distinguishes credit dates, net amount and separately labelled fees', () => {
  assert.deepEqual(parse('Received: 12 March 2026\nCredit amount: 123.45', 'bank'), {
    received: '2026-03-12',
    credit: 123.45,
  });
  assert.deepEqual(parse('Amount credited: USD 5600.00 Bank fees: 40 USD', 'bank'), {
    credit: 5600,
    fee: 40,
  });
  assert.deepEqual(parse('Credit Amount 10 000.00 USD', 'bank'), {});
});
