const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Stripe = require('stripe');
const { handleStripeWebhook, WELCOME_SENT_KEY } = require('../netlify/functions/stripe-webhook');
const { generateCreditCode, CREDIT_FILS } = require('../netlify/functions/lib/pitch-edit-credit');
const { pitchEditWelcomeEmail } = require('../netlify/functions/lib/emails');

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;
const WEBHOOK_SECRET = 'whsec_test_pitch_edit';
const PI_ID = 'pi_PitchEditWebhook123';

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL_ENV);
}

function paidPitchEditIntent(overrides) {
  const created = Math.floor(Date.now() / 1000) - 120;
  return Object.assign({
    id: PI_ID,
    status: 'succeeded',
    amount: CREDIT_FILS,
    currency: 'aed',
    created,
    receipt_email: 'amina@example.com',
    customer: 'cus_PitchEditBuyer',
    charges: { data: [{ created, billing_details: { email: 'amina@example.com', name: 'Amina Khan' } }] },
    metadata: {
      product: 'the-pitch-edit',
      customer_name: 'Amina Khan',
      pitch_edit_credit_code: generateCreditCode(PI_ID),
    },
  }, overrides || {});
}

function blueprintIntent() {
  return {
    id: 'pi_BlueprintPayment999',
    status: 'succeeded',
    amount: 549900,
    currency: 'aed',
    created: Math.floor(Date.now() / 1000),
    receipt_email: 'buyer@example.com',
    metadata: {
      product: 'dubai-smm-blueprint',
      customer_name: 'Blueprint Buyer',
    },
  };
}

function mockStripe(intent, extras) {
  const extra = extras || {};
  const stripe = new Stripe('sk_test_webhook');
  const state = { intent: Object.assign({}, intent, { metadata: Object.assign({}, intent.metadata) }) };

  return {
    webhooks: stripe.webhooks,
    customers: {
      retrieve: async () => extra.customer || { email: state.intent.receipt_email, name: state.intent.metadata.customer_name },
    },
    paymentIntents: {
      retrieve: async (id) => {
        if (id !== state.intent.id) throw new Error('missing payment intent');
        return state.intent;
      },
      update: async (id, payload) => {
        state.intent.metadata = Object.assign({}, state.intent.metadata, payload.metadata || {});
        return state.intent;
      },
    },
    state,
  };
}

function signedEvent(stripeEvent, secret) {
  const payload = JSON.stringify(stripeEvent);
  const stripe = new Stripe('sk_test_webhook');
  const signature = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: secret || WEBHOOK_SECRET,
  });
  return {
    httpMethod: 'POST',
    headers: { 'stripe-signature': signature },
    body: payload,
  };
}

