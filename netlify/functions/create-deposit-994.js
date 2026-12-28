// The Dubai Social Media Blueprint, this week's offer: AED 994 deposit today,
// then the AED 5,000 balance auto-charges to the same card on Friday 9 October 2026 (intake).
// Built as a Stripe subscription: AED 994 is charged now, the AED 5,000 charge is scheduled for
// intake day, and the subscription ends exactly one month after intake (the end of the period the
// AED 5,000 paid for), so the AED 5,000 is charged in full and nothing else is ever charged.
// Called by payment.html (plan "deposit"). Uses the STRIPE_SECRET_KEY env variable.
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' });

// Friday 9 October 2026, 10:00 Dubai time (06:00 UTC)
const INTAKE_TS = 1791525600;
// Monday 9 November 2026, 10:00 Dubai time: exactly one month after intake
const END_TS = 1794204000;

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// Prices created in Stripe (live) for this offer
const BALANCE_PRICE_ID = 'price_1UMsgFIIOdwSigsKW3Q6ybkM'; // AED 5,000, charged on intake day
const DEPOSIT_PRICE_ID = 'price_1UMsgJIIOdwSigsKTFaMn12N'; // AED 994, charged today

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  // Stop taking deposits once intake has started (1 hour buffer)
  if (Math.floor(Date.now() / 1000) > INTAKE_TS - 3600) {
    return json(400, { error: 'The deposit option has closed for this intake. Please choose Pay in Full or the monthly plan, or message Jess on WhatsApp.' });
  }

  try {
    const { name, email } = JSON.parse(event.body || '{}');
    if (!name || !email) return json(400, { error: 'Please enter your name and email address.' });

    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer = existing.data[0] || await stripe.customers.create({ name, email });

    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: BALANCE_PRICE_ID }],              // AED 5,000, first charged when the trial ends
      trial_end: INTAKE_TS,                               // trial ends on intake day
      add_invoice_items: [{ price: DEPOSIT_PRICE_ID }],  // AED 994 deposit, charged today
      payment_behavior: 'default_incomplete',
      payment_settings: { save_default_payment_method: 'on_subscription' },
      cancel_at: END_TS,                                  // ends 9 November, no further charges
      proration_behavior: 'none',
      description: 'The Dubai Social Media Blueprint, AED 994 deposit + AED 5,000 on 9 October',
      metadata: { product: 'dubai-smm-blueprint', plan: 'deposit', offer: 'oct26-5994', intake: '2026-10-09', customer_name: name },
      expand: ['latest_invoice.payment_intent'],
    });

    const pi = subscription.latest_invoice && subscription.latest_invoice.payment_intent;
    if (!pi || !pi.client_secret) throw new Error('No payment intent on deposit invoice');

    return json(200, { clientSecret: pi.client_secret, subscriptionId: subscription.id });
  } catch (err) {
    console.error(err);
    return json(500, { error: 'Unable to load checkout. Please refresh or message Jess on WhatsApp.' });
  }
};
