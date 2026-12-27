const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  CREDIT_FILS,
  CREDIT_WINDOW_MS,
  generateCreditCode,
  normaliseCode,
  isStandalonePitchEdit,
  isWithinCreditWindow,
  resolvePitchEditCredit,
  publicCreditPayload,
} = require('../netlify/functions/lib/pitch-edit-credit');

process.env.STRIPE_SECRET_KEY = 'sk_test_credit_secret';

const PI_ID = 'pi_PitchEditTest123';

function paidIntent(overrides) {
  const created = Math.floor(Date.now() / 1000) - 3600;
  return Object.assign({
    id: PI_ID,
    status: 'succeeded',
    amount: CREDIT_FILS,
    currency: 'aed',
    created,
    charges: { data: [{ created }] },
    metadata: {
      product: 'the-pitch-edit',
      pitch_edit_credit_code: generateCreditCode(PI_ID),
    },
  }, overrides || {});
}

function mockStripe(intent, extras) {
  const extra = extras || {};
  return {
    paymentIntents: {
      retrieve: async (id) => {
        if (id !== intent.id) throw new Error('missing');
        return intent;
      },
      search: async ({ query }) => {
        if (extra.search) return extra.search(query);
        if (String(query).includes("status:'succeeded'")) return { data: extra.used ? [{ id: 'pi_used' }] : [] };
        if (String(query).includes(intent.metadata.pitch_edit_credit_code)) return { data: [intent] };
        return { data: [] };
      },
      update: async () => intent,
    },
  };
}

describe('Pitch Edit credit codes', () => {
  it('creates a stable personal code for each PaymentIntent', () => {
    const first = generateCreditCode(PI_ID);
    const second = generateCreditCode(PI_ID);
    assert.equal(first, second);
    assert.match(first, /^PE135-[A-F0-9]{4}-[A-F0-9]{4}$/);
    assert.notEqual(first, generateCreditCode('pi_AnotherPayment'));
  });

  it('normalises typed codes', () => {
    assert.equal(normaliseCode(' pe135-ab12-cd34 '), 'PE135-AB12-CD34');
  });

  it('accepts only a succeeded standalone AED 135 Pitch Edit payment', () => {
    assert.equal(isStandalonePitchEdit(paidIntent()), true);
    assert.equal(isStandalonePitchEdit(paidIntent({ amount: 549900 })), false);
    assert.equal(isStandalonePitchEdit(paidIntent({ metadata: { product: 'dubai-smm-blueprint' } })), false);
  });

  it('expires the credit 14 days after payment', () => {
    const intent = paidIntent();
    const paidAt = intent.charges.data[0].created * 1000;
    assert.equal(isWithinCreditWindow(intent, paidAt + CREDIT_WINDOW_MS - 1000), true);
    assert.equal(isWithinCreditWindow(intent, paidAt + CREDIT_WINDOW_MS + 1000), false);
  });

  it('returns a one-click upgrade link with the personal code', () => {
    const intent = paidIntent();
    const payload = publicCreditPayload(intent, intent.metadata.pitch_edit_credit_code);
    assert.equal(payload.creditAed, 135);
    assert.match(payload.upgradeUrl, /\/payment\?credit=/);
    assert.match(payload.upgradeUrl, /pitch_edit_pi=pi_PitchEditTest123/);
  });
});

describe('Pitch Edit credit verification', () => {
  let intent;
  beforeEach(() => { intent = paidIntent(); });

  it('verifies a valid unused code against Stripe', async () => {
    const result = await resolvePitchEditCredit(mockStripe(intent), {
      code: intent.metadata.pitch_edit_credit_code,
      paymentIntentId: PI_ID,
    });
    assert.equal(result.ok, true);
    assert.equal(result.creditAed, 135);
  });

  it('rejects a forged or mismatched code', async () => {
    const result = await resolvePitchEditCredit(mockStripe(intent), {
      code: 'PE135-FFFF-FFFF',
      paymentIntentId: PI_ID,
    });
    assert.equal(result.ok, false);
  });

  it('rejects an unpaid Pitch Edit intent', async () => {
    intent.status = 'requires_payment_method';
    const result = await resolvePitchEditCredit(mockStripe(intent), {
      code: generateCreditCode(PI_ID),
      paymentIntentId: PI_ID,
    });
    assert.equal(result.ok, false);
  });

  it('rejects credit outside the 14-day window', async () => {
    const old = Math.floor((Date.now() - CREDIT_WINDOW_MS - 60000) / 1000);
    intent.created = old;
    intent.charges = { data: [{ created: old }] };
    const result = await resolvePitchEditCredit(mockStripe(intent), {
      code: generateCreditCode(PI_ID),
      paymentIntentId: PI_ID,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /expired/i);
  });

  it('rejects a credit that has already been used on a Blueprint payment', async () => {
    const result = await resolvePitchEditCredit(mockStripe(intent, { used: true }), {
      code: generateCreditCode(PI_ID),
      paymentIntentId: PI_ID,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /already been used/i);
  });

  it('prevents combining a credit code with the Pitch Edit add-on', async () => {
    const result = await resolvePitchEditCredit(mockStripe(intent), {
      code: generateCreditCode(PI_ID),
      paymentIntentId: PI_ID,
      includePitchEdit: true,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /add-on/i);
  });
});
