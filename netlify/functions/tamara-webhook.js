const crypto = require('crypto');

const base64url = (value) => Buffer.from(value, 'base64url');

const isValidTamaraToken = (token, secret) => {
  if (!token || !secret) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const signature = crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
  const supplied = base64url(parts[2]);
  return signature.length === supplied.length && crypto.timingSafeEqual(signature, supplied);
};

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method not allowed' };
  }

  const token = event.queryStringParameters && event.queryStringParameters.tamaraToken;
  if (!isValidTamaraToken(token, process.env.TAMARA_NOTIFICATION_TOKEN)) {
    return { statusCode: 401, body: 'Invalid notification token' };
  }

  let update = {};
  try { update = JSON.parse(event.body || '{}'); } catch { return { statusCode: 400, body: 'Invalid JSON' }; }

  // Tamara UAT can verify delivery from this endpoint in the Netlify function log.
  console.log('Tamara webhook received', {
    order_id: update.order_id || update.order_reference_id,
    status: update.status,
    event_type: update.event_type,
  });

  return { statusCode: 200, body: JSON.stringify({ received: true }) };
};
