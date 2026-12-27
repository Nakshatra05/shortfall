'use strict';
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function check(ok, status, message) {
  if (!ok) throw new RequestError(status, message);
}
function conflict() {
  return new RequestError(409, 'This workspace changed in another tab. Refresh and try again.');
}
const token = (n = 32) => randomBytes(n).toString('base64url');
const digest = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const equal = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const record = (obj) => obj !== null && typeof obj === 'object' && !Array.isArray(obj);
function field(value, label, max, required = true) {
  if (!required && value == null) return '';
  check(
    typeof value === 'string' && value.length <= max && !value.includes('\0'),
    400,
    'Enter valid text for ' + label + ' (up to ' + max + ' characters).',
  );
  const s = value.trim();
  check(!required || s, 400, 'Enter ' + label + '.');
  return s;
}
module.exports = { RequestError, check, conflict, token, digest, equal, record, field };
