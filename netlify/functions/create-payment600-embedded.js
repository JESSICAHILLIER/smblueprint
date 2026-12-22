// Stripe Embedded Checkout for the custom AED 600/month Blueprint plan.
// Deploy alongside your existing Netlify functions; requires STRIPE_SECRET_KEY.
// Uses the recurring Stripe Price associated with the merchant-created payment link.
const PRICE_ID = 'price_1Uc7KPGVii3MXnFmXUsf1AQe';
const RETURN_URL = 'https://plumpmarketing.co.uk/thankyou?plan=plan10x600&value=600&session_id={CHECKOUT_SESSION_ID}';

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: { Allow: 'POST' }, body: 'Method Not Allowed' };
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) return json(500, { error: 'Checkout is temporarily unavailable. Please contact Jess.' });

  let data;
  try { data = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Please enter your details and try again.' }); }
  const name = String(data.name || '').trim().slice(0, 120);
  const email = String(data.email || '').trim().slice(0, 250);
  const accepted = data.acceptedTerms === true;
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !accepted) {
    return json(400, { error: 'Please provide your full name, a valid email, and accept the terms.' });
  }

  const params = new URLSearchParams({
    mode: 'subscription',
    ui_mode: 'embedded',
    'line_items[0][price]': PRICE_ID,
    'line_items[0][quantity]': '1',
    customer_email: email,
    return_url: RETURN_URL,
    'automatic_tax[enabled]': 'false',
    allow_promotion_codes: 'false',
    'metadata[plan]': 'blueprint_10x600',
    'metadata[agreed_total_aed]': '6000',
    'metadata[student_name]': name,
    'subscription_data[description]': 'Dubai Social Media Blueprint — special 10 x AED 600 payment arrangement',
    'subscription_data[metadata][agreed_installments]': '10',
    'subscription_data[metadata][installment_amount_aed]': '600',
    'subscription_data[metadata][agreed_total_aed]': '6000'
  });

  try {
    const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + secret,
        'Content-Type': 'application/x-www-form-urlencoded',
        // Stable Stripe version whose embedded Checkout value is 'embedded'.
        'Stripe-Version': '2025-02-24.acacia'
      },
      body: params.toString()
    });
    const result = await response.json();
    if (!response.ok || !result.client_secret) {
      console.error('Stripe embedded checkout error:', result.error?.code || 'unknown');
      return json(502, { error: 'Unable to open secure payment. Please contact Jess.' });
    }
    return json(200, { clientSecret: result.client_secret });
  } catch (e) {
    console.error('Stripe checkout network failure:', e.message);
    return json(502, { error: 'Payment service is unavailable. Please try again.' });
  }
};
function json(statusCode, value) {
  return { statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(value) };
}
