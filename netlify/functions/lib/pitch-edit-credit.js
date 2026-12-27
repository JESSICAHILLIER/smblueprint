// Server-side Pitch Edit upgrade credit.
// Each standalone Pitch Edit purchase receives a personal AED 135 code derived
// from the Stripe PaymentIntent. Checkout never trusts a client-side discount:
// the code is re-verified against Stripe before any Blueprint amount is reduced.
const crypto = require('crypto');

const CREDIT_AED = 135;
const CREDIT_FILS = 13500;
const CREDIT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const CODE_PATTERN = /^PE135-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const COUPON_ID = 'pitch-edit-credit-135';
const TAMARA_USED_STATUSES = new Set([
  'approved',
  'authorised',
  'authorized',
  'fully_captured',
  'partially_captured',
]);
const TAMARA_OPEN_STATUSES = new Set(['new', 'pending']);

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
  };
}

function creditSecret() {
  return process.env.PITCH_EDIT_CREDIT_SECRET || process.env.STRIPE_SECRET_KEY || '';
}

function normaliseCode(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

function generateCreditCode(paymentIntentId, secret) {
  const key = secret || creditSecret();
  if (!key) throw new Error('Credit signing secret is not configured.');
  if (!paymentIntentId || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId)) {
    throw new Error('A valid payment reference is required.');
  }
  const digest = crypto
    .createHmac('sha256', key)
    .update('pitch-edit-credit:' + paymentIntentId)
    .digest('hex')
    .toUpperCase();
  return 'PE135-' + digest.slice(0, 4) + '-' + digest.slice(4, 8);
}

function codesMatch(expected, supplied) {
  const a = Buffer.from(normaliseCode(expected));
  const b = Buffer.from(normaliseCode(supplied));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function isStandalonePitchEdit(paymentIntent) {
  return Boolean(
    paymentIntent
    && paymentIntent.metadata
    && paymentIntent.metadata.product === 'the-pitch-edit'
    && paymentIntent.amount === CREDIT_FILS
    && String(paymentIntent.currency || '').toLowerCase() === 'aed'
  );
}

function paidAtMs(paymentIntent) {
  const charges = paymentIntent && paymentIntent.charges && paymentIntent.charges.data;
  if (Array.isArray(charges) && charges[0] && charges[0].created) {
    return charges[0].created * 1000;
  }
  if (paymentIntent && paymentIntent.created) return paymentIntent.created * 1000;
  return 0;
}

function creditExpiryMs(paymentIntent) {
  return paidAtMs(paymentIntent) + CREDIT_WINDOW_MS;
}

function isWithinCreditWindow(paymentIntent, nowMs) {
  const paidAt = paidAtMs(paymentIntent);
  if (!paidAt) return false;
  return (nowMs || Date.now()) <= paidAt + CREDIT_WINDOW_MS;
}

function publicCreditPayload(paymentIntent, code) {
  const expiresAt = new Date(creditExpiryMs(paymentIntent)).toISOString();
  const upgradeUrl = '/payment?credit=' + encodeURIComponent(code)
    + '&pitch_edit_pi=' + encodeURIComponent(paymentIntent.id);
  return {
    creditCode: code,
    creditAed: CREDIT_AED,
    expiresAt,
    upgradeUrl,
    withinWindow: isWithinCreditWindow(paymentIntent),
  };
}

async function ensureCreditCode(stripe, paymentIntent) {
  const existing = paymentIntent.metadata && paymentIntent.metadata.pitch_edit_credit_code;
  const expected = generateCreditCode(paymentIntent.id);
  if (existing && codesMatch(expected, existing)) return normaliseCode(existing);

  const metadata = Object.assign({}, paymentIntent.metadata || {}, {
    pitch_edit_credit_code: expected,
  });
  await stripe.paymentIntents.update(paymentIntent.id, { metadata });
  paymentIntent.metadata = metadata;
  return expected;
}

async function findPitchEditIntentByCode(stripe, code, paymentIntentId) {
  if (paymentIntentId && /^pi_[A-Za-z0-9]+$/.test(paymentIntentId)) {
    try {
      return await stripe.paymentIntents.retrieve(paymentIntentId);
    } catch (err) {
      return null;
    }
  }

  if (typeof stripe.paymentIntents.search === 'function') {
    try {
      const result = await stripe.paymentIntents.search({
        query: "metadata['pitch_edit_credit_code']:'" + code + "'",
        limit: 5,
      });
      if (result && result.data && result.data[0]) {
        return stripe.paymentIntents.retrieve(result.data[0].id);
      }
    } catch (err) {
      console.error('Pitch Edit credit search failed', err);
    }
  }

  return null;
}

async function stripeCreditAlreadyUsed(stripe, pitchEditIntentId) {
  if (typeof stripe.paymentIntents.search !== 'function') return false;
  try {
    const result = await stripe.paymentIntents.search({
      query: "status:'succeeded' AND metadata['pitch_edit_credit_pi']:'" + pitchEditIntentId + "'",
      limit: 1,
    });
    return Boolean(result && result.data && result.data.length);
  } catch (err) {
    console.error('Pitch Edit credit reuse search failed', err);
    return false;
  }
}

async function tamaraOrderStatus(orderId) {
  const token = process.env.TAMARA_API_TOKEN;
  const base = String(process.env.TAMARA_API_BASE || '').replace(/\/$/, '');
  if (!token || base !== 'https://api.tamara.co' || !orderId) return null;
  try {
    const response = await fetch(base + '/orders/' + encodeURIComponent(orderId), {
      headers: { Authorization: 'Bearer ' + token },
    });
    if (!response.ok) return null;
    const data = await response.json().catch(() => ({}));
    return String(data.status || data.order_status || '').toLowerCase() || null;
  } catch (err) {
    console.error('Tamara credit status check failed', err);
    return null;
  }
}

async function tamaraCreditState(paymentIntent) {
  const orderId = paymentIntent.metadata && paymentIntent.metadata.pitch_edit_credit_tamara_order;
  if (!orderId) return { used: false, pending: false };
  const status = await tamaraOrderStatus(orderId);
  if (!status) {
    // Fail closed while a Tamara order is recorded and its status cannot be confirmed.
    return { used: false, pending: true };
  }
  if (TAMARA_USED_STATUSES.has(status)) return { used: true, pending: false };
  if (TAMARA_OPEN_STATUSES.has(status)) return { used: false, pending: true };
  return { used: false, pending: false };
}

async function resolvePitchEditCredit(stripe, options) {
  const opts = options || {};
  const code = normaliseCode(opts.code);
  const paymentIntentId = String(opts.paymentIntentId || '').trim();
  const includePitchEdit = opts.includePitchEdit === true;
  const nowMs = opts.nowMs || Date.now();

  if (!code) {
    return { ok: false, statusCode: 400, error: 'Please enter your Pitch Edit credit code.' };
  }
  if (!CODE_PATTERN.test(code)) {
    return { ok: false, statusCode: 400, error: 'That credit code is not valid.' };
  }
  if (includePitchEdit) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Your Pitch Edit credit already covers the guide, so the add-on cannot be added again.',
    };
  }

  const paymentIntent = await findPitchEditIntentByCode(stripe, code, paymentIntentId);
  if (!paymentIntent) {
    return { ok: false, statusCode: 404, error: 'That credit code could not be verified.' };
  }

  const expected = generateCreditCode(paymentIntent.id);
  const stored = paymentIntent.metadata && paymentIntent.metadata.pitch_edit_credit_code;
  if (!codesMatch(expected, code) || (stored && !codesMatch(stored, code))) {
    return { ok: false, statusCode: 400, error: 'That credit code is not valid.' };
  }
  if (paymentIntent.status !== 'succeeded' || !isStandalonePitchEdit(paymentIntent)) {
    return { ok: false, statusCode: 400, error: 'This credit is only available after a successful Pitch Edit purchase.' };
  }
  if (!isWithinCreditWindow(paymentIntent, nowMs)) {
    return { ok: false, statusCode: 400, error: 'This Pitch Edit credit has expired. The upgrade window is 14 days from purchase.' };
  }
  if (paymentIntent.metadata && paymentIntent.metadata.pitch_edit_credit_redeemed === 'true') {
    return { ok: false, statusCode: 400, error: 'This Pitch Edit credit has already been used.' };
  }
  if (await stripeCreditAlreadyUsed(stripe, paymentIntent.id)) {
    return { ok: false, statusCode: 400, error: 'This Pitch Edit credit has already been used.' };
  }

  const tamaraState = await tamaraCreditState(paymentIntent);
  if (tamaraState.used) {
    return { ok: false, statusCode: 400, error: 'This Pitch Edit credit has already been used.' };
  }
  if (tamaraState.pending) {
    return { ok: false, statusCode: 409, error: 'A Tamara checkout using this credit is already in progress.' };
  }

  if (!stored) {
    try { await ensureCreditCode(stripe, paymentIntent); } catch (err) { console.error(err); }
  }

  return {
    ok: true,
    code: expected,
    paymentIntent,
    creditAed: CREDIT_AED,
    creditFils: CREDIT_FILS,
    expiresAt: new Date(creditExpiryMs(paymentIntent)).toISOString(),
  };
}

