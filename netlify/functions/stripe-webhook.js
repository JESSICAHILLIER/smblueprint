// Stripe webhook for standalone Pitch Edit purchases.
// Pitch Edit checkout uses PaymentIntents (not Checkout Sessions). This handler
// listens for payment_intent.succeeded and, defensively, checkout.session.completed.
// Blueprint, Starter Sprint and Pitch Edit add-on payments are ignored.
const Stripe = require('stripe');
const { upsertBrevoContact, sendBrevoEmail, parseListId, isBrevoConfigured } = require('./lib/brevo');
const { firstName, pitchEditWelcomeEmail } = require('./lib/emails');
const {
  ensureCreditCode,
  isStandalonePitchEdit,
  paidAtMs,
  publicCreditPayload,
} = require('./lib/pitch-edit-credit');

const WELCOME_SENT_KEY = 'brevo_welcome_sent';

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
  };
}

function headerValue(headers, name) {
  if (!headers) return '';
  const target = String(name).toLowerCase();
  const match = Object.keys(headers).find((key) => key.toLowerCase() === target);
  return match ? headers[match] : '';
}

function rawBody(event) {
  if (!event || event.body == null) return '';
  return event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
}

function siteUrl() {
  return String(process.env.SITE_URL || 'https://plumpmarketing.co.uk').replace(/\/$/, '');
}

function formatExpiry(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dubai',
  });
}

function paymentIntentIdFrom(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.id || '';
}

async function resolveBuyer(stripe, paymentIntent) {
  let email = String(paymentIntent.receipt_email || '').trim();
  let name = String((paymentIntent.metadata && paymentIntent.metadata.customer_name) || '').trim();

  const charges = paymentIntent.charges && paymentIntent.charges.data;
  const billing = charges && charges[0] && charges[0].billing_details;
  if (!email && billing && billing.email) email = String(billing.email).trim();
  if (!name && billing && billing.name) name = String(billing.name).trim();

  const customerId = typeof paymentIntent.customer === 'string'
    ? paymentIntent.customer
    : paymentIntent.customer && paymentIntent.customer.id;

  if (customerId && (!email || !name) && stripe.customers && typeof stripe.customers.retrieve === 'function') {
    try {
      const customer = typeof paymentIntent.customer === 'object' && paymentIntent.customer.email
        ? paymentIntent.customer
        : await stripe.customers.retrieve(customerId);
      if (!email && customer && customer.email) email = String(customer.email).trim();
      if (!name && customer && customer.name) name = String(customer.name).trim();
    } catch (err) {
      console.error('Unable to load Stripe customer for Pitch Edit webhook', err);
    }
  }

  return { email, name };
}

async function loadPaymentIntent(stripe, paymentIntentId) {
  return stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['customer'] });
}

async function markWelcomeSent(stripe, paymentIntent) {
  const metadata = Object.assign({}, paymentIntent.metadata || {}, {
    [WELCOME_SENT_KEY]: 'true',
  });
  await stripe.paymentIntents.update(paymentIntent.id, { metadata });
  paymentIntent.metadata = metadata;
}

