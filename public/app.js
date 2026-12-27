(() => {
  'use strict';
  const $ = (id) => document.getElementById(id),
    modal = $('modal');
  const icons = {
    help: 'M12 17h.01M9.3 9a2.8 2.8 0 1 1 4.4 2.3c-1 .6-1.7 1.2-1.7 2.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
    plus: 'M12 5v14M5 12h14',
    edit: 'M14 5l5 5M3 21l5-1L21 7a2 2 0 0 0-4-4L4 16z',
    download: 'M12 3v12m5-5-5 5-5-5M4 16v4h16v-4',
    info: 'M12 8h.01M12 12v4M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
    upload: 'M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4',
    reset: 'M3 10a9 9 0 1 1 2 8M3 4v6h6',
    close: 'M6 6l12 12M6 18L18 6',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4m-4 4v2',
    bank: 'M2 8l10-5 10 5v1H2zM3 21h18M5 12v6m4-6v6m6-6v6m4-6v6',
    percent: 'M5 19 19 5M10 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0m10 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    spark: 'M10 4q0 8 8 9-8 0-8 9 0-9-8-9 8-1 8-9m8-2v6m-3-3h6',
    file: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
    mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
    check: 'M5 12l5 5 9-10',
    chevron: 'M9 6l6 6-6 6',
    copy: 'M9 9h11v12H9zM15 5V3H4v12h1',
  };
  icons.workspace = 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z';
  icons.save = 'M4 3h13l4 4v14H3V3zM8 3v6h8V3M7 21v-7h10v7';
  const svg = (n) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="${icons[n]}"/></svg>`;
  const icon = (n, c = '') => `<i class="${c}">${svg(n)}</i>`;
  document.querySelectorAll('i[data-icon]').forEach((el) => (el.innerHTML = svg(el.dataset.icon)));
  document.querySelector('.lines').innerHTML = Array.from(
    { length: 32 },
    (_, n) =>
      `<path d="M0 ${170 + n * 4} C180 ${50 + n * 7} 330 ${255 - n * 5} 490 ${-36 + n * 4}" fill="none" stroke="#81dcad" stroke-opacity=".21" stroke-width=".85"/>`,
  ).join('');
  const fmt = (x) => Number(x).toLocaleString('en-US', { style: 'currency', currency: 'USD' }),
    date = (x) =>
      x
        ? new Date(x + 'T00:00:00Z').toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
          })
        : 'Missing';
  const esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const btn = (action, text, ico = '', cls = '') =>
    `<button type="button" data-action="${action}" class="${cls}">${ico ? icon(ico) : ''}${esc(text)}</button>`;
  const names = { invoice: 'Commercial invoice', bank: 'Bank credit advice', buyer: 'Buyer confirmation' };
  const basisName = { received: 'Received by', sent: 'Sent by', unclear: 'Unclear' };
  const kinds = Object.keys(names);
  let current,
    base,
    docs,
    isSample,
    originalProof,
    findings,
    note = '',
    pending,
    toastTimer;
  let user = null,
    saved = null,
    edited = false,
    saving = false;
  const resolved = () => saved?.status === 'resolved';
  const caseURL = (id) => '/workspace.html?id=' + encodeURIComponent(id);
  const loginURL = (id) => '/access.html?next=review' + (id ? '&id=' + encodeURIComponent(id) : '');
  const resumeKey = 'shortfall-review';
  const main = document.querySelector('main');
  function toast(s) {
    $('toast').hidden = false;
    $('toast').textContent = s;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($('toast').hidden = true), 3000);
  }
  function dialog(title, html) {
    $('modalTitle').textContent = title;
    $('body').innerHTML = html;
    if (!modal.open) modal.showModal();
    modal.scrollTop = 0;
  }
  function loadReview(values, sources, sample) {
    base = { ...values };
    current = { ...base };
    docs = { ...sources };
    isSample = sample;
    originalProof = base.sent;
    note = '';
    paint();
  }
  function sample() {
    saved = null;
    edited = false;
    const sources = ShortfallExtract.samples;
    const data = Object.assign({}, ...kinds.map((k) => ShortfallExtract.parse(sources[k], k)));
    loadReview(data, sources, true);
  }
  function scenario() {
    return base.basis !== current.basis || base.sent !== current.sent;
  }
  function item(ico, title, amount, status, why, sources) {
    const label = { ok: 'Supported', ask: 'Query', wait: 'Unresolved' }[status];
    return `<div class="item">${icon(ico, 'symbol')}<div><div class="line"><h3>${esc(title)}</h3><span class="pill ${status}">${label}</span></div><p>${esc(why)}</p>${sources
      .filter((k) => docs[k])
      .map((k) => btn('source-' + k, names[k], 'file', 'link'))
      .join('')}</div><strong>${fmt(amount)}</strong></div>`;
  }
  function paint() {
    const d = current,
      r = (findings = ShortfallEngine.evaluate(d)),
      unknown = r.discountStatus === 'unknown',
      late = r.discountStatus === 'ineligible';
    const residual = Math.max(0, Math.round((r.gap - d.fee - r.discount) * 100) / 100);
    $('mode').textContent = scenario()
      ? 'What-if scenario'
      : saved
        ? edited
          ? 'Unsaved edits'
          : resolved()
            ? 'Resolved'
            : 'Saved case'
        : isSample
          ? 'Sample case'
          : 'Your review';
    $('saveError').hidden = true;
    $('caseBar').hidden = !saved;
    $('caseHint').textContent = resolved()
      ? 'Reopen this case in your workspace to change it.'
      : edited
        ? 'Update this case to keep your changes.'
        : 'View participants, requests and replies in your workspace.';
    $('activity').href = saved ? caseURL(saved.id) : '/workspace.html';
    $('saveCase').hidden = resolved() || user?.role === 'buyer';
    $('saveCase').innerHTML = icon('save') + (saved ? 'Update case' : 'Save case');
    $('saveCase').title = user
      ? 'Save review fields and document text in your workspace'
      : 'Sign in or create an account to save this case';
    $('workspace').hidden = !user;
    $('guestHint').hidden = !!user;
    document.querySelectorAll('main [data-action=edit]').forEach((el) => (el.hidden = resolved()));
    $('identity').innerHTML = [
      d.invoiceNo || 'Single invoice',
      d.buyer || 'Buyer unspecified',
      d.received ? 'Credited ' + date(d.received) : 'Credit date missing',
    ]
      .map(esc)
      .join('<span></span>');
    for (const [k, n] of Object.entries({
      total: d.invoice,
      net: d.credit,
      gap: r.gap,
      query: r.amountToQuery,
    }))
      $(k).textContent = fmt(n);
    const seller = d.feeBearer === 'seller';
    let rows = '';
    if (+d.fee)
      rows += item(
        'bank',
        'Bank fee',
        d.fee,
        seller ? 'ok' : 'ask',
        seller
          ? 'The seller agreed to cover bank charges.'
          : 'The buyer agreed to cover the bank fee deducted from this payment.',
        ['bank', 'invoice'],
      );
    if (r.discount)
      rows += item(
        'percent',
        'Early payment discount',
        r.discount,
        unknown ? 'wait' : late ? 'ask' : 'ok',
        r.reason,
        ['invoice', d.basis === 'received' ? 'bank' : d.basis === 'sent' && d.sent ? 'buyer' : ''].filter(
          Boolean,
        ),
      );
    if (residual)
      rows += item(
        'help',
        'Other difference',
        residual,
        'wait',
        'No matching deduction has been recorded. Request a payment breakdown.',
        ['bank', 'buyer'],
      );
    $('items').innerHTML =
      rows ||
      item('check', 'Paid in full', 0, 'ok', 'The amount received matches the invoice.', ['invoice', 'bank']);
    document
      .querySelectorAll('.item')
      .forEach((el) =>
        el.style.setProperty('--numbers', el.querySelector('strong').textContent.length * 10 + 8 + 'px'),
      );
    $('sources').innerHTML = kinds
      .map(
        (k) =>
          `<button class="source" data-action="${docs[k] ? 'source-' + k : 'attach-' + k}" ${!docs[k] && resolved() ? 'disabled' : ''}>${icon('file')}<span>${names[k]}</span><small>${!docs[k] ? (resolved() ? 'No source' : 'Add source') : k === 'buyer' && !current.sent ? 'Date excluded or missing' : isSample ? 'Sample PDF' : 'View text'}</small>${icon('chevron')}</button>`,
      )
      .join('');
    $('termLabel').textContent = r.discount
      ? `${Number(d.discountPct)}% discount · ${d.deadline ? 'Deadline ' + date(d.deadline) : 'Deadline missing'}`
      : 'No early payment discount was claimed.';
    for (const b of ['received', 'sent']) {
      $(b).setAttribute('aria-pressed', String(d.basis === b));
      $(b).disabled = !r.discount;
    }
    $('reset').disabled = !scenario();
    $('timeline').innerHTML = [
      ['Transfer date', d.sent],
      ['Credit date', d.received],
    ]
      .map(([n, v]) => `<div class="row"><span class="muted">${n}</span><b>${date(v)}</b></div>`)
      .join('');
    $('proofLabel').hidden = !originalProof;
    $('proof').checked = !!d.sent;
    $('hypothesis').innerHTML = scenario()
      ? `<div class="notice">Testing different terms or evidence. ${btn('reset', 'Restore original', '', 'link')}</div>`
      : d.basis === 'unclear' && r.discount
        ? '<div class="notice">Clarify which date the agreement uses.</div>'
        : '';
    const ask = r.amountToQuery > 0,
      hold = r.unresolved > 0;
    $('nextTitle').textContent = hold
      ? 'Check ' + fmt(r.unresolved) + ' in deductions'
      : ask
        ? 'Query ' + fmt(r.amountToQuery)
        : 'No follow-up needed';
    $('nextText').textContent = hold
      ? (unknown ? r.reason : 'Ask for a breakdown of the remaining difference before making a claim.') +
        (ask ? ` Separately, ${fmt(r.amountToQuery)} merits a query.` : '')
      : ask
        ? late && seller
          ? 'Ask the buyer to explain the discount. Leave the agreed bank fee out of the request.'
          : late
            ? 'Check both the bank charge and the early payment discount with the buyer.'
            : 'Ask the buyer about the bank fee deducted from the transfer.'
        : 'The figures balance under these terms. Save the review for your records.';
    $('nextButtons').innerHTML =
      ask || hold
        ? btn('draft', hold ? 'Review evidence request' : 'Review draft email', 'mail', 'primary') +
          (hold && !resolved() ? btn('edit', 'Add evidence', 'upload') : '')
        : btn('export', 'Export report', 'download', 'primary');
  }
  function showSource(k) {
    const suggestion = k === 'invoice' ? ShortfallModel.predict(docs[k]) : null;
    const panel = suggestion
      ? `<h3>On-device model suggestion</h3><p>${esc(basisName[suggestion.basis])}${suggestion.clause ? ' · ' + esc(suggestion.clause) : ''}</p>`
      : '';
    dialog(
      names[k],
      `<p>${isSample ? 'Fictional sample document.' : 'Text captured for this review.'} ${scenario() ? 'The test settings differ from the original evidence.' : ''}</p><pre>${esc(docs[k])}</pre>${panel}<div class="end">${isSample ? `<a class="button" download href="examples/${k}.pdf">Download sample PDF</a>` : ''}${resolved() ? '' : btn('attach-' + k, 'Edit record', 'edit', 'primary')}</div>`,
    );
  }
  function message() {
    const r = findings,
      d = current;
    const intro = `Hello${d.buyer ? ' ' + d.buyer + ' team' : ''},\n\nThank you for your payment. We received ${fmt(d.credit)} against ${d.invoiceNo ? 'invoice ' + d.invoiceNo : 'our invoice'} for ${fmt(d.invoice)}.`;
    const lines = [];
    if (r.discountStatus === 'unknown') {
      lines.push(
        `To review the ${fmt(r.discount)} discount, could you share ` +
          (d.basis === 'unclear' || !d.deadline
            ? 'the agreed discount terms and deadline?'
            : d.basis === 'sent'
              ? 'a transfer confirmation showing the date the payment was sent?'
              : 'any proof of when the funds reached us? We will also verify the credit date with our bank.'),
      );
    }
    if (r.discountStatus === 'ineligible')
      lines.push(
        `The ${fmt(r.discount)} discount applied to payments ${d.basis} by ${date(d.deadline)}. Our records show a ${d.basis === 'sent' ? 'transfer' : 'credit'} date of ${date(d[d.basis])}. Could you confirm whether a different deadline was agreed?`,
      );
    if (+d.fee && d.feeBearer === 'buyer')
      lines.push(
        `The agreed terms assign bank charges to the buyer. Could you check the ${fmt(d.fee)} fee deducted from this transfer?`,
      );
    const residual = Math.round((r.gap - d.fee - r.discount) * 100) / 100;
    if (residual > 0)
      lines.push(`Could you also provide a breakdown of the remaining ${fmt(residual)} difference?`);
    return [intro, ...lines, 'Thank you for helping us reconcile this payment.'].join('\n\n');
  }
  function draft() {
    const canShare = !!saved && !resolved() && !scenario() && !edited;
    const tip = scenario()
      ? 'Restore the original terms before sharing.'
      : resolved()
        ? 'Reopen the case before sharing.'
        : edited
          ? 'Update this case before sharing a draft.'
          : !saved
            ? 'Save this case to share a request in your workspace.'
            : 'Review your message in the workspace before sending it.';
    dialog(
      'Review draft email',
      `<p>${scenario() || isSample ? 'This is a sample or what-if calculation. ' : ''}Check the amounts and supporting documents. Nothing is sent automatically.</p><label class="label">Subject<input id="subject" maxlength="180"></label><br><label class="label">Message<textarea rows="10" id="draft"></textarea></label><div class="advice">${tip}</div><div class="end">${btn('copy', 'Copy draft', 'copy')}${btn('saveDraft', 'Save draft', 'download', canShare ? '' : 'primary')}${canShare ? btn('share', 'Share in workspace', 'workspace', 'primary') : ''}</div><div id="copyMsg" role="status" class="advice"></div>`,
    );
    $('subject').value = 'Payment clarification' + (current.invoiceNo ? ' · ' + current.invoiceNo : '');
    $('draft').value = note || message();
    $('draft').oninput = (e) => (note = e.target.value);
  }
  function download(filename, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function report() {
    const d = current,
      r = findings;
    download(
      'Shortfall-review.txt',
      [
        'SHORTFALL   /   EXPORT PAYMENT REVIEW',
        isSample ? 'Fictional demonstration' : 'User-supplied records',
        scenario() ? 'What-if scenario. Original terms or evidence were changed.' : '',
        [d.invoiceNo, d.buyer].filter(Boolean).join('   ·   '),
        'Currency   USD',
        '',
        'Invoiced   ' + fmt(d.invoice),
        'Credited   ' + fmt(d.credit),
        'Payment gap   ' + fmt(r.gap),
        '',
        'Bank fee   ' + fmt(d.fee) + '   /   charged to ' + d.feeBearer + ' under the terms',
        'Claimed discount   ' + fmt(r.discount) + '   /   ' + d.discountPct + '%',
        'Condition   ' + basisName[d.basis] + '   /   ' + date(d.deadline),
        'Transfer   ' + date(d.sent),
        'Credit   ' + date(d.received),
        r.reason,
        '',
        'Supported   ' + fmt(r.explained),
        'Amount to query   ' + fmt(r.amountToQuery),
        'Unresolved   ' + fmt(r.unresolved),
        '',
        'Next step   ' + $('nextTitle').textContent,
        $('nextText').textContent,
        '',
        'Sources supplied   ' +
          (kinds
            .filter((k) => docs[k])
            .map((k) => names[k])
            .join(', ') || 'Manual entry'),
        'Values are based on the review fields. Confirm against original documents before acting.',
      ].join('\r\n'),
    );
  }
  const fields = [
    ['invoiceNo', 'Invoice number', 'text'],
    ['buyer', 'Buyer name', 'text'],
    ['invoice', 'Invoice total (USD)', 'number'],
    ['credit', 'Amount received (USD)', 'number'],
    ['fee', 'Bank fee (USD)', 'number'],
    ['feeBearer', 'Who covers fees?', { '': 'Choose…', seller: 'Seller', buyer: 'Buyer' }],
    ['discountPct', 'Claimed discount (%)', 'number'],
    ['deadline', 'Discount deadline', 'date'],
    ['sent', 'Transfer date', 'date'],
    ['received', 'Credit date', 'date'],
    ['basis', 'Discount condition', basisName],
  ];
  function inputRow([key, label, type], data) {
    const value = data[key] ?? (key === 'basis' ? 'unclear' : '');
    const control =
      typeof type === 'object'
        ? `<select name="${key}">${Object.entries(type)
            .map(([v, s]) => `<option value="${v}"${value === v ? ' selected' : ''}>${s}</option>`)
            .join('')}</select>`
        : `<input name="${key}" type="${type}" value="${esc(value)}" ${type === 'number' ? `required min="0" max="${key === 'discountPct' ? 100 : 999999999.99}" step="${key === 'discountPct' ? '.000001' : '.01'}"` : type === 'text' ? `maxlength="${key === 'buyer' ? 120 : 80}"` : 'min="1900-01-01" max="2200-12-31"'}>`;
    return `<label>${label}${control}</label>`;
  }
  function editor(fresh, focus) {
    if (!fresh && resolved()) return;
    pending = fresh ? { invoice: '', bank: '', buyer: '' } : { ...docs };
    const values = fresh ? {} : base;
    const blocks = kinds
      .map(
        (
          k,
        ) => `<details id="box-${k}" ${focus === k ? 'open' : ''}><summary>${names[k]}<small id="attached-${k}">${pending[k] ? 'Attached' : 'Add source'}</small></summary>
      <input type="file" aria-label="Upload ${names[k]}" id="file-${k}" accept=".pdf,.txt,text/plain,application/pdf">
      <label>Or paste the document text<textarea aria-label="${names[k]} text" id="text-${k}" rows="5" maxlength="100000">${esc(pending[k])}</textarea></label>
      <div class="end"><a href="examples/${k}.pdf" download class="button">Sample PDF</a>${btn('remove-' + k, 'Remove')}${btn('read-' + k, 'Read fields', 'file', 'primary')}</div>
      <div id="feedback-${k}" class="advice" role="status"></div></details>`,
      )
      .join('');
    dialog(
      fresh ? 'New payment review' : 'Edit payment details',
      `<p>Enter one USD payment or import labelled English documents. Use text-based PDFs or TXT files up to 5 MB and 10 pages. Files are read locally. Saving a case stores the review fields and extracted text in your workspace.</p>
  ${!fresh && scenario() ? '<p class="notice">Editing the original record will reset what-if changes.</p>' : ''}
  ${blocks}
  <form id="record" autocomplete="off"><div class="fields">${fields.map((f) => inputRow(f, values)).join('')}</div>
  <p>Enter zero for any fee or discount that does not apply. Leave unknown dates blank. Check that the claimed rate matches the agreed rate.</p>
  <div id="advice" class="advice"></div>
  <div class="signoff"><label class="check"><input type="checkbox" required id="verified">I checked the figures and payment terms.</label></div>
  <div role="alert" id="error" class="error"></div>
  <div class="end">${btn('close', 'Cancel')}<button class="primary" type="submit">${icon('check')}Review payment</button></div></form>`,
    );
    const f = $('record'),
      src = pending;
    const updateHints = () => {
      const proposal = ShortfallModel.predict(src.invoice);
      const inv = ShortfallExtract.parse(src.invoice, 'invoice'),
        buyer = ShortfallExtract.parse(src.buyer, 'buyer');
      const hint = src.invoice
        ? `<b>Model suggestion</b> · ${basisName[proposal.basis]} ${proposal.clause ? ' — ' + esc(proposal.clause) : ''}`
        : '';
      const conflict =
        inv.discountPct != null && buyer.discountPct != null && inv.discountPct !== buyer.discountPct;
      $('advice').innerHTML =
        hint +
        (conflict
          ? `<div class="notice">The offered rate (${inv.discountPct}%) differs from the claimed rate (${buyer.discountPct}%). Resolve the difference before reviewing.</div>`
          : '');
      return conflict;
    };
    const read = (k) => {
      const raw = $('text-' + k).value.trim();
      const extracted = ShortfallExtract.parse(raw, k);
      if (k === 'invoice') {
        const model = ShortfallModel.predict(raw);
        if (model.basis !== 'unclear' && !extracted.basis) extracted.basis = model.basis;
        if (model.basis !== extracted.basis && model.clause) extracted.basis = 'unclear';
        const claimed = ShortfallExtract.parse(src.buyer, 'buyer').discountPct;
        if (claimed != null) extracted.discountPct = claimed;
      }
      const targets = {
        invoice: ['invoice', 'invoiceNo', 'buyer', 'deadline', 'basis', 'feeBearer', 'discountPct'],
        bank: ['fee', 'credit', 'received'],
        buyer: ['sent', 'discountPct'],
      };
      if (k === 'buyer' && extracted.discountPct == null && src.invoice)
        extracted.discountPct = ShortfallExtract.parse(src.invoice, 'invoice').discountPct;
      for (const key of targets[k])
        f.elements[key].value = extracted[key] ?? (key === 'basis' ? 'unclear' : '');
      src[k] = raw;
      $('verified').checked = false;
      $('attached-' + k).textContent = raw ? 'Attached' : 'Add source';
      $('feedback-' + k).textContent = raw
        ? 'Fields updated below. Verify extracted values and fill any gaps.'
        : 'Source removed. Check the remaining fields.';
      updateHints();
    };
    const busy = new Set();
    for (const k of kinds) {
      const file = $('file-' + k),
        area = $('text-' + k),
        feedback = $('feedback-' + k);
      const remove = document.querySelector(`[data-action="remove-${k}"]`),
        apply = document.querySelector(`[data-action="read-${k}"]`);
      file.onchange = async () => {
        if (!file.files.length) return;
        feedback.textContent = 'Reading document…';
        busy.add(k);
        area.disabled = remove.disabled = apply.disabled = true;
        try {
          const text = await ShortfallFiles.read(file.files[0]);
          if (!modal.open || !f.isConnected) return;
          area.value = text;
          read(k);
        } catch (e) {
          feedback.textContent = e.message + ' The previous values are unchanged.';
        } finally {
          busy.delete(k);
          file.value = '';
          area.disabled = remove.disabled = apply.disabled = false;
        }
      };
      area.oninput = () => {
        feedback.textContent = 'Choose Read fields to update the review.';
        $('verified').checked = false;
      };
      remove.onclick = () => {
        area.value = '';
        file.value = '';
        read(k);
      };
      apply.onclick = () => read(k);
    }
    updateHints();
    f.oninput = (e) => {
      if (e.target.id !== 'verified') $('verified').checked = false;
      $('error').textContent = '';
    };
    f.onsubmit = (e) => {
      e.preventDefault();
      try {
        if (busy.size) throw Error('Wait for the document to finish loading.');
        for (const k of kinds)
          if ($('text-' + k).value.trim() !== src[k])
            throw Error('Choose Read fields for ' + names[k] + ' first.');
        if (updateHints())
          throw Error(
            'Check the two discount rates in the documents. This version supports a single agreed and claimed rate.',
          );
        const data = Object.fromEntries(new FormData(f));
        data.invoiceNo = data.invoiceNo.trim();
        data.buyer = data.buyer.trim();
        if (!data.feeBearer && Number(data.fee) === 0) data.feeBearer = 'seller';
        ShortfallEngine.evaluate(data);
        const stillSample = !fresh && isSample && kinds.every((k) => pending[k] === docs[k]);
        if (fresh) {
          saved = null;
          history.replaceState(null, '', '/review.html');
        }
        edited = true;
        loadReview(data, pending, stillSample);
        modal.close();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        toast(saved ? 'Payment reviewed. Update the case to keep changes.' : 'Payment reviewed');
      } catch (e) {
        $('error').textContent = e.message;
      }
    };
    if (focus) {
      $('box-' + focus).scrollIntoView({ block: 'center' });
    }
  }
  function help() {
    dialog(
      'How Shortfall works',
      `<h3>Start with the sample</h3><p>A fictional textile exporter billed $10,000 and received $9,770. The buyer claimed a $200 discount and the bank charged $30.</p>
    <h3>Change one condition</h3><p>Switch from “Received by” to “Sent by”. The payment left on 9 March and arrived on 12 March. The deadline was 10 March. Exclude the transfer confirmation to see what happens when the evidence is missing.</p>
    <h3>Review your own records</h3><p>Choose New review. Add an invoice, bank credit advice and buyer note, or type the details. The reader recognises labelled English text. A small local classifier suggests which date applies. You can correct every field before the calculation.</p>
    <h3>Decide what to query</h3><p>Shortfall subtracts the credit from the invoice total and checks the fee and claimed discount against the terms. Missing evidence stays unresolved. All amounts are calculated in cents.</p>
    <h3>Keep control of the decision</h3><p>Review a draft or export the findings. No bank is connected. Files are read locally. Save a case to keep the review fields and extracted text in your workspace. Buyers can see shared invoice details and messages. They cannot see your source documents.</p>
    <h3>Follow up</h3><p>Open a saved case to prepare a request in the workspace. Sharing a draft still gives you a chance to review the message before sending. Return to case activity to track replies.</p>
    <div class="end">${btn('close', 'Back to review', '', 'primary')}</div>`,
    );
  }
  $('proof').onchange = () => {
    current.sent = $('proof').checked ? originalProof : '';
    note = '';
    paint();
  };
  document.addEventListener('click', async (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    if (action.startsWith('source-')) return showSource(action.slice(7));
    if (action.startsWith('attach-')) return editor(false, action.slice(7));
    switch (action) {
      case 'received':
      case 'sent':
        current.basis = action;
        note = '';
        paint();
        break;
      case 'reset':
        current = { ...base };
        note = '';
        paint();
        break;
      case 'help':
        help();
        break;
      case 'edit':
        editor(false);
        break;
      case 'new':
        editor(true);
        break;
      case 'persist':
        await persist();
        break;
      case 'share':
        share();
        break;
      case 'close':
        modal.close();
        break;
      case 'export':
        report();
        toast('Review downloaded');
        break;
      case 'draft':
        draft();
        break;
      case 'sample':
        if (!isSample || saved || edited)
          dialog(
            'Reload the sample?',
            `<p>This will replace the current review. Export a report first if you want to keep a copy.</p><div class="end">${btn('close', 'Cancel')}${btn('confirmSample', 'Load sample', '', 'primary')}</div>`,
          );
        else {
          sample();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        break;
      case 'confirmSample':
        modal.close();
        history.replaceState(null, '', '/review.html');
        sample();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      case 'copy':
      case 'saveDraft': {
        const text = 'Subject: ' + $('subject').value + '\n\n' + $('draft').value;
        if (action === 'copy') {
          try {
            await navigator.clipboard.writeText(text);
            $('copyMsg').textContent = 'Draft copied.';
          } catch {
            $('draft').select();
            $('copyMsg').textContent = 'Copy the selected text or save the draft.';
          }
        } else {
          download('Shortfall-draft.txt', text);
          $('copyMsg').textContent = 'Draft saved. Nothing has been sent.';
        }
        break;
      }
    }
  });
  modal.addEventListener('close', () => {
    $('body').replaceChildren();
    pending = null;
  });

  async function api(action, data = {}) {
    let response, payload;
    try {
      response = await fetch('/api/service', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ action, ...data }),
        signal: AbortSignal.timeout(action === 'session' ? 8000 : 20000),
      });
      payload = await response.json();
    } catch {
      throw Error('The workspace is unavailable. Check your connection and try again.');
    }
    if (!response.ok || payload.error) throw Error(payload.error || 'Unable to complete this request.');
    return payload;
  }
  function warn(message, restore = false) {
    const el = $('saveError');
    el.textContent = message + ' ';
    if (restore) el.insertAdjacentHTML('beforeend', btn('reset', 'Restore original', '', 'link'));
    el.hidden = false;
    el.scrollIntoView({ block: 'nearest' });
  }
  function share() {
    if (!saved || edited || resolved() || scenario()) return;
    const body = $('draft').value.trim(),
      subject = $('subject').value.trim();
    const message = (subject ? subject + '\n\n' : '') + body;
    const feedback = $('copyMsg');
    feedback.classList.add('error');
    if (!body) {
      feedback.textContent = 'Enter a message first.';
      return;
    }
    if (message.length > 2000) {
      feedback.textContent = 'Use up to 2,000 characters including the subject.';
      return;
    }
    try {
      sessionStorage.setItem('shortfall-draft-' + saved.id, message);
    } catch {
      feedback.textContent = 'This tab cannot store the draft. Copy it and paste it into the workspace.';
      return;
    }
    location.assign(caseURL(saved.id) + '&request=1');
  }
  async function persist() {
    if (saving || resolved()) return;
    if (scenario())
      return warn('This is a what-if scenario. Restore the original terms and evidence before saving.', true);
    if ((base.invoiceNo || '').length > 80 || (base.buyer || '').length > 120)
      return warn('Use up to 80 characters for the invoice number and 120 for the buyer name.');
    const long = kinds.find((k) => (docs[k] || '').length > 50000);
    if (long)
      return warn(
        'Shorten the ' +
          names[long].toLowerCase() +
          ' to 50,000 characters to save it. You can still export the report.',
      );
    $('saveError').hidden = true;
    if (!user) {
      try {
        sessionStorage.setItem(resumeKey, JSON.stringify({ data: base, docs, sample: isSample }));
      } catch {
        return warn(
          'This tab cannot store a review through sign-in. Allow session storage or export the report first.',
        );
      }
      location.assign(loginURL());
      return;
    }
    saving = true;
    $('saveCase').textContent = 'Saving…';
    $('saveCase').disabled = true;
    main.inert = $('reviewNav').inert = true;
    try {
      const input = { data: base, docs };
      const result = saved
        ? await api('update', { ...input, id: saved.id, version: saved.version })
        : await api('create', input);
      if (!result.case?.id) throw Error('Could not confirm the save. Check your workspace before retrying.');
      location.assign(caseURL(result.case.id));
    } catch (err) {
      saving = false;
      main.inert = $('reviewNav').inert = false;
      $('saveCase').disabled = false;
      $('saveCase').innerHTML = icon('save') + (saved ? 'Update case' : 'Save case');
      warn(err.message);
    }
  }
  function failed(text, signin = '') {
    $('loadState').innerHTML =
      `<h1>Review unavailable</h1><p>${esc(text)}</p>` +
      (signin
        ? `<a class="button primary" href="${esc(signin)}">Sign in</a>`
        : '<a href="/workspace.html" class="button primary">Workspace</a>') +
      '<a href="/review.html" class="button">Open sample</a>';
  }
  async function start() {
    const params = new URLSearchParams(location.search);
    const id = params.get('id'),
      resume = params.get('resume') === '1';
    let offline = false,
      notice = '';
    try {
      user = (await api('session')).user;
    } catch {
      offline = true;
    }
    if (user?.role === 'buyer' && (id || resume)) {
      location.replace(id ? caseURL(id) : '/workspace.html');
      return;
    }
    if (id) {
      if (offline) return failed('Unable to reach the workspace. Check your connection and try again.');
      if (!user) return failed('Sign in with an account that has access to this case.', loginURL(id));
      try {
        saved = (await api('get', { id })).case;
        const sampleData = kinds.every((k) => saved.docs?.[k] === ShortfallExtract.samples[k]);
        loadReview(saved.data, saved.docs, sampleData);
      } catch (err) {
        return failed(err.message);
      }
    } else if (resume) {
      if (!user) return failed('Sign in to restore your unsaved review in this tab.', loginURL());
      try {
        const record = JSON.parse(sessionStorage.getItem(resumeKey));
        if (!record?.data) throw Error('No review');
        loadReview(record.data, record.docs, record.sample === true);
        sessionStorage.removeItem(resumeKey);
        notice = 'Review restored. Choose Save case to keep it in your workspace.';
        history.replaceState(null, '', '/review.html');
      } catch {
        return failed('This tab has no pending review. Open the sample or choose a saved case.');
      }
    } else sample();
    $('loadState').hidden = true;
    main.hidden = $('reviewNav').hidden = false;
    if (user?.role === 'buyer') {
      $('privacy').textContent = 'This is a local preview. Open your workspace to respond to shared cases.';
    }
    if (notice) toast(notice);
    if (!id && !resume && params.get('new') === '1') editor(true);
  }
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && (user || saving)) location.reload();
  });
  start();
})();
