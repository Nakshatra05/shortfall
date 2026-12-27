(() => {
  'use strict';
  const $ = (id) => document.getElementById(id),
    main = $('content'),
    modal = $('modal'),
    query = new URLSearchParams(location.search);
  const escape = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k],
    );
  const url = (page, params = {}) => `/${page}.html?${new URLSearchParams(params)}`;
  const link = (text, href, cls = 'button primary') =>
    `<a class="${cls}" href="${escape(href)}">${escape(text)}</a>`;
  const btn = (action, label, style = '') =>
    `<button type="button" class="${style}" data-action="${action}">${escape(label)}</button>`;
  const usd = (x) => Number(x).toLocaleString('en-US', { style: 'currency', currency: 'USD' }),
    date = (value, clock = false) =>
      !value
        ? 'Not supplied'
        : new Date(value).toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            ...(clock ? { hour: '2-digit', minute: '2-digit' } : { timeZone: 'UTC' }),
          });
  const roles = { exporter: 'Exporter', buyer: 'Buyer', accountant: 'Accountant' };
  const status = {
    open: ['Open', 'neutral'],
    waiting: ['Waiting for buyer', 'ask'],
    replied: ['Buyer replied', 'wait'],
    resolved: ['Resolved', 'ok'],
  };
  const eventLabels = {
    create: 'Case created',
    update: 'Review updated',
    invite: 'Invitation created',
    accept: 'Joined the case',
    request: 'Evidence requested',
    reply: 'Buyer reply',
    resolve: 'Case resolved',
    reopen: 'Case reopened',
  };
  const pill = (s) => `<span class="pill ${status[s][1]}">${status[s][0]}</span>`;
  const avatar = (x) => `<span class="avatar">${escape(x.trim().charAt(0).toUpperCase())}</span>`;
  const kv = (k, v) => `<div class="kv row"><span>${escape(k)}</span><b>${escape(v)}</b></div>`;
  const buttonRow = (html) => `<div class="end">${btn('close', 'Cancel')}${html}</div>`;
  const submit = (label, cls = 'primary') =>
    buttonRow(`<button type="submit" class="${cls}">${escape(label)}</button>`);
  const back = link('All cases', '/workspace.html', 'back');
  let user,
    c,
    cases = [],
    buyer = false,
    timer,
    invite = query.get('invite') || '';
  async function api(action, params = {}) {
    const r = await fetch('/api/service', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...params, action }),
      cache: 'no-store',
    });
    const data = await r.json().catch(() => ({ error: 'Could not load the workspace. Please retry.' }));
    if (r.status === 401 && action !== 'deleteAccount')
      location.replace(url('access', invite ? { invite } : {}));
    if (!r.ok || data.error) throw Error(data.error || 'Request failed. Please try again.');
    return data;
  }
  function message(text) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => ($('toast').hidden = true), 3200);
  }
  function dialog(title, html) {
    $('modalTitle').textContent = title;
    $('body').innerHTML = html + '<div id="error" role="alert" class="error"></div>';
    if (!modal.open) modal.showModal();
    modal.scrollTop = 0;
  }
  function form(title, body, task) {
    dialog(title, `<form id="act">${body}</form>`);
    $('act').onsubmit = async (e) => {
      e.preventDefault();
      const el = e.currentTarget,
        b = el.querySelector('button[type=submit]');
      if (b.disabled) return;
      b.disabled = true;
      $('error').textContent = '';
      const saved = b.textContent;
      b.textContent = 'Please wait…';
      try {
        await task(Object.fromEntries(new FormData(el)), el);
      } catch (err) {
        if ($('error')) $('error').textContent = err.message;
        else message(err.message);
      } finally {
        b.disabled = false;
        b.textContent = saved;
      }
    };
  }
  function showDashboard() {
    const active = cases.filter((x) => x.status !== 'resolved');
    const total =
      active.reduce((n, item) => n + Math.round(100 * ShortfallEngine.evaluate(item.data).amountToQuery), 0) /
      100;
    const waiting = active.filter((x) => x.status === 'waiting').length;
    const start = link('New review', '/review.html?new=1');
    main.innerHTML = `<div class="hero row"><div><div class="over">${roles[user.role]} workspace</div><h1>${buyer ? 'Payment <em>requests</em>' : user.role === 'accountant' ? 'Client <em>reviews</em>' : 'Payment <em>reviews</em>'}</h1>
   <p>${buyer ? 'Open a shared invoice and reply with your transfer details.' : user.role === 'accountant' ? 'Review deductions and resolve exceptions with your clients.' : 'Track incoming payments and follow up on differences.'}</p></div>
   <div class="layoutInline">${!buyer ? start : ''}${user.role !== 'exporter' ? btn('join', 'Join a case', 'mint') : ''}</div></div>
   <div class="stats"><div class="panel"><span>Active cases</span><strong>${active.length}</strong></div><div class="panel"><span>${buyer ? 'Awaiting reply' : 'Buyer replies'}</span><strong>${buyer ? waiting : active.filter((x) => x.status === 'replied').length}</strong></div><div class="panel"><span>${buyer ? 'Resolved cases' : 'Amount to query'}</span><strong>${buyer ? cases.length - active.length : usd(total)}</strong></div></div>
   <section class="panel"><div class="toolbar row"><h2>${buyer ? 'Shared cases' : 'All cases'}</h2><div class="actions"><input id="search" type="search" placeholder="Search invoice or buyer" aria-label="Search cases"><select id="statusFilter" aria-label="Case status"><option value="">All statuses</option>${Object.entries(
     status,
   )
     .map(([k, v]) => `<option value="${k}">${v[0]}</option>`)
     .join('')}</select></div></div><div id="rows"></div></section>
   <div class="workFooter"><p>${buyer ? 'Only invitations you accept appear here.' : 'Active totals exclude resolved cases. Figures are in USD.'}</p>${btn('refresh', 'Refresh cases', 'link')}</div>`;
    $('search').oninput = caseRows;
    $('statusFilter').onchange = caseRows;
    caseRows();
  }
  function caseRows() {
    const s = $('search').value.trim().toLowerCase(),
      f = $('statusFilter').value;
    const filtered = cases.filter(
      ({ data: d, status }) =>
        (!f || f === status) && [d.invoiceNo, d.buyer].join(' ').toLowerCase().includes(s),
    );
    if (!filtered.length) {
      $('rows').innerHTML =
        `<div class="empty"><h2>${cases.length ? 'No matching cases' : buyer ? 'Waiting for an invitation?' : 'Review your first payment'}</h2><p>${cases.length ? 'Clear your filters to see all cases.' : buyer ? 'Ask the exporter for a private case link. Open it directly or paste it here.' : 'Start with the fictional sample and save it to this workspace, or enter your own invoice.'}</p>${cases.length ? btn('clear', 'Clear filters') : buyer ? btn('join', 'Enter invitation', 'primary') : link('Try sample review', '/review.html')}</div>`;
      return;
    }
    $('rows').innerHTML =
      `<div class="caseRow caseHead"><span>Invoice</span><span>Status</span><span>${buyer ? 'Amount credited' : 'Amount to query'}</span><span>Last updated</span><span></span></div>` +
      filtered
        .map((item) => {
          const d = item.data;
          return `<a class="caseRow" href="${url('workspace', { id: item.id })}"><span><b>${escape(d.invoiceNo || 'Invoice')}</b><small>${escape(d.buyer || item.owner?.name)}</small></span><span>${pill(item.status)}</span><b>${buyer ? usd(d.credit) : item.status === 'resolved' ? 'Closed' : usd(ShortfallEngine.evaluate(d).amountToQuery)}</b><span>${date(item.updatedAt)}</span><span class="chev">›</span></a>`;
        })
        .join('');
  }
  function activity() {
    return [...c.events]
      .map(
        (
          e,
          i,
        ) => `<article class="event"><h3>${escape(eventLabels[e.type] || e.type)}</h3><small>${escape(e.name)} · ${date(e.at, true)}</small>
    ${e.message ? `<div class="note">${escape(e.message)}</div>` : ''}
    ${e.sent ? `<p class="small">Transfer date · ${date(e.sent)}</p>` : ''}
    ${e.evidence ? `<details><summary>Transfer evidence</summary><pre>${escape(e.evidence)}</pre></details>` : ''}
    ${!buyer && e.type === 'reply' && (e.sent || e.evidence) && c.status === 'replied' && i === c.events.findLastIndex((m) => m.type === 'reply') ? btn('apply', 'Review this evidence') : ''}</article>`,
      )
      .reverse()
      .join('');
  }
  function exportHistory() {
    const r = ShortfallEngine.evaluate(c.data);
    const lines = [
      'SHORTFALL   /   CASE HISTORY',
      [c.data.invoiceNo, c.data.buyer].filter(Boolean).join('   ·   '),
      'Status   ' + status[c.status][0],
      'Invoiced   ' + usd(c.data.invoice),
      'Credited   ' + usd(c.data.credit),
      'Payment gap   ' + usd(r.gap),
      ...(buyer
        ? []
        : [
            'Supported   ' + usd(r.explained),
            'Unresolved   ' + usd(r.unresolved),
            'Amount to query   ' + usd(r.amountToQuery),
          ]),
      r.reason,
      '',
      ...c.events.flatMap((e) => [
        date(e.at, true) + '   ·   ' + e.name + '   ·   ' + eventLabels[e.type],
        e.message,
        e.sent ? 'Transfer date   ' + date(e.sent) : '',
        '',
      ]),
      'Source documents and attached evidence are omitted from this export.',
    ];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
    a.download = 'Shortfall-case-history.txt';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function breakdown(r) {
    const series = [
      ['Supported', r.explained, '#69d6ae'],
      ['To query', r.amountToQuery, '#ffd291'],
      ['Unresolved', r.unresolved, '#c4d7fe'],
    ];
    const parts = series.filter((x) => x[1] > 0);
    if (!r.gap || buyer) return '';
    return `<section class="miniBalance"><div class="row"><h2>Payment gap</h2><strong>${usd(r.gap)}</strong></div>
    <div class="track" aria-hidden="true">${parts.map(([, v, color]) => `<div style="flex:${v};background:${color}"></div>`).join('')}</div>
    <div class="legend">${parts.map(([name, v, color]) => `<span><i style="background:${color}"></i>${name} <b>${usd(v)}</b></span>`).join('')}</div></section>`;
  }
  function detail() {
    const d = c.data,
      r = ShortfallEngine.evaluate(d),
      closed = c.status === 'resolved',
      owner = c.owner.id === user.id;
    const edit = link('Open payment review', url('review', { id: c.id }));
    const who = [c.owner, c.accountant, c.buyer]
      .filter(Boolean)
      .map(
        (a) =>
          `<div class="participants">${avatar(a.name)}<div><b>${escape(a.name)}</b><small>${roles[a.role]}${a.id === user.id ? ' · You' : ''}${a.id === c.owner.id ? ' · Owner' : ''}</small></div></div>`,
      )
      .join('');
    const latest = [...c.events].reverse().find((x) => x.type === 'reply');
    const title = closed
      ? 'Case resolved'
      : buyer
        ? 'Respond to the exporter'
        : c.status === 'replied'
          ? 'Review the buyer’s reply'
          : c.status === 'waiting'
            ? 'Waiting for the buyer'
            : r.unresolved
              ? 'Request supporting evidence'
              : r.amountToQuery
                ? 'Review the difference'
                : 'Deductions supported';
    const desc = closed
      ? 'The case is closed. The history and calculations remain available.'
      : buyer
        ? 'Share the transfer date and relevant payment details. Keep bank account numbers out of your reply.'
        : c.status === 'replied'
          ? 'Check the latest evidence before updating the review or marking this case resolved.'
          : c.status === 'waiting'
            ? 'The payment review will stay open until you resolve it.'
            : r.unresolved
              ? `${usd(r.unresolved)} still needs supporting information.`
              : r.amountToQuery
                ? `Check ${usd(r.amountToQuery)} with the buyer before making an adjustment.`
                : 'All deductions match the terms entered. Record how you resolved this case.';
    const first = buyer
      ? btn('reply', 'Reply with evidence', 'primary')
      : c.status === 'replied' && latest && (latest.sent || latest.evidence)
        ? btn('apply', 'Review evidence', 'primary')
        : btn(
            'request',
            c.buyer ? 'Message buyer' : c.status === 'waiting' ? 'Replace buyer link' : 'Invite buyer',
            'primary',
          );
    main.innerHTML = `${back}<section class="caseTop row"><div><h1>${escape(d.invoiceNo || 'Payment review')}</h1><p>${escape(d.buyer || c.owner.name)} ${pill(c.status)}</p></div>
    <div class="actions">${buyer ? '' : edit}${btn('refresh', 'Refresh')}</div></section>
    <div class="detail"><div class="stack">${breakdown(r)}<section class="replybox"><h2>${title}</h2><p class="small">${desc}</p>
      <div class="layoutInline">${!closed ? first : ''}${buyer ? '' : closed ? btn('reopen', 'Reopen case') : btn('resolve', 'Resolve case')}</div></section>
    <section class="panel"><div class="panelHead"><h2>Case activity</h2>${btn('history', 'Export history', 'link')}</div><div class="events">${activity()}</div></section></div>
    <aside class="stack"><section class="panel inset"><h2>Payment details</h2>
     ${kv('Invoice', usd(d.invoice))}${kv('Amount credited', usd(d.credit))}${kv('Payment gap', usd(r.gap))}${kv('Bank fee', usd(d.fee))}${kv('Claimed discount', usd(r.discount))}${kv('Condition', { sent: 'Sent by', received: 'Received by', unclear: 'Unclear' }[d.basis] + ' · ' + date(d.deadline))}${kv('Transfer date', date(d.sent))}${kv('Credit date', date(d.received))}
     ${buyer ? '' : kv('Unresolved', usd(r.unresolved)) + kv('Amount to query', usd(r.amountToQuery))}<p class="small">${escape(r.reason)}</p>
    </section><section class="panel inset"><h2>Participants</h2>${who}
    ${!buyer && !closed ? `<div class="layoutInline">${owner && !c.accountant ? btn('accountant', 'Invite accountant') : ''}${c.buyer && c.status === 'replied' && (latest?.sent || latest?.evidence) ? btn('request', 'Message buyer') : ''}</div>` : ''}</section></aside></div>
    <div class="workFooter">${back}${owner ? btn('delete', 'Delete case', 'link danger') : ''}</div>`;
  }
  function showInvite(code) {
    const href = location.origin + url('workspace', { invite: code });
    dialog(
      'Invitation ready',
      `<p>Share this private, single-use link directly with the intended ${code.startsWith('buyer.') ? 'buyer' : 'accountant'}. It expires in seven days. No email was sent.</p>
  <label class="label">Invitation link<input id="inviteLink" readonly value="${escape(href)}"></label><div class="end">${btn('close', 'Done')}${btn('copy', 'Copy link', 'copy primary')}</div>`,
    );
  }
  function join(code) {
    const role = code.split('.')[0];
    if (code && Object.hasOwn(roles, role) && role !== user.role) {
      dialog(
        'Use your ' + role + ' account',
        `<p>This invitation requires ${role === 'buyer' ? 'a buyer' : 'an accountant'} account. You’re signed in as ${escape(user.username)}.</p>${buttonRow(btn('switch', 'Switch account', 'primary'))}`,
      );
      invite = code;
      return;
    }
    form(
      'Join a shared case',
      `<p>By joining, your display name and role will be visible to the participants. Only accept a link you trust.</p><label class="label">Invitation link or code<input name="code" required maxlength="1200" value="${escape(code)}"></label>${submit('Accept invitation')}`,
      async (data) => {
        let code = data.code.trim();
        if (code.startsWith('http')) code = new URL(code).searchParams.get('invite') || '';
        const result = await api('accept', { code });
        location.replace(url('workspace', { id: result.case.id }));
      },
    );
  }
  async function change(action, data) {
    const result = await api(action, { id: c.id, version: c.version, ...data });
    if (action === 'delete') {
      location.replace('/workspace.html');
      return;
    }
    c = result.case;
    detail();
    if (result.code) showInvite(result.code);
    else {
      modal.close();
      message(
        {
          apply: 'Evidence applied',
          update: 'Review updated',
          resolve: 'Case resolved',
          reopen: 'Case reopened',
          reply: 'Reply shared',
          request: 'Request posted',
        }[action] || 'Saved',
      );
    }
  }
  function request(role) {
    const r = ShortfallEngine.evaluate(c.data),
      accountant = role === 'accountant',
      inviting = accountant || !c.buyer;
    const saved = 'shortfall-draft-' + c.id;
    const question = r.unresolved
      ? 'Could you provide a transfer confirmation and a breakdown of the deductions?'
      : r.amountToQuery
        ? `Could you check the ${usd(r.amountToQuery)} difference and confirm how you calculated the deductions?`
        : 'Could you confirm the payment details for our records?';
    const draft = accountant
      ? 'Please review the payment terms and deductions.'
      : sessionStorage.getItem(saved) ||
        `Thank you for your payment of ${usd(c.data.credit)}${c.data.invoiceNo ? ' against ' + c.data.invoiceNo : ''}. ${question}`;
    const text = accountant
      ? 'Your accountant will be able to read the source documents, edit payment details, contact the buyer and resolve this case.'
      : inviting
        ? 'The buyer will see the payment details, this message and the participant names. Source documents and private notes stay with the review team.'
        : 'This message will appear in the buyer’s case activity. No email will be sent.';
    form(
      inviting ? 'Invite ' + role : 'Message the buyer',
      `<p>${text}</p><label class="label">Message<textarea rows="6" name="message" maxlength="2000" required>${escape(draft)}</textarea></label>
  ${inviting ? '<div class="advice">Creating a new invitation replaces any unused link for this role. Share it only with the intended person.</div>' : ''}
  ${submit(inviting ? 'Create private link' : 'Post request')}`,
      async (data) => {
        await change(inviting ? 'invite' : 'request', { role, message: data.message });
        if (!accountant) sessionStorage.removeItem(saved);
      },
    );
  }
  function reply() {
    let busy = false;
    form(
      'Reply to payment request',
      `<p>The case owner and their accountant will see your response. Remove private banking details from the text before posting.</p>
    <label class="label">Your message<textarea name="message" rows="3" required maxlength="2000"></textarea></label>
    <label class="label gapTop">Transfer date, if known<input type="date" name="sent" min="1900-01-01" max="2200-12-31"></label>
    <label class="label gapTop">Read transfer confirmation (optional)<input id="proofFile" type="file" accept=".pdf,.txt"></label><div id="readStatus" role="status" class="advice"></div>
    <label class="label gapTop">Supporting text (optional)<textarea rows="4" name="evidence" maxlength="20000"></textarea></label>${submit('Post reply')}`,
      (data) => {
        if (busy) throw Error('Please wait while we read the file.');
        return change('reply', data);
      },
    );
    const f = $('act'),
      state = $('readStatus');
    $('proofFile').onchange = async (ev) => {
      if (!ev.target.files.length) return;
      busy = true;
      ev.target.disabled = true;
      state.textContent = 'Reading…';
      try {
        const text = await ShortfallFiles.read(ev.target.files[0]);
        if (text.length > 20000) throw Error('Paste a shorter excerpt under 20,000 characters.');
        f.elements.evidence.value = text;
        const parsed = ShortfallExtract.parse(text, 'buyer');
        f.elements.sent.value = parsed.sent || '';
        state.textContent = 'Verify the date and text below. Only the reviewed text will be shared.';
      } catch (e) {
        state.textContent = e.message;
      } finally {
        busy = false;
        ev.target.disabled = false;
      }
    };
  }
  function evidence() {
    const item = [...c.events].reverse().find((e) => e.type === 'reply');
    const extracted = ShortfallExtract.parse(item.evidence || '', 'buyer');
    const proposed = item.sent || extracted.sent || c.data.sent;
    form(
      'Review buyer evidence',
      `<p>The original reply stays in the case activity. Confirm the date and the supporting text to add to the review.</p>
    <div class="message">${escape(item.message)}</div>
    <label class="label">Transfer date<input name="sent" type="date" value="${escape(proposed)}"></label>
    <label class="label gapTop">Evidence to append<textarea name="evidence" rows="4" maxlength="20000">${escape(item.evidence || item.message)}</textarea></label>
    <div id="impact" class="notice"></div>${submit('Apply to review')}`,
      async (data) => {
        const next = { ...c.data, sent: data.sent };
        ShortfallEngine.evaluate(next);
        const previous = c.docs.buyer || '';
        const notes = data.evidence.trim();
        const text =
          notes && !previous.includes(notes) ? [previous, notes].filter(Boolean).join('\n\n') : previous;
        if (text.length > 50000) throw Error('Shorten the evidence before saving.');
        await change('update', { data: next, docs: { ...c.docs, buyer: text }, reviewEvidence: true });
      },
    );
    const input = $('act').elements.sent;
    const preview = () => {
      try {
        const r = ShortfallEngine.evaluate({ ...c.data, sent: input.value });
        $('impact').textContent = `${r.reason} Amount to query after review · ${usd(r.amountToQuery)}.`;
      } catch (e) {
        $('impact').textContent = e.message;
      }
    };
    input.onchange = preview;
    preview();
  }
  function closeCase(action) {
    const resolve = action === 'resolve';
    form(
      resolve ? 'Resolve case' : 'Reopen case',
      `<p>${resolve ? 'This marks the review complete and voids unused invitations. It does not post a payment or change your accounts.' : 'Participants can resume the review and add new evidence.'}</p>
    <label class="label">Private note for the review team<textarea name="message" rows="4" maxlength="2000" placeholder="${resolve ? 'How was the difference settled?' : 'What needs another look?'}"></textarea></label>${submit(resolve ? 'Resolve case' : 'Reopen case')}`,
      (data) => change(action, data),
    );
  }
  function account() {
    dialog(
      'Your account',
      `${kv('Display name', user.name)}${kv('Username', user.username)}${kv('Role', roles[user.role])}
  <div class="end">${btn('deleteAccount', 'Delete account', 'danger')}${btn('logout', 'Sign out', 'primary')}</div>`,
    );
  }
  function actionError(e) {
    if (modal.open && $('error')) $('error').textContent = e.message;
    else message(e.message);
  }
  async function act(action) {
    switch (action) {
      case 'close':
        modal.close();
        break;
      case 'account':
        account();
        break;
      case 'history':
        exportHistory();
        break;
      case 'logout':
      case 'switch':
        await api('logout');
        sessionStorage.clear();
        location.replace(action === 'switch' ? url('access', { invite }) : '/');
        break;
      case 'deleteAccount':
        form(
          'Delete account',
          `<p>Delete your own cases first. Deleting your account ends your access. Replies and activity in another person’s case stay with that case.</p><label class="label">Confirm your password<input type="password" name="password" autocomplete="current-password" required></label>${submit('Permanently delete account', 'danger primary')}`,
          async (d) => {
            await api('deleteAccount', d);
            sessionStorage.clear();
            location.replace('/');
          },
        );
        break;
      case 'delete':
        form(
          'Delete this case?',
          `<p>This permanently removes the case, supporting records and shared activity for all participants.</p>${submit('Delete case', 'danger primary')}`,
          () => change('delete'),
        );
        break;
      case 'clear':
        $('search').value = '';
        $('statusFilter').value = '';
        caseRows();
        break;
      case 'refresh':
        location.reload();
        break;
      case 'join':
        join('');
        break;
      case 'request':
        request('buyer');
        break;
      case 'accountant':
        request('accountant');
        break;
      case 'reply':
        reply();
        break;
      case 'apply':
        evidence();
        break;
      case 'resolve':
      case 'reopen':
        closeCase(action);
        break;
      case 'copy': {
        const el = $('inviteLink');
        el.select();
        try {
          await navigator.clipboard.writeText(el.value);
          $('error').style.color = 'var(--green)';
          $('error').textContent = 'Link copied.';
        } catch {
          $('error').textContent = 'Copy the selected invitation link.';
        }
        break;
      }
    }
  }
  document.addEventListener('click', (ev) => {
    const key = ev.target.closest('[data-action]')?.dataset.action;
    if (key) act(key).catch(actionError);
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  async function start() {
    user = (await api('session')).user;
    if (!user) {
      location.replace(url('access', invite ? { invite, role: invite.split('.')[0] } : {}));
      return;
    }
    buyer = user.role === 'buyer';
    if (buyer) document.querySelector('.demo').hidden = true;
    $('me').innerHTML = avatar(user.name) + '<b>' + escape(user.name) + '</b>';
    $('me').hidden = false;
    const id = query.get('id');
    if (id) {
      c = (await api('get', { id })).case;
      detail();
      if (query.get('request')) {
        history.replaceState(null, '', url('workspace', { id }));
        if (!buyer && c.status !== 'resolved') request('buyer');
      }
    } else {
      cases = (await api('list')).cases;
      showDashboard();
      if (invite) {
        history.replaceState(null, '', '/workspace.html');
        join(invite);
      }
    }
  }
  start().catch((err) => {
    main.innerHTML = `<div class="panel empty"><h2>Unable to open this workspace</h2><p>${escape(err.message)}</p>${link('All cases', '/workspace.html')} ${btn('refresh', 'Retry')}</div>`;
  });
})();