describe('stripe-webhook', () => {
  beforeEach(() => {
    restoreEnv();
    process.env.STRIPE_SECRET_KEY = 'sk_test_credit_secret';
    process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    delete process.env.BREVO_API_KEY;
    delete process.env.BREVO_PITCH_EDIT_LIST_ID;
    global.fetch = async () => {
      throw new Error('fetch should not be called');
    };
  });

  afterEach(() => {
    restoreEnv();
    global.fetch = ORIGINAL_FETCH;
  });

  it('returns 400 when the webhook secret is not configured', async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const response = await handleStripeWebhook({
      httpMethod: 'POST',
      headers: {},
      body: '{}',
    }, { stripe: mockStripe(paidPitchEditIntent()) });
    assert.equal(response.statusCode, 400);
    assert.match(JSON.parse(response.body).error, /not configured/i);
  });

  it('returns 400 for an invalid signature', async () => {
    const event = signedEvent({
      type: 'payment_intent.succeeded',
      data: { object: { id: PI_ID } },
    }, 'whsec_wrong_secret');
    const response = await handleStripeWebhook(event, { stripe: mockStripe(paidPitchEditIntent()) });
    assert.equal(response.statusCode, 400);
    assert.equal(JSON.parse(response.body).error, 'Invalid signature');
  });

  it('ignores Blueprint payments', async () => {
    const intent = blueprintIntent();
    const event = signedEvent({
      type: 'payment_intent.succeeded',
      data: { object: { id: intent.id } },
    });
    const stripe = mockStripe(intent);
    const response = await handleStripeWebhook(event, { stripe });
    assert.equal(response.statusCode, 200);
    const body = JSON.parse(response.body);
    assert.equal(body.received, true);
    assert.equal(body.handled, false);
    assert.equal(stripe.state.intent.metadata[WELCOME_SENT_KEY], undefined);
  });

  it('ignores Pitch Edit add-on Blueprint payments', async () => {
    const intent = blueprintIntent();
    intent.metadata.pitch_edit_addon = 'true';
    intent.amount = 563400;
    const event = signedEvent({
      type: 'payment_intent.succeeded',
      data: { object: { id: intent.id } },
    });
    const response = await handleStripeWebhook(event, { stripe: mockStripe(intent) });
    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(response.body).handled, false);
  });

  it('no-ops Brevo for a Pitch Edit purchase when BREVO_API_KEY is unset', async () => {
    const intent = paidPitchEditIntent();
    const event = signedEvent({
      type: 'payment_intent.succeeded',
      data: { object: { id: intent.id } },
    });
    const stripe = mockStripe(intent);
    const response = await handleStripeWebhook(event, { stripe });
    assert.equal(response.statusCode, 200);
    const body = JSON.parse(response.body);
    assert.equal(body.received, true);
    assert.equal(body.handled, true);
    assert.equal(body.brevoSynced, false);
    assert.equal(body.skipped, true);
    assert.equal(stripe.state.intent.metadata.pitch_edit_credit_code, generateCreditCode(PI_ID));
  });

  it('syncs a standalone Pitch Edit purchase to Brevo with the server credit code', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    process.env.BREVO_PITCH_EDIT_LIST_ID = '23';
    const calls = [];
    global.fetch = async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      return { ok: true, status: 201, text: async () => '{}' };
    };

    const intent = paidPitchEditIntent();
    const event = signedEvent({
      type: 'payment_intent.succeeded',
      data: { object: { id: intent.id } },
    });
    const stripe = mockStripe(intent);
    const response = await handleStripeWebhook(event, { stripe });
    assert.equal(response.statusCode, 200);
    const body = JSON.parse(response.body);
    assert.equal(body.handled, true);
    assert.equal(body.brevoSynced, true);

    const expectedCode = generateCreditCode(PI_ID);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/contacts');
    assert.deepEqual(calls[0].body.listIds, [23]);
    assert.equal(calls[0].body.attributes.FIRSTNAME, 'Amina');
    assert.equal(calls[0].body.attributes.PITCH_EDIT_BUYER, true);
    assert.equal(calls[0].body.attributes.BLUEPRINT_CREDIT_CODE, expectedCode);
    assert.match(calls[0].body.attributes.BLUEPRINT_CREDIT_URL, /\/payment\?credit=/);
    assert.match(calls[0].body.attributes.BLUEPRINT_CREDIT_URL, /pitch_edit_pi=pi_PitchEditWebhook123/);
    assert.equal(calls[1].url, 'https://api.brevo.com/v3/smtp/email');
    assert.match(calls[1].body.textContent, new RegExp(expectedCode));
    assert.doesNotMatch(calls[1].body.htmlContent, /\u2014/);
    assert.equal(stripe.state.intent.metadata[WELCOME_SENT_KEY], 'true');
  });

  it('handles checkout.session.completed only when the session PaymentIntent is Pitch Edit', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    global.fetch = async () => ({ ok: true, status: 201, text: async () => '{}' });

    const intent = paidPitchEditIntent();
    const event = signedEvent({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_pitch_edit',
          payment_status: 'paid',
          status: 'complete',
          payment_intent: intent.id,
        },
      },
    });
    const response = await handleStripeWebhook(event, { stripe: mockStripe(intent) });
    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(response.body).handled, true);
  });

  it('does not send a second welcome email for a duplicate event', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    let fetchCount = 0;
    global.fetch = async () => {
      fetchCount += 1;
      return { ok: true, status: 201, text: async () => '{}' };
    };

    const intent = paidPitchEditIntent({
      metadata: {
        product: 'the-pitch-edit',
        customer_name: 'Amina Khan',
        pitch_edit_credit_code: generateCreditCode(PI_ID),
        [WELCOME_SENT_KEY]: 'true',
      },
    });
    const event = signedEvent({
      type: 'payment_intent.succeeded',
      data: { object: { id: intent.id } },
    });
    const response = await handleStripeWebhook(event, { stripe: mockStripe(intent) });
    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(response.body).duplicate, true);
    assert.equal(fetchCount, 0);
  });

  it('writes Pitch Edit welcome copy without em dashes', () => {
    const email = pitchEditWelcomeEmail({
      name: 'Amina Khan',
      creditCode: 'PE135-ABCD-1234',
      expiresLabel: '11 January 2027',
      creditUrl: 'https://plumpmarketing.co.uk/payment?credit=PE135-ABCD-1234',
    });
    assert.match(email.textContent, /AED 135/);
    assert.match(email.textContent, /AED 5,499/);
    assert.match(email.textContent, /3 x AED 2,000/);
    assert.match(email.textContent, /6 x AED 1,000/);
    assert.doesNotMatch(email.subject + email.textContent + email.htmlContent, /\u2014/);
  });
});
