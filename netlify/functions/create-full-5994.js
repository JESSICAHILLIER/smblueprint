// The Dubai Social Media Blueprint, this week's offer: Pay in Full, AED 5,994 today.
// Called by payment.html (plan "full"). Uses the STRIPE_SECRET_KEY env variable.
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' });

// Pay-in-full product/price created in Stripe (live) for this offer, used for reporting
const FULL_PRODUCT_ID = 'prod_VNdygwF3O700Wj';
const FULL_PRICE_ID = 'price_1UMsgOIIOdwSigsK9djvKOii';

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  try {
    const { name, email } = JSON.parse(event.body || '{}');
    if (!name || !email) return json(400, { error: 'Please enter your name and email address.' });

    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer = existing.data[0] || await stripe.customers.create({ name, email });

    const paymentIntent = await stripe.paymentIntents.create({
      amount: 599400, // AED 5,994.00
      currency: 'aed',
      customer: customer.id,
      receipt_email: email,
      description: 'The Dubai Social Media Blueprint, pay in full (October intake)',
      automatic_payment_methods: { enabled: true },
      metadata: { product: 'dubai-smm-blueprint', product_id: FULL_PRODUCT_ID, price_id: FULL_PRICE_ID, plan: 'full', offer: 'oct26-5994', intake: '2026-10-09', customer_name: name },
    });

    return json(200, { clientSecret: paymentIntent.client_secret });
  } catch (err) {
    console.error(err);
    return json(500, { error: 'Unable to load checkout. Please refresh or message Jess on WhatsApp.' });
  }
};
