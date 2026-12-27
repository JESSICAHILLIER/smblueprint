// Serves The Pitch Edit PDF only after a successful Stripe payment.
// The file lives in netlify/functions/assets so it is not on the public web root.
const fs = require('fs');
const path = require('path');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const {
  ensureCreditCode,
  isStandalonePitchEdit,
  publicCreditPayload,
} = require('./lib/pitch-edit-credit');

const PDF_NAME = 'The-Pitch-Edit-UGC-Guide.pdf';

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
  };
}

function resolvePdfPath() {
  const candidates = [
    path.join(__dirname, 'assets', PDF_NAME),
    path.join(process.cwd(), 'netlify', 'functions', 'assets', PDF_NAME),
    path.join('/var/task', 'netlify', 'functions', 'assets', PDF_NAME),
    path.join('/var/task', 'assets', PDF_NAME),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function hasPitchEditAccess(metadata) {
  return Boolean(metadata && (metadata.product === 'the-pitch-edit' || metadata.pitch_edit_addon === 'true'));
}

async function invoiceOrSubscriptionUnlocks(paymentIntent) {
  const invoiceRef = paymentIntent.invoice;
  const invoiceId = typeof invoiceRef === 'string' ? invoiceRef : invoiceRef && invoiceRef.id;
  if (!invoiceId) return false;

  const invoice = typeof invoiceRef === 'object' && invoiceRef.metadata
    ? invoiceRef
    : await stripe.invoices.retrieve(invoiceId, { expand: ['subscription'] });

  if (hasPitchEditAccess(invoice.metadata)) return true;

  const subscriptionRef = invoice.subscription;
  if (!subscriptionRef) return false;
  if (typeof subscriptionRef === 'object') return hasPitchEditAccess(subscriptionRef.metadata);

  const subscription = await stripe.subscriptions.retrieve(subscriptionRef);
  return hasPitchEditAccess(subscription.metadata);
}

async function loadPaidIntent(paymentIntentId) {
  if (!paymentIntentId || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId)) {
    return { error: json(403, { valid: false, error: 'A valid payment reference is required.' }) };
  }

  try {
    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['invoice'] });
    const paid = paymentIntent.status === 'succeeded'
      && (hasPitchEditAccess(paymentIntent.metadata) || await invoiceOrSubscriptionUnlocks(paymentIntent));

    if (!paid) {
      return { error: json(403, { valid: false, error: 'This payment could not be verified.' }) };
    }

    return { paymentIntent };
  } catch (err) {
    console.error(err);
    return { error: json(403, { valid: false, error: 'This payment could not be verified.' }) };
  }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return json(405, { valid: false, error: 'Method not allowed' });
  }

  const params = event.queryStringParameters || {};
  const paymentIntentId = String(params.payment_intent || '').trim();
  const mode = String(params.mode || '').trim();

  const result = await loadPaidIntent(paymentIntentId);
  if (result.error) return result.error;

  const paymentIntent = result.paymentIntent;

  if (mode === 'verify') {
    const payload = {
      valid: true,
      name: paymentIntent.metadata.customer_name || '',
      email: paymentIntent.receipt_email || '',
    };

    if (isStandalonePitchEdit(paymentIntent)) {
      try {
        const creditCode = await ensureCreditCode(stripe, paymentIntent);
        Object.assign(payload, publicCreditPayload(paymentIntent, creditCode));
      } catch (err) {
        console.error('Unable to issue Pitch Edit credit code', err);
      }
    }

    return json(200, payload);
  }

  const pdfPath = resolvePdfPath();
  if (!pdfPath) {
    console.error('Pitch Edit PDF was not found in the function bundle.');
    return json(500, { valid: false, error: 'The guide could not be loaded. Please message Jess on WhatsApp.' });
  }

  const pdf = fs.readFileSync(pdfPath);
  return {
    statusCode: 200,
    isBase64Encoded: true,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="The-Pitch-Edit-UGC-Guide.pdf"',
      'Cache-Control': 'no-store',
    },
    body: pdf.toString('base64'),
  };
};
