// Netlify function: creates a PaymentIntent for The Pitch Edit
// AED 135, one-time payment. Called by pitch-edit.html
// Uses the same STRIPE_SECRET_KEY environment variable as the Blueprint functions.
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { generateCreditCode } = require('./lib/pitch-edit-credit');

const AMOUNT = 13500; // AED 135.00 (Stripe counts in fils)

// The Pitch Edit AED 135 price, used for reporting in Stripe
const LOOKUP_KEY = 'pitch-edit-135';
const PRICE_SETUP = { currency: 'aed', unit_amount: AMOUNT, product_data: { name: 'The Pitch Edit - UAE UGC Pitch Guide' } };

// Finds this price in whichever Stripe account STRIPE_SECRET_KEY belongs to, using its
// lookup key, and creates it there the first time it is needed. No account-specific IDs
// are hard-coded, so switching Stripe accounts only needs the Netlify keys changing.
async function getPrice() {
  const find = async () => (await stripe.prices.list({ lookup_keys: [LOOKUP_KEY], active: true, limit: 1 })).data[0];
  const found = await find();
  if (found) return found;
  try {
    return await stripe.prices.create({ ...PRICE_SETUP, lookup_key: LOOKUP_KEY });
  } catch (err) {
    const retry = await find(); // another checkout may have just created it
    if (retry) return retry;
    throw err;
  }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  try {
    const { name, email } = JSON.parse(event.body || '{}');
    if (!name || !email) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Please enter your name and email address.' }) };
    }

    // Reuse an existing Stripe customer with this email if there is one
    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer = existing.data[0] || await stripe.customers.create({ name, email });

    const price = await getPrice();

    const paymentIntent = await stripe.paymentIntents.create({
      amount: AMOUNT,
      currency: 'aed',
      customer: customer.id,
      receipt_email: email,
      description: 'The Pitch Edit - UAE UGC Pitch Guide',
      automatic_payment_methods: { enabled: true },
      metadata: {
        product: 'the-pitch-edit',
        product_id: price.product,
        price_id: price.id,
        customer_name: name,
      },
    });

    const creditCode = generateCreditCode(paymentIntent.id);
    await stripe.paymentIntents.update(paymentIntent.id, {
      metadata: {
        product: 'the-pitch-edit',
        product_id: price.product,
        price_id: price.id,
        customer_name: name,
        pitch_edit_credit_code: creditCode,
      },
    });

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientSecret: paymentIntent.client_secret }),
    };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: 'Unable to load checkout. Please refresh or message Jess on WhatsApp.' }) };
  }
};
