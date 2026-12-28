// The Dubai Social Media Blueprint: Pay in Full, AED 5,499 today.
// Called by payment.html (plan "full"). Uses the STRIPE_SECRET_KEY env variable.
// automatic_payment_methods lets Apple Pay and Google Pay show on supported devices.
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' });
const { resolvePitchEditCredit, creditMetadata, CREDIT_FILS } = require('./lib/pitch-edit-credit');

// Pay-in-full price, used for reporting in Stripe
const LOOKUP_KEY = 'blueprint-full-5499';
const PRICE_SETUP = { currency: 'aed', unit_amount: 549900, product_data: { name: 'The Dubai Social Media Blueprint, Pay in Full' } };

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

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  try {
    const { name, email, includePitchEdit, creditCode, pitchEditPaymentIntent } = JSON.parse(event.body || '{}');
    if (!name || !email) return json(400, { error: 'Please enter your name and email address.' });

    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer = existing.data[0] || await stripe.customers.create({ name, email });

    const price = await getPrice();
    let credit = null;
    if (creditCode) {
      const resolved = await resolvePitchEditCredit(stripe, {
        code: creditCode,
        paymentIntentId: pitchEditPaymentIntent,
        includePitchEdit: includePitchEdit === true,
      });
      if (!resolved.ok) return json(resolved.statusCode, { error: resolved.error });
      credit = resolved;
    }

    const addPitchEdit = !credit && includePitchEdit === true;
    const amount = (addPitchEdit ? 563400 : 549900) - (credit ? CREDIT_FILS : 0);
    const description = credit
      ? 'The Dubai Social Media Blueprint, pay in full (AED 5,499) with Pitch Edit credit (AED 135)'
      : addPitchEdit
        ? 'The Dubai Social Media Blueprint, pay in full (AED 5,499) + The Pitch Edit (AED 135)'
        : 'The Dubai Social Media Blueprint, pay in full (AED 5,499)';

    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency: 'aed',
      customer: customer.id,
      receipt_email: email,
      description,
      automatic_payment_methods: { enabled: true },
      metadata: Object.assign({
        product: 'dubai-smm-blueprint',
        product_id: price.product,
        price_id: price.id,
        plan: 'full',
        offer: 'oct26-5499',
        customer_name: name,
        pitch_edit_addon: addPitchEdit ? 'true' : 'false',
      }, creditMetadata(credit)),
    });

    return json(200, { clientSecret: paymentIntent.client_secret });
  } catch (err) {
    console.error(err);
    return json(500, { error: 'Unable to load checkout. Please refresh or message Jess on WhatsApp.' });
  }
};
