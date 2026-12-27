'use strict';
const { evaluate } = require('../public/engine');
const { check, field, record, token, digest, equal } = require('./common');

const missing = 'This case is unavailable or has not been shared with you.';
const invalid = 'This invitation is invalid, expired, replaced or already used.';
const stale = 'This case changed. Reload it before saving your changes.';
const forbidden = 'Your role cannot perform this action.';
const allowed = ['get', 'update', 'invite', 'request', 'reply', 'resolve', 'reopen', 'delete'];

function readDate(raw) {
  const value = field(raw, 'a date', 10, false);
  if (!value) return '';
  const time = Date.parse(value + 'T00:00:00Z');
  check(
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(time) &&
      new Date(time).toISOString().slice(0, 10) === value &&
      value >= '1900-01-01' &&
      value <= '2200-12-31',
    400,
    'Enter a valid date between 1900 and 2200.',
  );
  return value;
}
function fields({ data: input, docs = {} }) {
  check(record(input) && record(docs), 400, 'Check the invoice fields and documents.');
  const data = {
    invoiceNo: field(input.invoiceNo, 'invoice number', 80, false),
    buyer: field(input.buyer, 'buyer name', 120, false),
    feeBearer: input.feeBearer,
    basis: input.basis,
    deadline: readDate(input.deadline),
    sent: readDate(input.sent),
    received: readDate(input.received),
  };
  for (const key of ['invoice', 'fee', 'credit', 'discountPct']) {
    const n = input[key];
    check(
      (typeof n === 'string' || typeof n === 'number') && String(n).length <= 22 && Number(n) <= 999999999.99,
      400,
      'Check the amounts and discount percentage.',
    );
    data[key] = n;
  }
  try {
    evaluate(data);
  } catch (e) {
    check(false, 400, e.message);
  }
  for (const key of ['invoice', 'fee', 'credit', 'discountPct']) data[key] = Number(data[key]);
  const clean = {};
  for (const k of ['invoice', 'bank', 'buyer']) clean[k] = field(docs[k], k + ' document', 50000, false);
  return { data, docs: clean };
}
const person = ({ id, name, role }) => ({ id, name, role });
const isOwner = (c, u) => c.owner.id === u.id;
const isReviewer = (c, u) => isOwner(c, u) || c.accountant?.id === u.id;
const isMember = (c, u) => isReviewer(c, u) || c.buyer?.id === u.id;
function log(c, type, u, message, extra = {}) {
  c.version = token(16);
  c.updatedAt = new Date().toISOString();
  c.events.push({ type, at: c.updatedAt, name: u.name, message, ...extra });
}
function view(c, user, summary = false) {
  check(isMember(c, user), 404, missing);
  // Never spread a storage record onto a client response. Invitation hashes, roles,
  // buyer-visible messages and private reviewer notes have different lifetimes.
  const { id, version, data, status, createdAt, updatedAt, owner, buyer, accountant } = c;
  const out = { id, version, data, status, createdAt, updatedAt, owner, buyer, accountant, events: [] };
  if (summary) return out;
  if (isReviewer(c, user)) out.docs = c.docs;
  for (const event of c.events) {
    const { type, at, name, message } = event;
    if (isReviewer(c, user) || type === 'reply' || type === 'request') {
      const item = { type, at, name, message };
      if (type === 'reply') Object.assign(item, { sent: event.sent, evidence: event.evidence });
      out.events.push(item);
    } else if (type === 'resolve' || type === 'reopen') {
      out.events.push({ type, at, name, message: type === 'resolve' ? 'Case resolved.' : 'Case reopened.' });
    }
  }
  return out;
}

async function list(store, row) {
  const { user, shared } = row.account;
  const cases = row.account.cases.map((c) => view(c, user, true));
  const sources = [...new Set(shared.map((r) => r.owner))];
  for (let i = 0; i < sources.length; i += 4) {
    const owners = await Promise.all(sources.slice(i, i + 4).map((id) => store.read(id)));
    for (const owner of owners) {
      for (const c of owner?.account.cases || []) {
        if (isMember(c, user)) cases.push(view(c, user, true));
      }
    }
  }
  cases.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { cases };
}

