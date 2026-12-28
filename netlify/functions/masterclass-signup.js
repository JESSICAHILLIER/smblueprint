// Registers a /masterclass sign-up and, when Brevo is configured, upserts the
// contact and sends the confirmation email. The form UX always succeeds for a
// valid registration, even before BREVO_API_KEY is added in Netlify.
const { upsertBrevoContact, sendBrevoEmail, parseListId, isBrevoConfigured } = require('./lib/brevo');
const { firstName, masterclassConfirmationEmail } = require('./lib/emails');

const MASTERCLASS_DATE = '2027-01-17 20:00 Asia/Dubai';
const SOURCE = 'plumpmarketing.co.uk/masterclass';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};

function json(statusCode, body) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}

function parseBody(event) {
  const raw = event.body || '';
  const decoded = event.isBase64Encoded ? Buffer.from(raw, 'base64').toString('utf8') : raw;
  const contentType = String((event.headers && (event.headers['content-type'] || event.headers['Content-Type'])) || '').toLowerCase();

  if (!decoded) return {};

  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(decoded).entries());
  }

  try {
    return JSON.parse(decoded);
  } catch (err) {
    if (decoded.includes('=')) return Object.fromEntries(new URLSearchParams(decoded).entries());
    throw err;
  }
}

function clean(value) {
  return String(value || '').trim();
}

function validateSignup(body) {
  const honeypot = clean(body['bot-field'] || body.bot_field || body.botField);
  if (honeypot) return { ok: true, honeypot: true };

  const name = clean(body.name);
  const email = clean(body.email).toLowerCase();
  const whatsapp = clean(body.whatsapp || body.phone);
  const gender = clean(body.gender);
  const currentStage = clean(body.current_stage || body.currentStage);
  const mainGoal = clean(body.main_goal || body.mainGoal);
  const supportReadiness = clean(body.support_readiness || body.supportReadiness);
  const instagram = clean(body.instagram || body.instagram_handle);

  if (!name) return { ok: false, error: 'Please enter your name.' };
  if (!email || !EMAIL_PATTERN.test(email)) return { ok: false, error: 'Please enter a valid email address.' };
  if (!whatsapp) return { ok: false, error: 'Please enter your WhatsApp number.' };
  if (!gender) return { ok: false, error: 'Please choose which best describes you.' };
  if (!currentStage) return { ok: false, error: 'Please choose where you are at right now.' };
  if (!mainGoal) return { ok: false, error: 'Please choose what you would most like to achieve.' };
  if (!supportReadiness) return { ok: false, error: 'Please choose what you would be looking for next.' };

  return {
    ok: true,
    honeypot: false,
    signup: {
      name,
      email,
      whatsapp,
      gender,
      currentStage,
      mainGoal,
      supportReadiness,
      instagram,
    },
  };
}

async function syncSignupToBrevo(signup) {
  if (!isBrevoConfigured()) {
    await upsertBrevoContact({ email: signup.email });
    return false;
  }

  const listId = parseListId(process.env.BREVO_MASTERCLASS_LIST_ID);
  const attributes = {
    FIRSTNAME: firstName(signup.name),
    MASTERCLASS_DATE,
    SOURCE,
  };

  const contactResult = await upsertBrevoContact({
    email: signup.email,
    attributes,
    listIds: listId ? [listId] : [],
  });
  if (contactResult.skipped) return false;

  const email = masterclassConfirmationEmail({ name: signup.name, gender: signup.gender });
  const sendResult = await sendBrevoEmail({
    toEmail: signup.email,
    toName: signup.name,
    subject: email.subject,
    htmlContent: email.htmlContent,
    textContent: email.textContent,
    tags: ['masterclass-confirmation'],
  });

  return !sendResult.skipped;
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return json(405, { ok: false, error: 'Method not allowed' });
  }

  let body;
  try {
    body = parseBody(event);
  } catch (err) {
    return json(400, { ok: false, error: 'Invalid request body' });
  }

  const validated = validateSignup(body);
  if (!validated.ok) return json(400, { ok: false, error: validated.error });
  if (validated.honeypot) return json(200, { ok: true, brevoSynced: false });

  let brevoSynced = false;
  try {
    brevoSynced = await syncSignupToBrevo(validated.signup);
  } catch (err) {
    console.error('Masterclass Brevo sync failed', err);
    brevoSynced = false;
  }

  return json(200, { ok: true, brevoSynced });
};

exports.validateSignup = validateSignup;
exports.parseBody = parseBody;
