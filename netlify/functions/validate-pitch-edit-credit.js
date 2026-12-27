// Validates a personal Pitch Edit upgrade credit code.
// Called by payment.html. Never applies a discount on its own; checkout
// functions re-verify the same code before creating a Stripe or Tamara payment.
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { json, resolvePitchEditCredit } = require('./lib/pitch-edit-credit');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { valid: false, error: 'Method not allowed' });

  try {
    const body = JSON.parse(event.body || '{}');
    const result = await resolvePitchEditCredit(stripe, {
      code: body.code,
      paymentIntentId: body.paymentIntent || body.pitchEditPaymentIntent,
      includePitchEdit: body.includePitchEdit === true,
    });

    if (!result.ok) {
      return json(result.statusCode, { valid: false, error: result.error });
    }

    return json(200, {
      valid: true,
      code: result.code,
      creditAed: result.creditAed,
      expiresAt: result.expiresAt,
    });
  } catch (err) {
    console.error(err);
    return json(500, { valid: false, error: 'Unable to check this credit code. Please try again or message Jess on WhatsApp.' });
  }
};
