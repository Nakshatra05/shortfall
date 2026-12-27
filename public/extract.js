(function (root) {
  'use strict';

  // Local, label-based suggestions for English, single-invoice USD records.
  // Dates with ambiguous numerical day/month order and conflicting fields need review.
  const samples = Object.freeze({
    invoice: [
      'LOOMLINE TEXTILES  |  Surat, India',
      'Commercial invoice INV-1042',
      'Invoice date: 1 March 2026',
      'Bill to: Alder & Finch',
      'Cotton fabric, 2,000 metres at USD 5.00 per metre',
      'Invoice total: USD 10,000.00',
      'Payment terms: 2% early payment discount if funds are received by 10 March 2026.',
      'The seller bears bank charges.',
    ].join('\n'),
    bank: [
      'INWARD REMITTANCE  |  Credit advice',
      'Beneficiary: Loomline Textiles',
      'Reference: INV-1042',
      'Gross remittance: USD 9,800.00',
      'Bank charges: USD 30.00',
      'Net amount credited: USD 9,770.00',
      'Credit date: 12 March 2026',
    ].join('\n'),
    buyer: [
      'ALDER & FINCH  |  Remittance advice',
      'To: Loomline Textiles',
      'Invoice: INV-1042',
      'Early payment discount claimed: 2% (USD 200.00)',
      'Amount sent: USD 9,800.00',
      'Transfer date: 9 March 2026',
    ].join('\n'),
  });

  const monthNames = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  const datePattern =
    /\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}(?:st|nd|rd|th)?[ -][a-z]{3,9}\.?,?[ -]\d{4}|[a-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4})\b/gi;
  function dateISO(raw) {
    const parts = raw
      .toLowerCase()
      .replace(/(\d)(st|nd|rd|th)\b/, '$1')
      .split(/[\s,./-]+/);
    let [d, m, y] = parts;
    if (/^\d{4}$/.test(d)) [y, m, d] = parts;
    else if (/^[a-z]/.test(d)) [m, d, y] = parts;
    else if (/^\d+$/.test(m)) {
      if (+m <= 12 && +d <= 12 && +m !== +d) return;
      if (+m > 12) [m, d] = [d, m];
    }
    if (/^[a-z]/.test(m)) {
      if (
        !/^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/.test(
          m,
        )
      )
        return;
      m = monthNames.indexOf(m.slice(0, 3)) + 1;
    }
    const iso = [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
    const stamp = Date.parse(iso + 'T00:00:00Z');
    if (Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === iso) return iso;
  }

  const currency = '(?:USD\\s*\\$?|US\\s*\\$|\\$)';
  const money =
    '(?:' +
    currency +
    '\\s*)?((?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?)(?!\\d|[.,]\\d|[-/]\\d|\\s*%| \\d)(?:\\s*USD\\b)?';
  const sep = '\\s*(?:\\(USD\\))?\\s*(?::|=|\\||,|[-–—] |of\\b|is\\b)?\\s*';
  const invoiceAmount = new RegExp(
    '\\b(?:invoice (?:value|total|amount)|(?:grand |invoice |total )?total(?: invoice)?(?: amount)?(?: due)?|(?:total )?amount (?:due|invoiced)|balance due|invoiced for)' +
      sep +
      money,
    'gi',
  );
  const bankAmount = new RegExp(
    '\\b(?:(?:net |bank )?(?:amount |funds )?(?:credited|received|credit)(?: amount)?|net (?:amount|proceeds|payment)|net deposit)' +
      sep +
      money,
    'gi',
  );
  const fees = new RegExp(
    '\\b(?:(?:intermediary |processing |transfer |wire |bank(?:ing)? )?(?:charges?|fees?)(?: deducted)?)' +
      sep +
      money,
    'gi',
  );
  const feeAfter = new RegExp(
    '(?:^|\\s|:)' +
      money +
      '\\s+(?:in |of )?(?:bank |transfer )?(?:charges?|fees?)\\b(?!' +
      sep +
      money +
      ')',
    'gi',
  );
  const differentCurrency =
    /(?:[€£¥₹]|\b(?:INR|GBP|EUR|AUD|CAD|SGD|JPY|CHF|AED|CNY|HKD|NZD|RMB|Rs)\b|\b(?:CA|AU|SG|HK|NZ|C|A|S)\$)/i;
  const parties = '\\b(seller|exporter|beneficiary|supplier|buyer|importer|sender|remitter|purchaser)\\b';
  const partyFirst = new RegExp(
    parties +
      ' (?:shall |will |must |to )?(?:bear[s]?|pay[s]?|cover[s]?|absorbs?|is responsible for) (?:all |the )?(?:bank(?:ing)? |transfer |wire )?(?:fees?|charges?)\\b',
    'gi',
  );
  const feeFirst = new RegExp(
    '\\b(?:bank(?:ing)? |transfer |wire )?(?:fees?|charges?)\\s*(?::|=|-|,)?\\s*(?:(?:are |to be |shall be |will be )?(?:borne |paid |covered |absorbed )?(?:by |for |payable by |for the account of )?(?:the )?)' +
      parties,
    'gi',
  );

  function parse(text, kind) {
    if (!['invoice', 'bank', 'buyer'].includes(kind)) throw new Error('Choose invoice, bank or buyer.');
    const found = new Map();
    function add(field, value) {
      if (value == null || value === '') return;
      if (!found.has(field)) found.set(field, new Set());
      found.get(field).add(value);
    }
    const lines = String(text || '')
      .normalize('NFKC')
      .split(/[\n\r;|]+/)
      .map((s) => s.replace(/[\s\u200b]+/g, ' ').trim())
      .filter(Boolean);
    function amount(line, re, field) {
      if (differentCurrency.test(line)) return;
      for (const match of line.replace(datePattern, '[date]').matchAll(re)) {
        const value = Number(match[1].replace(/,/g, ''));
        if (value < 1e13) add(field, value);
      }
    }
    function dated(line, field, cue) {
      let start = 0;
      for (const match of line.matchAll(datePattern)) {
        const preceding = line.slice(start, match.index);
        if (cue.test(preceding)) add(field, dateISO(match[0]));
        start = match.index + match[0].length;
      }
    }
    const discountEvent =
      /\b(?:discount|early[ -]payment|early[ -]settlement|rebate)\b|%\s*(?:if|on|when)\b/i;
    for (const [i, raw] of lines.entries()) {
      // Handle simple label/value columns split across consecutive lines.
      const next = lines[i + 1] || '';
      const line = /[:=]$/.test(raw) && next ? raw + ' ' + next : raw;
      if (kind === 'invoice') {
        amount(line, invoiceAmount, 'invoice');
        const inv =
          /\b(?:tax |commercial )?(?:invoice|inv\.?)\s*(?:(?:no\.?|number|id|ref(?:erence)?)(?=\s|[:#,=])\s*[:#,=]?|[:#,=]|\s+(?=[A-Z0-9/-]*\d))\s*#?\s*([a-z0-9][a-z0-9./_-]{0,63})\b/i.exec(
            line,
          );
        if (inv && /\d/.test(inv[1]) && !/^\d{4}-\d\d-\d\d$/.test(inv[1])) add('invoiceNo', inv[1]);
        const buyer =
          /(?:^|\s)(?:bill(?:ed)? to|buyer(?: name)?|customer(?: name)?|importer|sold to)\s*[:=,-]\s*(.+)$/i.exec(
            line,
          ) || /^(?:bill(?:ed)? to|buyer(?: name)?|customer(?: name)?|importer|sold to) (.+)$/i.exec(line);
        if (buyer) {
          const label = buyer[1]
            .split(
              /\s+(?:invoice|payment terms|date|total|address|seller|discount|due date|currency|item|description)\b/i,
            )[0]
            .trim()
            .replace(/,$/, '');
          if (
            label &&
            label.length < 120 &&
            !/^(?:and|bears?|pays?|covers?|shall|must|is|will|to|agrees?|sent|received)\b/i.test(label)
          )
            add('buyer', label);
        }
        for (const rule of [partyFirst, feeFirst]) {
          for (const match of line.matchAll(rule)) {
            if (!/\b(?:not|shared|split)\b/i.test(line))
              add(
                'feeBearer',
                /^(seller|exporter|beneficiary|supplier)$/i.test(match[1]) ? 'seller' : 'buyer',
              );
          }
        }
      }
      if (kind === 'bank') {
        amount(line, bankAmount, 'credit');
        amount(line, fees, 'fee');
        amount(line, feeAfter, 'fee');
        dated(
          line,
          'received',
          /\b(?:credit(?:ed)?(?: date)?|received|funds arrived|booked on|date of receipt)\b/i,
        );
      } else {
        if (kind === 'buyer') {
          dated(
            line,
            'sent',
            /\b(?:sent|transferred|remitted|initiated|dispatched|wired|(?:transfer|dispatch|initiation|wire|remittance|payment) date|date of transfer)\b/i,
          );
        }
        const mentionsDiscount = discountEvent.test(line);
        if (mentionsDiscount && !/\b(?:not claimed|no discount|not applied|not taken)\b/i.test(line)) {
          for (const rate of line.matchAll(/\b(\d{1,3}(?:\.\d{1,6})?)\s*%/g)) {
            if (+rate[1] <= 100) add('discountPct', Number(rate[1]));
          }
        }
        if (
          kind === 'invoice' &&
          (mentionsDiscount ||
            /\b(?:sent|received|credited|initiated|remitted|paid)\s+(?:on or before|by)\b/i.test(line))
        ) {
          dated(
            line,
            'deadline',
            /\b(?:by|no later than|on or before|until|deadline|discount date|expires?|cut[ -]?off)\b/i,
          );
          const sent = /\b(?:sent|dispatched|initiated|remitted|wired|transfer date|dispatch date)\b/i.test(
            line,
          );
          const received = /\b(?:received|credited|arrives?|reaches?|credit date|date of receipt)\b/i.test(
            line,
          );
          if (sent) add('basis', 'sent');
          if (received) add('basis', 'received');
        }
      }
    }
    const output = {};
    for (const [name, values] of found) if (values.size === 1) output[name] = [...values][0];
    if (kind === 'invoice' && !output.basis && (found.has('deadline') || found.has('basis')))
      output.basis = 'unclear';
    return output;
  }
  root.ShortfallExtract = Object.freeze({ parse, samples });
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ShortfallExtract;
})(globalThis);
