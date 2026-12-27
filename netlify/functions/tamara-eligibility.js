const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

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
  try { body = JSON.parse(event.body || '{}'); }
  catch { return json(400, { error: 'Invalid request.' }); }

  const phone = String(body.phone || '').replace(/\D/g, '');
  const email = String(body.email || '').trim();

  // Blueprint defaults to 5499. Starter Sprint sends amount: 497.
  // Pitch Edit credit reduces the Blueprint pay-in-full total to 5364.
  const requestedAmount = Number(body.amount || 5499);
  const allowedAmounts = new Set([497, 5364, 5499, 5634]);
  const amount = allowedAmounts.has(requestedAmount) ? requestedAmount : 5499;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 200);

  try {
    const response = await fetch(`${apiBase}/pre-checkout/v1/eligibility`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order: { amount, currency: 'AED' },
        customer: { phone_number: phone, email },
      }),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));

    // If Tamara's eligibility check times out or fails, keep checkout available.
    if (!response.ok) return json(200, { eligible: true, fallback: true });

    return json(200, { eligible: data.is_eligible !== false });
  } catch {
    return json(200, { eligible: true, fallback: true });
  } finally {
    clearTimeout(timeout);
  }
};