async function getCreditCoupon(stripe) {
  try {
    return await stripe.coupons.retrieve(COUPON_ID);
  } catch (err) {
    try {
      return await stripe.coupons.create({
        id: COUPON_ID,
        amount_off: CREDIT_FILS,
        currency: 'aed',
        duration: 'once',
        name: 'Pitch Edit upgrade credit',
      });
    } catch (createErr) {
      return stripe.coupons.retrieve(COUPON_ID);
    }
  }
}

function creditMetadata(credit) {
  if (!credit) {
    return {
      pitch_edit_credit_applied: 'false',
    };
  }
  return {
    pitch_edit_credit_applied: 'true',
    pitch_edit_credit_code: credit.code,
    pitch_edit_credit_pi: credit.paymentIntent.id,
    pitch_edit_credit_aed: String(CREDIT_AED),
  };
}

async function markTamaraCreditPending(stripe, credit, orderId) {
  if (!credit || !orderId) return;
  const metadata = Object.assign({}, credit.paymentIntent.metadata || {}, {
    pitch_edit_credit_tamara_order: orderId,
  });
  await stripe.paymentIntents.update(credit.paymentIntent.id, { metadata });
}

module.exports = {
  CREDIT_AED,
  CREDIT_FILS,
  CREDIT_WINDOW_MS,
  CODE_PATTERN,
  COUPON_ID,
  json,
  normaliseCode,
  generateCreditCode,
  codesMatch,
  isStandalonePitchEdit,
  paidAtMs,
  creditExpiryMs,
  isWithinCreditWindow,
  publicCreditPayload,
  ensureCreditCode,
  resolvePitchEditCredit,
  getCreditCoupon,
  creditMetadata,
  markTamaraCreditPending,
};
