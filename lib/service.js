'use strict';
const { RequestError, check, record } = require('./common');
const { authService } = require('./auth');
const { caseAction } = require('./cases');

const maxBody = 1000000;
async function requestBody(req) {
  check(
    /^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''),
    415,
    'Use JSON for this request.',
  );
  check(!(Number(req.headers['content-length']) > maxBody), 413, 'Shorten the attached text and try again.');
  let data;
  try {
    data = req.body;
    if (data === undefined) {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        check(bytes <= maxBody, 413, 'Shorten the attached text and try again.');
        chunks.push(chunk);
      }
      data = Buffer.concat(chunks);
    }
    if (Buffer.isBuffer(data) || typeof data === 'string') data = JSON.parse(data.toString());
  } catch (e) {
    if (e instanceof RequestError) throw e;
    throw new RequestError(400, 'Enter a valid JSON request.');
  }
  check(record(data) && typeof data.action === 'string', 400, 'Choose an action.');
  check(Buffer.byteLength(JSON.stringify(data)) <= maxBody, 413, 'Shorten the attached text and try again.');
  return data;
}

function createService(store, local = false) {
  const auth = authService(store, local);
  // An extra per-instance CPU guard complements the persisted per-account failure limit.
  const buckets = new Map();
  function guard(req) {
    const key = req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress;
    const now = Date.now();
    if (buckets.size > 4096) buckets.delete(buckets.keys().next().value);
    let entry = buckets.get(key);
    if (!entry || now > entry.until) buckets.set(key, (entry = { count: 0, until: now + 60000 }));
    check(++entry.count <= 24, 429, 'Please wait a minute before trying again.');
  }
  async function handle(req, res) {
    check(req.method === 'POST', 405, 'Use POST for workspace requests.');
    const host = req.headers.host;
    const source = req.headers['sec-fetch-site'];
    check(
      host &&
        req.headers.origin === (local ? 'http://' : 'https://') + host &&
        (!source || source === 'same-origin'),
      403,
      'Open Shortfall directly to make this request.',
    );
    const body = await requestBody(req);
    if (['register', 'login', 'deleteAccount'].includes(body.action)) guard(req);
    if (body.action === 'register' || body.action === 'login') return auth.signIn(body, res);
    const current = await auth.authenticate(req);
    if (body.action === 'session') return { user: current?.row.account.user || null };
    if (body.action === 'logout' || body.action === 'deleteAccount') return auth.signOut(current, body, res);
    check(current, 401, 'Sign in to access your workspace.');
    return caseAction(store, current.row, body);
  }
  return async function service(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const payload = await handle(req, res);
      res.statusCode = 200;
      res.end(JSON.stringify(payload));
    } catch (e) {
      if (!(e instanceof RequestError)) console.error('Workspace request failed', e?.name);
      res.statusCode = e instanceof RequestError ? e.status : 503;
      if (res.statusCode === 405) res.setHeader('Allow', 'POST');
      res.end(
        JSON.stringify({
          error:
            e instanceof RequestError
              ? e.message
              : 'The workspace is temporarily unavailable. Refresh before retrying.',
        }),
      );
    }
  };
}
module.exports = { createService };
