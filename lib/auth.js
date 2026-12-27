'use strict';
const { promisify } = require('node:util');
const scrypt = promisify(require('node:crypto').scrypt);
const { check, field, token, digest, equal } = require('./common');

const lifetime = 7 * 24 * 60 * 60;
const dummy = { salt: token(16), hash: '0'.repeat(64) };
function password(value) {
  check(
    typeof value === 'string' && value.length >= 10 && value.length <= 128 && value.trim().length > 0,
    400,
    'Use a password of 10 to 128 characters.',
  );
  return value;
}
async function derive(value, salt) {
  const key = await scrypt(value, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 });
  return key.toString('hex');
}
async function verify(row, value, store) {
  const record = row?.account || dummy;
  check(!(record.retryAfter > Date.now()), 429, 'Too many unsuccessful attempts. Try again in five minutes.');
  const ok = equal(record.hash, await derive(password(value), record.salt));
  if (!ok && row) {
    record.attempts = (record.attempts || 0) + 1;
    if (record.attempts >= 8) {
      record.retryAfter = Date.now() + 300000;
      record.attempts = 0;
    }
    await store.write(row);
  }
  check(ok && row, 401, 'Incorrect username or password.');
  record.attempts = 0;
  record.retryAfter = 0;
}

function authService(store, local) {
  const cookie = local ? 'shortfall_local' : '__Host-shortfall';
  function setCookie(res, value) {
    res.setHeader(
      'Set-Cookie',
      cookie +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        (value ? lifetime : 0) +
        (local ? '' : '; Secure'),
    );
  }
  async function authenticate(req) {
    const raw = (req.headers.cookie || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookie + '='));
    if (!raw) return null;
    const match = /^([a-f0-9]{64})\.([a-zA-Z0-9_-]{43})$/.exec(raw.slice(cookie.length + 1));
    if (!match) return null;
    const row = await store.read(match[1]);
    const session = digest(match[2]);
    if (!row?.account.sessions.some((s) => s.expires > Date.now() && equal(s.hash, session))) return null;
    return { row, session };
  }
  async function signIn(body, res) {
    const username = field(body.username, 'a username', 32).toLowerCase();
    check(
      /^[a-z0-9_-]{3,32}$/.test(username),
      400,
      'Use 3 to 32 letters, numbers, underscores or hyphens for your username.',
    );
    const id = digest('shortfall:v1:' + username);
    let row = await store.read(id);
    if (body.action === 'register') {
      const name = field(body.name, 'a display name', 80);
      check(!/[\r\n]/.test(name), 400, 'Use a single line for your display name.');
      check(['accountant', 'buyer', 'exporter'].includes(body.role), 400, 'Choose an account role.');
      check(!row, 409, 'That username is already taken. Choose another or sign in.');
      const salt = token(16);
      row = {
        id,
        etag: null,
        account: {
          user: { id: token(16), name, username, role: body.role },
          hash: await derive(password(body.password), salt),
          salt,
          sessions: [],
          cases: [],
          shared: [],
        },
      };
    } else {
      await verify(row, body.password, store);
    }
    const secret = token();
    const account = row.account;
    account.sessions = account.sessions.filter((s) => s.expires > Date.now()).slice(-7);
    account.sessions.push({ hash: digest(secret), expires: Date.now() + lifetime * 1000 });
    await store.write(row);
    setCookie(res, id + '.' + secret);
    return { user: account.user };
  }
  async function signOut(auth, body, res) {
    if (body.action === 'deleteAccount') {
      check(auth, 401, 'Sign in to delete your account.');
      const { row } = auth;
      check(!row.account.cases.length, 409, 'Delete all cases you own before deleting your account.');
      await verify(row, body.password, store);
      await store.remove(row);
    } else if (auth) {
      const { row, session } = auth;
      row.account.sessions = row.account.sessions.filter((s) => s.hash !== session);
      await store.write(row);
    }
    setCookie(res, '');
    return { user: null };
  }
  return { authenticate, signIn, signOut };
}
module.exports = { authService };
