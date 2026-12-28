const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const paymentHtml = fs.readFileSync(path.join(__dirname, '..', 'payment.html'), 'utf8');

describe('Payment page Pitch Edit options', () => {
  it('does not offer The Pitch Edit as a Blueprint add-on', () => {
    assert.doesNotMatch(paymentHtml, /Add The Pitch Edit/);
    assert.doesNotMatch(paymentHtml, /pitch-edit-addon/);
    assert.doesNotMatch(paymentHtml, /includePitchEdit:\s*pitchOn/);
    assert.match(paymentHtml, /Everything in The Pitch Edit is already included in the Blueprint/);
  });

  it('offers a standalone Just The Pitch Edit checkout on the payment page', () => {
    assert.match(paymentHtml, /Just The Pitch Edit/);
    assert.match(paymentHtml, /data-plan="pitchedit"/);
    assert.match(paymentHtml, /create-pitch-edit-intent/);
    assert.match(paymentHtml, /\/pitch-edit-success/);
    assert.match(paymentHtml, /AED 135/);
  });

  it('keeps the 14-day Pitch Edit credit path for Blueprint Pay in Full', () => {
    assert.match(paymentHtml, /Have a Pitch Edit credit code\?/);
    assert.match(paymentHtml, /AED 5,364/);
    assert.match(paymentHtml, /validate-pitch-edit-credit/);
  });
});
