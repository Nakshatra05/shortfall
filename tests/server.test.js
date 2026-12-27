'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { devServer, localStore } = require('../lib/dev');
const { createService } = require('../lib/service');
const { samples } = require('../public/extract');

const data = {
  invoiceNo: 'INV-1042',
  buyer: 'Alder & Finch',
  invoice: '10000',
  credit: 9770,
  fee: 30,
  discountPct: 2,
  basis: 'sent',
  feeBearer: 'seller',
  deadline: '2026-03-10',
  sent: '',
  received: '2026-03-12',
  untrusted: 'not part of the contract',
};
const example = {
  data,
  docs: { ...samples, invoice: 'Reviewer document', extra: 'not part of the contract' },
};
const password = 'Example_only_12345';
const ref = (c) => ({ id: c.id, version: c.version });

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, 'server-temp-'));
  const server = devServer(dir);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    for (const file of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, file));
    fs.rmdirSync(dir);
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  function client(initialCookie = '') {
    let cookie = initialCookie;
    async function call(action, fields = {}, status = 200, headers = {}) {
      const res = await fetch(origin + '/api/service', {
        method: 'POST',
        headers: { origin, cookie, 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ action, ...fields }),
      });
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
      const body = await res.json();
      assert.equal(res.status, status, action + ': ' + (body.error || 'unexpected status'));
      if (status >= 400) assert.deepEqual(Object.keys(body), ['error']);
      const updated = res.headers.get('set-cookie');
      if (updated) {
        assert.match(updated, /HttpOnly; SameSite=Lax/);
        cookie = updated.split(';')[0];
      }
      return body;
    }
    call.cookie = () => cookie;
    call.register = (username, role, status = 200) =>
      call('register', { username, password, role, name: username }, status);
    return call;
  }
  return { client, dir, origin };
}

test('service requires same-origin JSON and local server isolates private files', async (t) => {
  const { client, origin } = await fixture(t);
  const guest = client();
  await guest('session', {}, 403, { origin: 'https://invalid.example' });
  await guest('session', {}, 403, { 'sec-fetch-site': 'cross-site' });
  await guest('session', {}, 415, { 'content-type': 'text/plain' });
  await guest('session', { payload: 'x'.repeat(1000000) }, 413);
  await guest('list', {}, 401);
  assert.deepEqual(await guest('session'), { user: null });
  assert.equal((await fetch(origin + '/api/service')).status, 405);
  assert.equal((await fetch(origin + '/lib/dev.js')).status, 404);
  assert.equal((await fetch(origin + '/engine.js')).status, 200);
});

test('authentication, uniqueness, server-side session revocation and account erasure', async (t) => {
  const { client, dir } = await fixture(t);
  const a = client(),
    second = client();
  await a.register('bad name', 'buyer', 400);
  await a.register('somebody', 'admin', 400);
  await a('register', { username: 'somebody', name: 'Name', password: 'short', role: 'exporter' }, 400);
  const { user } = await a.register('Owner_99', 'exporter');
  assert.deepEqual(user, { name: 'Owner_99', username: 'owner_99', id: user.id, role: 'exporter' });
  await second.register('owner_99', 'buyer', 409);
  assert.deepEqual((await a('session')).user, user);
  const old = client(a.cookie());
  const stored = fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8');
  assert.equal(stored.includes(password), false);
  assert.equal(stored.includes(a.cookie().split('.')[1]), false);
  await second('login', { username: 'OWNER_99', password: 'not-the-password' }, 401);
  assert.deepEqual(await second('login', { username: 'OWNER_99', password }), { user });
  await a('logout');
  assert.deepEqual(await old('session'), { user: null });
  assert.deepEqual(await second('session'), { user });
  await second('deleteAccount', { password: 'invalid_password' }, 401);
  assert.deepEqual(await second('deleteAccount', { password }), { user: null });
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.notEqual((await a.register('Owner_99', 'buyer')).user.id, user.id);
});