async function processPitchEditPurchase(stripe, paymentIntent) {
  if (!paymentIntent || paymentIntent.status !== 'succeeded' || !isStandalonePitchEdit(paymentIntent)) {
    return { handled: false, reason: 'not_standalone_pitch_edit' };
  }

  if (paymentIntent.metadata && paymentIntent.metadata[WELCOME_SENT_KEY] === 'true') {
    return { handled: true, duplicate: true, brevoSynced: true };
  }

  const creditCode = await ensureCreditCode(stripe, paymentIntent);
  const credit = publicCreditPayload(paymentIntent, creditCode);
  const creditUrl = siteUrl() + credit.upgradeUrl;
  const expiresLabel = formatExpiry(credit.expiresAt);
  const buyer = await resolveBuyer(stripe, paymentIntent);

  if (!buyer.email) {
    console.error('Pitch Edit purchase has no buyer email', paymentIntent.id);
    return { handled: true, brevoSynced: false, reason: 'missing_email', creditCode };
  }

  if (!isBrevoConfigured()) {
    await upsertBrevoContact({ email: buyer.email });
    return {
      handled: true,
      brevoSynced: false,
      skipped: true,
      reason: 'brevo_not_configured',
      creditCode,
      creditUrl,
    };
  }

  const listId = parseListId(process.env.BREVO_PITCH_EDIT_LIST_ID);
  const contactResult = await upsertBrevoContact({
    email: buyer.email,
    attributes: {
      FIRSTNAME: firstName(buyer.name),
      PITCH_EDIT_BUYER: true,
      PITCH_EDIT_PURCHASED_AT: new Date(paidAtMs(paymentIntent) || Date.now()).toISOString(),
      BLUEPRINT_CREDIT_CODE: creditCode,
      BLUEPRINT_CREDIT_EXPIRES: credit.expiresAt,
      BLUEPRINT_CREDIT_URL: creditUrl,
    },
    listIds: listId ? [listId] : [],
  });

  const email = pitchEditWelcomeEmail({
    name: buyer.name,
    creditCode,
    expiresLabel,
    creditUrl,
  });

  const sendResult = await sendBrevoEmail({
    toEmail: buyer.email,
    toName: buyer.name,
    subject: email.subject,
    htmlContent: email.htmlContent,
    textContent: email.textContent,
    tags: ['pitch-edit-welcome'],
  });

  const brevoSynced = !contactResult.skipped && !sendResult.skipped;
  if (brevoSynced) {
    try {
      await markWelcomeSent(stripe, paymentIntent);
    } catch (err) {
      console.error('Unable to mark Pitch Edit welcome email as sent', err);
    }
  }

  return { handled: true, brevoSynced, creditCode, creditUrl };
}

async function paymentIntentFromEvent(stripe, stripeEvent) {
  const object = stripeEvent && stripeEvent.data && stripeEvent.data.object;
  if (!object) return null;

  if (stripeEvent.type === 'payment_intent.succeeded') {
    const id = paymentIntentIdFrom(object.id);
    if (!id) return null;
    return loadPaymentIntent(stripe, id);
  }

  if (stripeEvent.type === 'checkout.session.completed') {
    const paid = object.payment_status === 'paid' || object.status === 'complete';
    if (!paid) return null;
    const id = paymentIntentIdFrom(object.payment_intent);
    if (!id) return null;
    return loadPaymentIntent(stripe, id);
  }

  return null;
}

function createStripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key);
}

async function handleStripeWebhook(event, clients) {
  const stripe = (clients && clients.stripe) || createStripeClient();
  const webhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();

  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  if (!webhookSecret) {
    console.log('STRIPE_WEBHOOK_SECRET is not set yet. Stripe webhook verification is skipped until the secret is added in Netlify.');
    return json(400, { error: 'Stripe webhook secret is not configured.' });
  }

  if (!stripe) {
    console.error('STRIPE_SECRET_KEY is not configured.');
    return json(500, { error: 'Stripe is not configured.' });
  }

  const signature = headerValue(event.headers, 'stripe-signature');
  const payload = rawBody(event);

  let stripeEvent;
  try {
    stripeEvent = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch (err) {
    console.error('Invalid Stripe webhook signature', err.message);
    return json(400, { error: 'Invalid signature' });
  }

  if (stripeEvent.type !== 'payment_intent.succeeded' && stripeEvent.type !== 'checkout.session.completed') {
    return json(200, { received: true, ignored: true });
  }

  try {
    const paymentIntent = await paymentIntentFromEvent(stripe, stripeEvent);
    if (!paymentIntent) {
      return json(200, { received: true, ignored: true });
    }

    const result = await processPitchEditPurchase(stripe, paymentIntent);
    return json(200, {
      received: true,
      handled: result.handled,
      brevoSynced: Boolean(result.brevoSynced),
      duplicate: Boolean(result.duplicate),
      skipped: Boolean(result.skipped),
    });
  } catch (err) {
    console.error('Stripe webhook processing failed', err);
    if (isBrevoConfigured()) {
      return json(500, { error: 'Unable to process webhook' });
    }
    return json(200, { received: true, brevoSynced: false });
  }
}

exports.handler = async (event) => handleStripeWebhook(event);
exports.handleStripeWebhook = handleStripeWebhook;
exports.processPitchEditPurchase = processPitchEditPurchase;
exports.rawBody = rawBody;
exports.WELCOME_SENT_KEY = WELCOME_SENT_KEY;
