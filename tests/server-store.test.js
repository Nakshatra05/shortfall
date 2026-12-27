'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { privateStore } = require('../lib/store');
const { caseAction } = require('../lib/cases');
const { digest } = require('../lib/common');
const { setImmediate: turn } = require('node:timers/promises');

// This test double never calls the network, even if a developer has a token configured.
function memoryBlob() {
  const records = new Map();
  class BlobPreconditionFailedError extends Error {}
  function checkKey(key, options) {
    assert.match(key, /^shortfall\/v1\/accounts\/[a-f0-9]{64}\.json$/);
    assert.equal(options.token, 'test-only');
  }
  function match(row, options) {
    if (!row || row.etag !== options.ifMatch) throw new BlobPreconditionFailedError();
  }
  return {
    BlobPreconditionFailedError,
    async get(key, options) {
      checkKey(key, options);
      assert.equal(options.access, 'private');
      assert.equal(options.useCache, false);
      assert.equal(options.headers['Accept-Encoding'], 'identity');
      const stored = records.get(key);
      if (!stored) return null;
      return { statusCode: 200, blob: { etag: stored.etag }, stream: new Response(stored.json).body };
    },
    async put(key, json, options) {
      checkKey(key, options);
      assert.equal(options.access, 'private');
      assert.equal(options.addRandomSuffix, false);
      await turn();
      if (options.allowOverwrite) match(records.get(key), options);
      else if (records.has(key)) throw new Error('Duplicate');
      const etag = '"' + digest(json) + '"';
      records.set(key, { json, etag });
      return { etag };
    },
    async del(key, options) {
      checkKey(key, options);
      match(records.get(key), options);
      records.delete(key);
    },
  };
}

async function add(store, name, role) {
  const row = {
    id: digest(name),
    etag: null,
    account: { user: { id: name, name, role }, shared: [], cases: [] },
  };
  await store.write(row);
  return row;
}

test('private storage adapter bypasses caches and protects creates, edits and erasure against overlaps', async () => {
  const store = privateStore(memoryBlob(), 'test-only');
  const row = await add(store, 'Owner', 'exporter');
  await assert.rejects(add(store, 'Owner', 'buyer'), { status: 409 });
  const first = await store.read(row.id);
  const second = await store.read(row.id);
  second.account.user.name = 'Changed';
  await store.write(second);
  await assert.rejects(store.write(first), { status: 409 });
  await assert.rejects(store.remove(first), { status: 409 });
  assert.equal((await store.read(row.id)).account.user.name, 'Changed');
  await store.remove(second);
  assert.equal(await store.read(row.id), null);
});

test('contested invitation has exactly one winner even with simultaneous reads, and expired links are denied', async () => {
  const store = privateStore(memoryBlob(), 'test-only');
  const row = await add(store, 'Seller', 'exporter');
  const buyers = [await add(store, 'First', 'buyer'), await add(store, 'Second', 'buyer')];
  const { case: c } = await caseAction(store, row, {
    action: 'create',
    data: { invoice: 100, credit: 95, fee: 5, discountPct: 0, basis: 'unclear', feeBearer: 'seller' },
  });
  const id = c.id;
  const { code } = await caseAction(store, row, { action: 'invite', id, version: c.version, role: 'buyer' });
  const result = await Promise.allSettled(
    buyers.map((r) => caseAction(store, r, { action: 'accept', code })),
  );
  assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = result.findIndex((r) => r.status === 'rejected');
  assert.equal(result[failed].reason.status, 409);
  assert.deepEqual(await caseAction(store, buyers[failed], { action: 'list' }), { cases: [] });
  await assert.rejects(caseAction(store, buyers[failed], { action: 'get', id }), { status: 404 });
  const current = await store.read(row.id);
  const { code: review } = await caseAction(store, current, {
    action: 'invite',
    id,
    version: current.account.cases[0].version,
    role: 'accountant',
  });
  current.account.cases[0].invites.accountant.expires = Date.now() - 1;
  await store.write(current);
  const auditor = await add(store, 'Reviewer', 'accountant');
  await assert.rejects(caseAction(store, auditor, { action: 'accept', code: review }), { status: 410 });
});