test('owner, accountant and buyer cooperate with private records, approved evidence and one-use links', async (t) => {
  const { client } = await fixture(t);
  const owner = client(),
    accountant = client(),
    buyer = client(),
    other = client();
  await owner.register('owner', 'exporter');
  await accountant.register('reviewer', 'accountant');
  await buyer.register('buyer', 'buyer');
  await other.register('other', 'buyer');
  await buyer('create', example, 403);
  await owner('create', { ...example, data: { ...data, credit: 9900 } }, 400);
  await owner('create', { ...example, docs: { buyer: 'x'.repeat(50001) } }, 400);
  let c = (await owner('create', { ...example, status: 'resolved', buyer: { id: 'malicious' } })).case;
  const id = c.id;
  assert.equal(c.status, 'open');
  assert.equal(c.data.invoice, 10000);
  assert.equal(c.data.untrusted, undefined);
  assert.equal(c.docs.extra, undefined);
  assert.equal(c.buyer, null);
  await owner('deleteAccount', { password }, 409);
  await accountant('get', { id }, 404);
  await buyer('get', { id }, 404);
  const ai = await owner('invite', { ...ref(c), role: 'accountant', message: 'internal accounting note' });
  await buyer('accept', { code: ai.code }, 403);
  c = (await accountant('accept', { code: ai.code })).case;
  assert.equal(c.docs.invoice, 'Reviewer document');
  await accountant('accept', { code: ai.code }, 410);
  await accountant('delete', ref(c), 403);
  await accountant('invite', { ...ref(c), role: 'accountant' }, 403);
  const first = await accountant('invite', { ...ref(c), role: 'buyer', message: 'obsolete request' });
  const next = await owner('invite', { ...ref(first.case), role: 'buyer', message: 'Proof needed' });
  await buyer('accept', { code: first.code }, 410);
  assert.deepEqual(await buyer('list'), { cases: [] });
  c = (await buyer('accept', { code: next.code })).case;
  assert.equal(c.status, 'waiting');
  assert.equal(c.docs, undefined);
  assert.deepEqual(
    c.events.map((e) => e.message),
    ['Proof needed'],
  );
  await other('accept', { code: next.code }, 410);
  await other('get', { id }, 404);
  await buyer('update', { ...ref(c), ...example }, 403);
  await buyer('delete', ref(c), 403);
  await buyer('resolve', ref(c), 403);
  await owner('reply', { ...ref(c), message: 'No buyer here' }, 403);
  await buyer('reply', { ...ref(c), message: 'Proof', sent: '2026-02-30' }, 400);
  const reply = { message: 'Transfer made', evidence: 'Bank confirmation provided', sent: '2026-03-09' };
  c = (await buyer('reply', { ...ref(c), ...reply })).case;
  assert.equal(c.status, 'replied');
  assert.equal(c.data.sent, '');
  c = (await accountant('get', { id })).case;
  assert.equal(c.events.at(-1).evidence, reply.evidence);
  assert.equal(c.events.at(-1).sent, reply.sent);
  await owner('update', { ...ref(next.case), ...example }, 409);
  c = (
    await accountant('update', {
      ...ref(c),
      ...example,
      reviewEvidence: true,
      data: { ...data, sent: reply.sent },
    })
  ).case;
  assert.equal(c.data.sent, reply.sent);
  assert.equal(c.status, 'open');
  assert.match(c.events.at(-1).message, /recalculated/);
  c = (await accountant('request', { ...ref(c), message: 'Confirm reference' })).case;
  c = (await buyer('reply', { ...ref(c), message: 'Confirmed' })).case;
  c = (await accountant('resolve', { ...ref(c), message: 'internal resolution' })).case;
  assert.equal(c.status, 'resolved');
  await buyer('reply', { ...ref(c), message: 'More' }, 409);
  const visible = JSON.stringify(await buyer('get', { id }));
  assert.doesNotMatch(visible, /internal|Reviewer document|obsolete|invites|hash|password|sessions|username/);
  c = (await owner('reopen', { ...ref(c), message: 'internal reopening' })).case;
  assert.equal(c.status, 'open');
  for (const who of [owner, buyer, accountant]) {
    const { cases } = await who('list');
    assert.deepEqual(
      cases.map((r) => r.id),
      [id],
    );
    assert.equal(cases[0].docs, undefined);
  }
  assert.deepEqual(await owner('delete', ref(c)), { deleted: true });
  for (const who of [buyer, accountant, owner]) {
    await who('get', { id }, 404);
    assert.deepEqual(await who('list'), { cases: [] });
  }
  await owner('deleteAccount', { password });
  assert.deepEqual(await buyer('list'), { cases: [] });
});

test('duplicate creates of an account cannot overwrite, version races reject a stale edit', async (t) => {
  const { client, dir } = await fixture(t);
  const owner = client();
  await owner.register('accountant', 'accountant');
  const rowId = fs.readdirSync(dir)[0].split('.')[0];
  const local = localStore(dir);
  const a = local.read(rowId),
    b = local.read(rowId);
  assert.throws(() => local.write({ ...a, etag: null }), /workspace changed/);
  a.account.attempts = 2;
  local.write(a);
  assert.throws(() => local.write(b), /workspace changed/);
  assert.throws(() => local.remove(b), /workspace changed/);
  const { case: original } = await owner('create', example);
  await owner('update', { ...ref(original), ...example });
  await owner('update', { ...ref(original), ...example }, 409);
});

test('production transport enforces HTTPS origin and __Host- cookie with a local-only test adapter', async (t) => {
  const { dir } = await fixture(t);
  const handler = createService(localStore(dir));
  const headers = {};
  const res = {
    setHeader: (key, value) => {
      headers[key] = value;
    },
    end() {},
  };
  const req = {
    headers: { host: 'demo.example', origin: 'http://demo.example', 'content-type': 'application/json' },
    body: { action: 'register', name: 'Demo', username: 'demo', password, role: 'buyer' },
    method: 'POST',
    socket: { remoteAddress: '127.0.0.1' },
  };
  await handler(req, res);
  assert.equal(res.statusCode, 403);
  req.headers.origin = 'https://demo.example';
  await handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.match(
    headers['Set-Cookie'],
    /^__Host-shortfall=.*; HttpOnly; SameSite=Lax; Max-Age=604800; Secure$/,
  );
});
