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
    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer = existing.data[0] || await stripe.customers.create({ name, email });

    const paymentIntent = await stripe.paymentIntents.create({
      amount: 549900, // AED 5,499 in fils
      currency: 'aed',
      customer: customer.id,
      description: 'The Dubai Social Media Blueprint — Pay in Full (Summer Offer)',
      automatic_payment_methods: { enabled: true },
      metadata: { cohort: 'august-2026', plan: 'pay_in_full' },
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
