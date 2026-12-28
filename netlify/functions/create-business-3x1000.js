// Private checkout: Dubai Social Media Blueprint, Business Package
// 3 monthly payments of AED 1,000, then the subscription ends on its own.
// Page: /smmblueprint-work-payment
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' });

const LOOKUP_KEY = 'blueprint-business-3x1000-monthly';
const PRICE_SETUP = { currency: 'aed', unit_amount: 100000, recurring: { interval: 'month' }, product_data: { name: 'The Dubai Social Media Blueprint, Business Package 3 x AED 1,000' } };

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
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  try {
    const { name, email } = JSON.parse(event.body || '{}');
    if (!name || !email) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Please enter your name and email address.' }) };
    }

    const customer = await stripe.customers.create({
      name,
      email,
      metadata: { package: 'business3x1000', source: 'smmblueprint-work-payment' },
    });

    // End the subscription 1 hour before the 4th billing date, so exactly 3 invoices are
    // ever created (today, +1 month, +2 months) and there is never a 4th charge.
    const now = new Date();
    const cancelAt = Math.floor(addMonthsClamped(now, PAYMENTS).getTime() / 1000) - 3600;

    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: (await getPrice()).id }],
      payment_behavior: 'default_incomplete',
      payment_settings: { save_default_payment_method: 'on_subscription' },
      cancel_at: cancelAt,
      proration_behavior: 'none',
      expand: ['latest_invoice.payment_intent'],
      metadata: {
        package: 'business3x1000',
        payments: String(PAYMENTS),
        total_aed: '3000',
        source: 'smmblueprint-work-payment',
      },
    });

    const clientSecret = subscription.latest_invoice?.payment_intent?.client_secret;
    if (!clientSecret) throw new Error('Unable to start checkout. Please message Jess on WhatsApp.');

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientSecret, subscriptionId: subscription.id }),
    };
  } catch (err) {
    console.error('create-business-3x1000 error:', err);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err.message || 'Unable to load checkout. Please message Jess on WhatsApp.' }),
    };
  }
};
