// Shared Brevo helper for Netlify Functions.
// Uses native fetch against Brevo REST API v3. No extra npm packages.
// If BREVO_API_KEY is missing, every call is a non-fatal no-op so sign-ups
// and Pitch Edit payments keep working before Jess finishes Brevo setup.

const BREVO_API_BASE = 'https://api.brevo.com/v3';
const DEFAULT_SENDER_EMAIL = 'hello@plumpmarketing.co.uk';
const DEFAULT_SENDER_NAME = 'Jess Hillier';
const SKIPPED = { skipped: true, reason: 'brevo_not_configured' };

function brevoApiKey() {
  return String(process.env.BREVO_API_KEY || '').trim();
}

function isBrevoConfigured() {
  return Boolean(brevoApiKey());
}

function senderEmail() {
  return String(process.env.BREVO_SENDER_EMAIL || DEFAULT_SENDER_EMAIL).trim() || DEFAULT_SENDER_EMAIL;
}

function senderName() {
  return String(process.env.BREVO_SENDER_NAME || DEFAULT_SENDER_NAME).trim() || DEFAULT_SENDER_NAME;
}

function parseListId(value) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function skipNotice() {
  console.log('Brevo is not configured yet. Skipping Brevo sync. Add BREVO_API_KEY in Netlify to enable email automation.');
  return Object.assign({}, SKIPPED);
}

function normaliseListIds(listIds) {
  if (!Array.isArray(listIds)) return [];
  return listIds.map(parseListId).filter((id) => id !== null);
}

async function brevoRequest(path, body) {
  const response = await fetch(BREVO_API_BASE + path, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': brevoApiKey(),
    },
    body: JSON.stringify(body),
  });

  const text = await response.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (err) {
      data = { raw: text };
    }
  }

  if (!response.ok) {
    const message = data.message || data.error || ('Brevo request failed with status ' + response.status);
    const error = new Error(message);
    error.statusCode = response.status;
    error.details = data;
    throw error;
  }

  return data;
}

async function upsertBrevoContact({ email, attributes, listIds } = {}) {
  if (!isBrevoConfigured()) return skipNotice();

  const payload = {
    email: String(email || '').trim(),
    updateEnabled: true,
    attributes: attributes || {},
  };

  const ids = normaliseListIds(listIds);
  if (ids.length) payload.listIds = ids;

  const data = await brevoRequest('/contacts', payload);
  return { ok: true, skipped: false, data };
}

async function sendBrevoEmail({ toEmail, toName, subject, htmlContent, textContent, tags } = {}) {
  if (!isBrevoConfigured()) return skipNotice();

  const payload = {
    sender: { email: senderEmail(), name: senderName() },
    to: [{ email: String(toEmail || '').trim(), name: String(toName || '').trim() || undefined }],
    subject: String(subject || ''),
    htmlContent: htmlContent || '',
    textContent: textContent || '',
  };

  if (Array.isArray(tags) && tags.length) payload.tags = tags;

  const data = await brevoRequest('/smtp/email', payload);
  return { ok: true, skipped: false, data };
}

module.exports = {
  BREVO_API_BASE,
  DEFAULT_SENDER_EMAIL,
  DEFAULT_SENDER_NAME,
  SKIPPED,
  isBrevoConfigured,
  parseListId,
  senderEmail,
  senderName,
  upsertBrevoContact,
  sendBrevoEmail,
};
