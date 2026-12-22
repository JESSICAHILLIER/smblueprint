const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

const splitName = (name) => {
  const pieces = String(name || '').trim().split(/\s+/).filter(Boolean);
  return { firstName: pieces.shift() || 'Student', lastName: pieces.join(' ') || 'Student' };
};

const getApiBase = () => {
  const base = String(process.env.TAMARA_API_BASE || '').replace(/\/$/, '');
  if (base !== 'https://api.tamara.co') {
    throw new Error('Tamara production API base is not configured correctly.');
  }
  return base;
};

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed.' });

  const token = process.env.TAMARA_API_TOKEN;
  if (!token) return json(500, { error: 'Tamara API token is not configured.' });

  let apiBase;
  try { apiBase = getApiBase(); }
  catch (e) { return json(500, { error: e.message }); }

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid request.' }); }

  const email = String(body.email || '').trim();
  const phone = String(body.phone || '').replace(/\D/g, '');
  const { firstName, lastName } = splitName(body.name);

  if (!email || !phone) {
    return json(400, { error: 'Please enter your email address and mobile number.' });
  }

  const orderReference = `STARTER-SPRINT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const baseUrl = process.env.SITE_URL || 'https://plumpmarketing.co.uk';
  const amount = { amount: 497, currency: 'AED' };

  const address = {
    first_name: firstName,
    last_name: lastName,
    line1: 'Digital delivery',
    city: 'Dubai',
    country_code: 'AE',
    phone_number: phone,
  };

  const payload = {
    order_reference_id: orderReference,
    order_number: orderReference,
    total_amount: amount,
    shipping_amount: { amount: 0, currency: 'AED' },
    tax_amount: { amount: 0, currency: 'AED' },
    description: 'SMM Starter Sprint online education programme',
    country_code: 'AE',
    payment_type: 'PAY_BY_INSTALMENTS',
    instalments: 0,
    items: [{
      reference_id: 'SMM-STARTER-SPRINT',
      type: 'Digital',
      name: 'SMM Starter Sprint',
      sku: 'STARTER-SPRINT-497-AED',
      quantity: 1,
      unit_price: amount,
      total_amount: amount,
      tax_amount: { amount: 0, currency: 'AED' },
    }],
    consumer: { email, first_name: firstName, last_name: lastName, phone_number: phone },
    shipping_address: address,
    billing_address: address,
    merchant_url: {
      success: `${baseUrl}/thankyou-starter-sprint?payment=tamara&order=${encodeURIComponent(orderReference)}`,
      failure: `${baseUrl}/payment-starter-sprint?tamara=failed`,
      cancel: `${baseUrl}/payment-starter-sprint?tamara=cancelled`,
    },
    locale: 'en_US',
    is_mobile: /Mobi|Android|iPhone|iPad/i.test(event.headers['user-agent'] || ''),
    platform: 'Netlify custom checkout',
    risk_assessment: {
      is_premium_customer: false,
      account_creation_date: null,
      total_order_count: 0,
      date_first_paid: null,
      date_last_paid: null,
      account_security: { is_email_verified: false, is_phone_verified: false },
    },
  };

  try {
    const response = await fetch(`${apiBase}/checkout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.checkout_url) {
      console.error('Tamara checkout error', response.status, data);
      return json(502, { error: data.message || data.error || 'Tamara could not create this checkout.' });
    }

    return json(200, { checkoutUrl: data.checkout_url, orderId: data.order_id });
  } catch (error) {
    console.error('Tamara checkout request failed', error);
    return json(502, { error: 'Unable to reach Tamara. Please try again.' });
  }
};
