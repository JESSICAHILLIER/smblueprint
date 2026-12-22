// Gives the payment pages the Stripe publishable key from the STRIPE_PUBLISHABLE_KEY
// Netlify setting. The publishable key is public by design, so this is safe to expose.
// Keeping it in Netlify (next to STRIPE_SECRET_KEY) means the pages and functions always
// point at the same Stripe account, and switching accounts never needs a code change.
exports.handler = async () => {
  const publishableKey = process.env.STRIPE_PUBLISHABLE_KEY;
  if (!publishableKey) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify({ error: 'Stripe publishable key is not configured.' }),
    };
  }
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify({ publishableKey }),
  };
};
