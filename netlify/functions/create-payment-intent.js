exports.handler = async function(event, context) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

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
    // Find or create the customer — this is what the AED 4,500 auto-charge on 13 Aug
    // will be created against later, so the deposit MUST be attached to a Customer.
    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer = existing.data[0] || await stripe.customers.create({ name, email });

    const paymentIntent = await stripe.paymentIntents.create({
      amount: 99900, // AED 999 in fils
      currency: 'aed',
      customer: customer.id,
      setup_future_usage: 'off_session', // saves the card so the balance can be auto-charged later
      description: 'The Dubai Social Media Blueprint — Deposit (Summer Offer)',
      automatic_payment_methods: { enabled: true },
      metadata: { cohort: 'august-2026', plan: 'secure_your_seat' },
    });

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientSecret: paymentIntent.client_secret }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: error.message }),
    };
  }
};
