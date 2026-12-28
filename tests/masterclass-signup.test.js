const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { handler } = require('../netlify/functions/masterclass-signup');
const { masterclassConfirmationEmail } = require('../netlify/functions/lib/emails');

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL_ENV);
}

function validBody(overrides) {
  return Object.assign({
    name: 'Amina Khan',
    email: 'amina@example.com',
    whatsapp: '+971501234567',
    gender: 'woman',
    current_stage: 'Just exploring my options',
    main_goal: "I'm not sure yet",
    support_readiness: "I'm not sure yet",
  }, overrides || {});
}

function postEvent(body, headers) {
  return {
    httpMethod: 'POST',
    headers: Object.assign({ 'content-type': 'application/json' }, headers || {}),
    body: JSON.stringify(body),
  };
}

describe('masterclass-signup', () => {
  beforeEach(() => {
    restoreEnv();
    delete process.env.BREVO_API_KEY;
    delete process.env.BREVO_MASTERCLASS_LIST_ID;
    global.fetch = async () => {
      throw new Error('fetch should not be called');
    };
  });

  afterEach(() => {
    restoreEnv();
    global.fetch = ORIGINAL_FETCH;
  });

  it('answers CORS preflight', async () => {
    const response = await handler({ httpMethod: 'OPTIONS', headers: {} });
    assert.equal(response.statusCode, 204);
    assert.equal(response.headers['Access-Control-Allow-Origin'], '*');
  });

  it('rejects missing name or email', async () => {
    const response = await handler(postEvent(validBody({ email: '' })));
    assert.equal(response.statusCode, 400);
    const body = JSON.parse(response.body);
    assert.equal(body.ok, false);
  });

  it('returns ok without calling Brevo when BREVO_API_KEY is unset', async () => {
    const response = await handler(postEvent(validBody()));
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), { ok: true, brevoSynced: false });
  });

  it('ignores honeypot submissions', async () => {
    const response = await handler(postEvent(validBody({ bot_field: 'spam' })));
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), { ok: true, brevoSynced: false });
  });

  it('upserts the contact and sends the confirmation email when Brevo is configured', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    process.env.BREVO_MASTERCLASS_LIST_ID = '17';
    const calls = [];
    global.fetch = async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      return { ok: true, status: 201, text: async () => '{}' };
    };

    const response = await handler(postEvent(validBody()));
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), { ok: true, brevoSynced: true });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/contacts');
    assert.equal(calls[0].body.updateEnabled, true);
    assert.deepEqual(calls[0].body.listIds, [17]);
    assert.equal(calls[0].body.attributes.FIRSTNAME, 'Amina');
    assert.equal(calls[0].body.attributes.MASTERCLASS_DATE, '2027-01-17 20:00 Asia/Dubai');
    assert.equal(calls[0].body.attributes.SOURCE, 'plumpmarketing.co.uk/masterclass');
    assert.equal(calls[1].url, 'https://api.brevo.com/v3/smtp/email');
    assert.match(calls[1].body.subject, /17 January 2027/);
    assert.doesNotMatch(calls[1].body.htmlContent, /\u2014/);
    assert.doesNotMatch(calls[1].body.textContent, /\u2014/);
  });

  it('still returns ok if Brevo fails after the key is set', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    global.fetch = async () => ({
      ok: false,
      status: 500,
      text: async () => JSON.stringify({ message: 'Brevo unavailable' }),
    });

    const response = await handler(postEvent(validBody()));
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), { ok: true, brevoSynced: false });
  });

  it('writes confirmation copy in British English without em dashes', () => {
    const email = masterclassConfirmationEmail({ name: 'Amina Khan', gender: 'woman' });
    assert.match(email.textContent, /Sunday 17 January 2027, 8:00 PM Dubai time/);
    assert.match(email.textContent, /48-hour replay/);
    assert.doesNotMatch(email.subject + email.textContent + email.htmlContent, /\u2014/);
  });
});
