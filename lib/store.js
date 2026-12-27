'use strict';
const blob = require('@vercel/blob');
const { check, conflict } = require('./common');

// Each owner's small workspace is one private, versioned object. Invitation redemption,
// case changes and session revocation all use compare-and-swap on the authoritative object.
function privateStore(client = blob, token = process.env.BLOB_READ_WRITE_TOKEN) {
  const { get, put, del, BlobPreconditionFailedError } = client;
  const key = (id) => 'shortfall/v1/accounts/' + id + '.json';
  function options() {
    check(token, 503, 'Private storage is not configured. Please contact the workspace operator.');
    return { token, access: 'private' };
  }
  async function read(id) {
    // Request the uncompressed representation. Compression can produce a weak
    // response ETag that the storage layer cannot use for a conditional write.
    const result = await get(key(id), {
      ...options(),
      useCache: false,
      headers: { 'Accept-Encoding': 'identity' },
    });
    if (!result) return null;
    if (result.statusCode !== 200 || !result.blob.etag) throw new Error('Missing version on private read');
    const account = await new Response(result.stream).json();
    return { id, etag: result.blob.etag, account };
  }
  async function write(row) {
    const json = JSON.stringify(row.account);
    check(
      Buffer.byteLength(json) <= 3000000,
      413,
      'Workspace storage is full. Remove an old case or shorten the documents.',
    );
    try {
      const result = await put(key(row.id), json, {
        ...options(),
        addRandomSuffix: false,
        contentType: 'application/json',
        ...(row.etag ? { allowOverwrite: true, ifMatch: row.etag } : { allowOverwrite: false }),
      });
      row.etag = result.etag;
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError) throw conflict();
      // Concurrent first registrations may produce a generic pathname-conflict error.
      if (!row.etag && (await read(row.id))) throw conflict();
      throw e;
    }
  }
  async function remove(row) {
    check(row.etag, 409, 'Missing account version.');
    try {
      await del(key(row.id), { token: options().token, ifMatch: row.etag });
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError) throw conflict();
      throw e;
    }
  }
  return { read, write, remove };
}
module.exports = { privateStore };
