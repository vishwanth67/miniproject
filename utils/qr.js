// Signs and verifies short-lived QR tokens for attendance and food reviews.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const QR_TOKEN_TTL = process.env.QR_TOKEN_TTL || '30m';

function createQrToken(type, data = {}) {
  return jwt.sign(
    { ...data, type, jti: crypto.randomUUID() },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: QR_TOKEN_TTL }
  );
}

function verifyQrToken(token, expectedType) {
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('Scan a valid QR code.');
  }

  const payload = jwt.verify(token, process.env.JWT_SECRET, {
    algorithms: ['HS256']
  });
  if (payload.type !== expectedType || typeof payload.jti !== 'string') {
    throw new Error('This QR code is not valid for this action.');
  }

  return payload;
}

module.exports = { createQrToken, verifyQrToken };