async function accept(store, row, body) {
  const { user, shared } = row.account;
  const match = /^(buyer|accountant)\.([\w-]{22})\.([a-f0-9]{64})\.([\w-]{43})$/.exec(
    field(body.code, 'an invite code', 180),
  );
  check(match, 400, invalid);
  const [, role, id, owner, secret] = match;
  check(role === user.role, 403, 'Sign in with a ' + role + ' account to accept this invitation.');
  check(owner !== row.id, 403, 'The owner cannot accept their own invitation.');
  const target = await store.read(owner);
  const c = target?.account.cases.find((item) => item.id === id);
  const invite = c?.invites[role];
  check(
    c &&
      !c[role] &&
      c.status !== 'resolved' &&
      invite &&
      invite.expires > Date.now() &&
      equal(invite.hash, digest(secret)),
    410,
    invalid,
  );
  // Index first. It grants no rights. Only the single conditional owner write below can
  // grant membership and consume the invitation atomically, even if two people click.
  if (!shared.some((r) => r.id === id)) {
    check(shared.length < 100, 409, 'This account has reached the shared-case limit.');
    shared.push({ id, owner });
    await store.write(row);
  }
  c[role] = person(user);
  delete c.invites[role];
  if (role === 'buyer') {
    c.events.push({ type: 'request', at: invite.at, name: invite.name, message: invite.message });
    c.events.sort((a, b) => a.at.localeCompare(b.at));
  }
  log(c, 'accept', user, 'Joined the case as ' + role + '.');
  await store.write(target);
  return { case: view(c, user) };
}

async function caseAction(store, row, body) {
  const { action } = body,
    { user, cases, shared } = row.account;
  if (action === 'list') return list(store, row);
  if (action === 'accept') return accept(store, row, body);
  if (action === 'create') {
    check(user.role !== 'buyer', 403, forbidden);
    check(cases.length < 100, 409, 'Delete an old case before creating a new one.');
    const c = {
      id: token(16),
      ...fields(body),
      owner: person(user),
      accountant: null,
      buyer: null,
      status: 'open',
      events: [],
      invites: {},
      createdAt: new Date().toISOString(),
    };
    log(c, 'create', user, 'Created the case.');
    cases.push(c);
    await store.write(row);
    return { case: view(c, user) };
  }
  check(allowed.includes(action), 400, 'Unknown action.');
  const id = field(body.id, 'a case ID', 80);
  const reference = shared.find((r) => r.id === id);
  const target = reference ? await store.read(reference.owner) : row;
  const c = target?.account.cases.find((item) => item.id === id);
  check(c && isMember(c, user), 404, missing);
  if (action === 'get') return { case: view(c, user) };
  check(action === 'reply' ? c.buyer?.id === user.id : isReviewer(c, user), 403, forbidden);
  check(body.version === c.version, 409, stale);
  if (action === 'delete') {
    check(isOwner(c, user), 403, forbidden);
    target.account.cases = target.account.cases.filter((item) => item.id !== id);
    await store.write(target);
    return { deleted: true };
  }
  check(
    action === 'reopen' ? c.status === 'resolved' : c.status !== 'resolved',
    409,
    'Check the case status. Reopen a resolved case before making changes.',
  );
  const message = field(body.message, 'a message', 2000, ['request', 'reply'].includes(action));
  let code;
  switch (action) {
    case 'update':
      Object.assign(c, fields(body));
      if (body.reviewEvidence === true && c.status === 'replied') {
        c.status = 'open';
        log(c, 'update', user, 'Reviewed the buyer’s evidence and recalculated the payment difference.');
      } else {
        log(c, 'update', user, 'Updated the review fields and supporting records.');
      }
      break;
    case 'invite': {
      const { role } = body;
      check(role === 'buyer' || role === 'accountant', 400, 'Choose a buyer or accountant.');
      check(role === 'buyer' || isOwner(c, user), 403, forbidden);
      check(!c[role], 409, 'A ' + role + ' has already joined this case.');
      const secret = token();
      code = [role, id, target.id, secret].join('.');
      if (role === 'buyer') c.status = 'waiting';
      const note =
        message || (role === 'buyer' ? 'Please review the payment details.' : 'Please review this case.');
      log(c, 'invite', user, 'Created a single-use invitation for the ' + role + '.');
      c.invites[role] = {
        hash: digest(secret),
        expires: Date.now() + 604800000,
        at: c.updatedAt,
        name: user.name,
        message: note,
      };
      if (role === 'accountant') c.events[c.events.length - 1].message += ' ' + note;
      break;
    }
    case 'request':
      check(c.buyer, 409, 'The buyer needs to accept an invitation first.');
      c.status = 'waiting';
      log(c, 'request', user, message);
      break;
    case 'reply':
      c.status = 'replied';
      log(c, 'reply', user, message, {
        sent: readDate(body.sent),
        evidence: field(body.evidence, 'evidence', 20000, false),
      });
      break;
    case 'resolve':
      c.status = 'resolved';
      c.invites = {};
      log(c, 'resolve', user, message || 'Marked as resolved.');
      break;
    case 'reopen':
      c.status = 'open';
      log(c, 'reopen', user, message || 'Reopened the case.');
      break;
  }
  await store.write(target);
  return { case: view(c, user), ...(code ? { code } : {}) };
}
module.exports = { caseAction };
