exports.handler = async function(event, context) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

  // Existing live price: "The Dubai Social Media Blueprint — Payment Plan (3x monthly)", AED 2,000/month
  const PLAN_PRICE_ID = 'price_1U1Q5RIIOdwSigsK4kAXoK4x';

  let body = {};
  try {
    body = JSON.parse(event.body || '{}');
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
  }

  const { name, email } = body;

  if (!name || !email) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Missing name or email' }) };
  }

  try {
    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer = existing.data[0] || await stripe.customers.create({ name, email });

    // NOTE: this subscription is open-ended by default. It bills 3 times at AED 2,000
    // (this payment + 2 more), but Stripe does not natively cap it at 3 cycles —
    // cancel it manually after the 3rd payment (see run sheet / earlier plan).
    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: PLAN_PRICE_ID }],
      payment_behavior: 'default_incomplete',
      payment_settings: { save_default_payment_method: 'on_subscription' },
      expand: ['latest_invoice.confirmation_secret', 'latest_invoice.payment_intent'],
      metadata: { cohort: 'august-2026', plan: 'spread_it', total_cycles: '3' },
    });

    const invoice = subscription.latest_invoice;
    const clientSecret =
      (invoice && invoice.confirmation_secret && invoice.confirmation_secret.client_secret) ||
      (invoice && invoice.payment_intent && invoice.payment_intent.client_secret);

    if (!clientSecret) {
      throw new Error('Could not retrieve a client secret from the subscription invoice');
    }

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientSecret, subscriptionId: subscription.id }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: error.message }),
    };
  }
};
