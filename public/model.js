(function (root) {
  'use strict';

  // Advisory only. Balanced, synthetic English examples, not a corpus of real agreements.
  // Each pair contains one sender-based condition and one recipient-based condition.
  // This model does not interpret exceptions, identify the actual parties or verify dates.
  const samples = [
    ['Discount when payment is sent before Friday', 'Discount when payment is received before Friday'],
    ['Send payment by the cutoff to save 1%', 'Receive payment by the cutoff to save 1%'],
    ['Funds sent within five days qualify', 'Funds received within five days qualify'],
    ['The date funds are sent determines eligibility', 'The date funds are received determines eligibility'],
    ['We use the date of sending payment', 'We use the date of receipt of payment'],
    ['Buyer must initiate the transfer by noon', 'The transfer must reach the seller by noon'],
    ['Discount if the wire is initiated today', 'Discount if the wire reaches us today'],
    [
      'Transfer initiation before month end earns a rebate',
      'Transfer reaching us before month end earns a rebate',
    ],
    ['Initiating a payment within the window qualifies', 'Receiving a payment within the window qualifies'],
    ['Use the date of transfer initiation', 'Use the date of account credit'],
    ['Remit funds by Monday for a discount', 'Funds must be credited by Monday for a discount'],
    ['Payment remitted within ten days qualifies', 'Payment credited within ten days qualifies'],
    ['The day funds are remitted governs', 'The day funds are credited governs'],
    ['Payments dispatched before the deadline earn 2%', 'Payments arriving before the deadline earn 2%'],
    ['Payment dispatch date sets the discount', 'Payment arrival date sets the discount'],
    ['Dispatch the funds within one week', 'Funds must arrive within one week'],
    ['Date the payer account is debited', 'Date the beneficiary account is credited'],
    ['Discount depends on debit from the buyer account', 'Discount depends on credit to the seller account'],
    ['Check when the bank debits the payer', 'Check when the bank credits the beneficiary'],
  ];

  // Merge inflections, not labels. The model learns which tokens distinguish the two classes.
  function words(text) {
    const normalized = text
      .toLowerCase()
      .replace(/\b(?:sends?|sending|sent)\b/g, 'send')
      .replace(/\b(?:receiv(?:e[ds]?|ing)|receipt)\b/g, 'receive')
      .replace(/\binitiat(?:e[ds]?|ing|ion)\b/g, 'initiate')
      .replace(/\breach(?:ed|es|ing)?\b/g, 'reach')
      .replace(/\bremit(?:s|ted|ting)?\b/g, 'remit')
      .replace(/\barriv(?:al|e[ds]?|ing)\b/g, 'arrive')
      .replace(/\b(dispatch|credit|debit)(?:es|s|ed|ing)?\b/g, '$1');
    return new Set(normalized.match(/[a-z]+/g) || []);
  }

  // Estimate class-conditional token frequencies with additive smoothing and equal priors.
  const counts = new Map();
  for (const pair of samples)
    pair.forEach((example, label) => {
      for (const word of words(example)) {
        if (!counts.has(word)) counts.set(word, [0, 0]);
        counts.get(word)[label]++;
      }
    });
  const weights = new Map();
  for (const [word, [sent, received]] of counts) {
    // Require repeated evidence. Sparse features like "payer" and "seller" cannot decide a case.
    if (Math.abs(sent - received) >= 3) weights.set(word, Math.log((sent + 0.5) / (received + 0.5)));
  }

  const topic = /\b(?:discounts?|rebates?|early[ -]payment (?:terms|incentive))\b/i;
  const context =
    /\b(?:payments?|funds?|money|wires?|transfers?|remit(?:tance|ted)?|beneficiary|payer|account)\b/i;
  const condition =
    /\b(?:if|when|by|before|within|upon|must|date|basis|based|provided|depends|deadline|requires?)\b/i;
  const exception =
    /\b(?:no|not|never|without|unless|except|either|or|waived|cancelled|overridden|revised|unclear|unspecified|disputed|hypothetical)\b|n['’]t\b/i;
  const unrelated =
    /\b(?:goods|shipments?|packages?|orders?|deliver(?:y|ies)|documents?|copies|advice|confirmations?|proof|emails?|cheques?|receipts|credit notes?|bank fees?|charges?|invoices? (?:are |is |was )?(?:sent|received|dispatched))\b/i;
  function classify(clause) {
    if (!context.test(clause) || !condition.test(clause) || exception.test(clause) || unrelated.test(clause))
      return 'unclear';
    let score = 0;
    for (const token of words(clause)) {
      const weight = weights.get(token);
      if (!weight) continue;
      // One conflicting cue is sufficient to defer even if the other has a stronger score.
      if (weight * score < 0) return 'unclear';
      score += weight;
    }
    if (Math.abs(score) < Math.log(5)) return 'unclear';
    return score > 0 ? 'sent' : 'received';
  }

  function predict(text) {
    if (typeof text !== 'string') return { basis: 'unclear', clause: '' };
    const lines = text
      .split(/[\r\n;|]+|(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const matches = [];
    for (let i = 0; i < lines.length; i++) {
      let clause = lines[i];
      if (
        !topic.test(clause) &&
        !(
          /\d\s*%/.test(clause) &&
          context.test(clause) &&
          !/\b(?:fee|tax|interest|penalty|surcharge)\b/i.test(clause)
        )
      )
        continue;
      // An explicit discount heading can wrap to the next line on a printed invoice.
      if (
        topic.test(clause) &&
        !/[.!?]$/.test(clause) &&
        lines[i + 1] &&
        /^(?:if|when|provided|on|only|payments?|funds?|transfer|send|remit)\b/i.test(lines[i + 1]) &&
        !topic.test(lines[i + 1]) &&
        ![...words(clause)].some((w) => weights.has(w))
      ) {
        clause += '\n' + lines[++i];
      }
      matches.push({ basis: classify(clause), clause });
    }
    if (!matches.length) return { basis: 'unclear', clause: '' };
    if (matches.some((m) => m.basis !== matches[0].basis)) {
      return { basis: 'unclear', clause: matches.map((m) => m.clause).join('\n') };
    }
    return matches[0];
  }

  root.ShortfallModel = Object.freeze({ predict });
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ShortfallModel;
})(globalThis);
