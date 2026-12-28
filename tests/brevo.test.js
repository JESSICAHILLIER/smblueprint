const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  isBrevoConfigured,
  parseListId,
  senderEmail,
  senderName,
  upsertBrevoContact,
  sendBrevoEmail,
} = require('../netlify/functions/lib/brevo');

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL_ENV);
}

describe('Brevo helper', () => {
  beforeEach(() => {
    restoreEnv();
    delete process.env.BREVO_API_KEY;
    delete process.env.BREVO_SENDER_EMAIL;
    delete process.env.BREVO_SENDER_NAME;
    global.fetch = async () => {
      throw new Error('fetch should not be called');
    };
  });

  afterEach(() => {
    restoreEnv();
    global.fetch = ORIGINAL_FETCH;
  });

  it('skips contact upserts when BREVO_API_KEY is unset', async () => {
    assert.equal(isBrevoConfigured(), false);
    const result = await upsertBrevoContact({
      email: 'jess@example.com',
      attributes: { FIRSTNAME: 'Jess' },
      listIds: [12],
    });
    assert.deepEqual(result, { skipped: true, reason: 'brevo_not_configured' });
  });

  it('skips transactional sends when BREVO_API_KEY is unset', async () => {
    const result = await sendBrevoEmail({
      toEmail: 'jess@example.com',
      toName: 'Jess',
      subject: 'Hello',
      htmlContent: '<p>Hello</p>',
      textContent: 'Hello',
      tags: ['test'],
    });
    assert.deepEqual(result, { skipped: true, reason: 'brevo_not_configured' });
  });

  it('uses the default sender details', () => {
    assert.equal(senderEmail(), 'hello@plumpmarketing.co.uk');
    assert.equal(senderName(), 'Jess Hillier');
  });

  it('parses list IDs as integers', () => {
    assert.equal(parseListId('42'), 42);
    assert.equal(parseListId(''), null);
    assert.equal(parseListId('abc'), null);
  });

  it('upserts a contact with updateEnabled true', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    const calls = [];
    global.fetch = async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 201,
        text: async () => JSON.stringify({ id: 21 }),
      };
    };

    const result = await upsertBrevoContact({
      email: 'amina@example.com',
      attributes: { FIRSTNAME: 'Amina', SOURCE: 'plumpmarketing.co.uk/masterclass' },
      listIds: ['17'],
    });

    assert.equal(result.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/contacts');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.headers['api-key'], 'xkeysib-test');
    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.email, 'amina@example.com');
    assert.equal(body.updateEnabled, true);
    assert.deepEqual(body.listIds, [17]);
    assert.equal(body.attributes.FIRSTNAME, 'Amina');
  });

  it('sends a transactional email through POST /smtp/email', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    process.env.BREVO_SENDER_EMAIL = 'hello@plumpmarketing.co.uk';
    process.env.BREVO_SENDER_NAME = 'Jess Hillier';
    const calls = [];
    global.fetch = async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 201,
        text: async () => JSON.stringify({ messageId: '<id@brevo>' }),
      };
    };

    const result = await sendBrevoEmail({
      toEmail: 'amina@example.com',
      toName: 'Amina Khan',
      subject: 'You are registered',
      htmlContent: '<p>Hello</p>',
      textContent: 'Hello',
      tags: ['masterclass-confirmation'],
    });

    assert.equal(result.ok, true);
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
    const body = JSON.parse(calls[0].options.body);
    assert.deepEqual(body.sender, { email: 'hello@plumpmarketing.co.uk', name: 'Jess Hillier' });
    assert.equal(body.to[0].email, 'amina@example.com');
    assert.equal(body.subject, 'You are registered');
    assert.deepEqual(body.tags, ['masterclass-confirmation']);
  });

  it('throws when Brevo returns an error', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    global.fetch = async () => ({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ message: 'Key not found' }),
    });

    await assert.rejects(
      () => upsertBrevoContact({ email: 'amina@example.com', attributes: {} }),
      /Key not found/
    );
  });
});
