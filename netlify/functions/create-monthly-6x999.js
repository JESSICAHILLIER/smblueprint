// The Dubai Social Media Blueprint, this week's offer: 6 monthly payments of AED 999 (AED 5,994 total).
// First payment today, then monthly. The subscription cancels itself after the 6th payment.
// Called by payment.html (plan "plan6x"). Uses the STRIPE_SECRET_KEY env variable.
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' });

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// AED 999/month price, created in Stripe (live) for this offer
const MONTHLY_PRICE_ID = 'price_1UMsg8IIOdwSigsKZ7jM0oqu';

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  try {
    const { name, email } = JSON.parse(event.body || '{}');
    if (!name || !email) return json(400, { error: 'Please enter your name and email address.' });

    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer = existing.data[0] || await stripe.customers.create({ name, email });

    // Payments land at month 0, 1, 2, 3, 4 and 5. The subscription is set to end exactly
    // 6 months from today, which is the end of the 6th paid month. Ending on that exact
    // boundary means every payment is the full AED 999 and there is never a 7th charge.
    const cancelAt = new Date();
    cancelAt.setUTCMonth(cancelAt.getUTCMonth() + 6);

    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: MONTHLY_PRICE_ID }],
      payment_behavior: 'default_incomplete',
      payment_settings: { save_default_payment_method: 'on_subscription' },
      cancel_at: Math.floor(cancelAt.getTime() / 1000),
      proration_behavior: 'none',
      description: 'The Dubai Social Media Blueprint, 6 x AED 999 (October intake)',
      metadata: { product: 'dubai-smm-blueprint', plan: 'plan6x', offer: 'oct26-5994', intake: '2026-10-09', customer_name: name },
      expand: ['latest_invoice.payment_intent'],
    });

    const pi = subscription.latest_invoice && subscription.latest_invoice.payment_intent;
    if (!pi || !pi.client_secret) throw new Error('No payment intent on first invoice');

    return json(200, { clientSecret: pi.client_secret, subscriptionId: subscription.id });
  } catch (err) {
    console.error(err);
    return json(500, { error: 'Unable to load checkout. Please refresh or message Jess on WhatsApp.' });
  }
};
