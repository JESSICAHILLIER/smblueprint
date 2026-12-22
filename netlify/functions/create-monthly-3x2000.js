// The Dubai SMM Blueprint: 3 monthly payments of AED 2,000 (AED 6,000 total).
// First payment today, then the same date each month. The subscription ends on its own
// after payment 3, so there is never an extra charge.
// Called by payment.html (plan "plan3x"). Uses the STRIPE_SECRET_KEY env variable.
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' });

const LOOKUP_KEY = 'blueprint-3x2000-monthly';
const PRICE_SETUP = { currency: 'aed', unit_amount: 200000, recurring: { interval: 'month' }, product_data: { name: 'The Dubai SMM Blueprint, 3 x AED 2,000' } };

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
const PAYMENTS = 3;

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// Add N calendar months, clamping to month end the same way Stripe does (e.g. 31 Jan -> 28/29 Feb)
function addMonthsClamped(date, months) {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  try {
    const { name, email } = JSON.parse(event.body || '{}');
    if (!name || !email) return json(400, { error: 'Please enter your name and email address.' });

    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer = existing.data[0] || await stripe.customers.create({ name, email });

    // End the subscription 1 hour before the next billing date after the last payment,
    // so exactly 3 invoices are ever created.
    const cancelAt = Math.floor(addMonthsClamped(new Date(), PAYMENTS).getTime() / 1000) - 3600;

    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: (await getPrice()).id }],
      payment_behavior: 'default_incomplete',
      payment_settings: { save_default_payment_method: 'on_subscription' },
      cancel_at: cancelAt,
      proration_behavior: 'none',
      description: 'The Dubai SMM Blueprint, 3 x AED 2,000',
      metadata: { product: 'dubai-smm-blueprint', plan: 'plan3x', payments: String(PAYMENTS), total_aed: '6000', offer: 'oct26-5499', customer_name: name },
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
