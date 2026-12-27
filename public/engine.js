(function (root) {
  'use strict';

  // Read decimal fields as integers so half-cent boundaries do not depend on floating point.
  function units(input, name, places) {
    const value = typeof input === 'number' || typeof input === 'string' ? String(input).trim() : '';
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) {
      throw new Error('Enter a non-negative number for ' + name + '.');
    }
    const [whole, fraction = ''] = value.split('.');
    if (fraction.length > places && /[1-9]/.test(fraction.slice(places))) {
      throw new Error('Use at most ' + places + ' decimal places for ' + name + '.');
    }
    const integer = BigInt(whole + fraction.slice(0, places).padEnd(places, '0'));
    if (integer > 4503599627370495n) throw new Error('The value for ' + name + ' is too large.');
    return integer;
  }

  function checkDate(value, label) {
    if (value == null || value === '') return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const parsed = new Date(value + 'T00:00:00Z');
      if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) return value;
    }
    throw new Error('Enter a valid ' + label + ' in YYYY-MM-DD format.');
  }

  function dateLabel(iso) {
    return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }

  function evaluate(data) {
    const invoice = units(data.invoice, 'invoice amount', 2);
    const credit = units(data.credit, 'amount received', 2);
    const fee = units(data.fee, 'bank fee', 2);
    const rate = units(data.discountPct, 'discount percentage', 6);
    if (invoice === 0n) throw new Error('Invoice amount must be greater than zero.');
    if (credit > invoice) throw new Error('Amount received exceeds the invoice. Check the payment amount.');
    if (rate > 100000000n) throw new Error('The discount cannot exceed 100%.');
    if (!['seller', 'buyer'].includes(data.feeBearer)) throw new Error('Choose who covers bank fees.');
    if (!['sent', 'received', 'unclear'].includes(data.basis))
      throw new Error('Choose a discount condition.');

    const gap = invoice - credit;
    // The claimed percentage is based on the full invoice. Round half up once to cents.
    const discount = (invoice * rate + 50000000n) / 100000000n;
    const residual = gap - fee - discount;
    if (residual < 0n) {
      throw new Error('The bank fee and claimed discount exceed the payment gap. Check the amounts.');
    }

    const deadline = checkDate(data.deadline, 'discount deadline');
    const sent = checkDate(data.sent, 'transfer date');
    const received = checkDate(data.received, 'credit date');
    if (sent && received && sent > received) {
      throw new Error('The transfer date falls after the credit date. Check both dates.');
    }

    let discountStatus = 'unknown';
    let reason;
    const date = data.basis === 'sent' ? sent : received;
    if (discount === 0n) {
      discountStatus = 'eligible';
      reason = 'No discount was deducted.';
    } else if (data.basis === 'unclear') {
      reason = 'Confirm whether the discount depends on the transfer date or the credit date.';
    } else if (!deadline) {
      reason = 'Confirm the discount deadline in the agreed terms.';
    } else if (!date) {
      reason =
        data.basis === 'sent'
          ? 'Ask the buyer for a transfer confirmation showing when payment was sent.'
          : 'Request a bank credit advice showing when the funds arrived.';
    } else {
      discountStatus = date <= deadline ? 'eligible' : 'ineligible';
      const action = data.basis === 'sent' ? 'The buyer sent payment' : 'The bank credited the funds';
      const timing = date === deadline ? 'on' : date < deadline ? 'before' : 'after';
      reason =
        action + ' on ' + dateLabel(date) + ', ' + timing + ' the ' + dateLabel(deadline) + ' deadline.';
    }

    const allowedFee = data.feeBearer === 'seller' ? fee : 0n;
    const explained = allowedFee + (discountStatus === 'eligible' ? discount : 0n);
    const amountToQuery = fee - allowedFee + (discountStatus === 'ineligible' ? discount : 0n);
    // A gap without evidence cannot establish that the buyer owes any money.
    const unresolved = residual + (discountStatus === 'unknown' ? discount : 0n);
    const usd = (cents) => Number(cents) / 100;
    return {
      gap: usd(gap),
      allowedFee: usd(allowedFee),
      discount: usd(discount),
      discountStatus,
      amountToQuery: usd(amountToQuery),
      unresolved: usd(unresolved),
      explained: usd(explained),
      reason,
    };
  }

  root.ShortfallEngine = Object.freeze({ evaluate });
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ShortfallEngine;
})(globalThis);
