// Transactional email copy for Brevo. British English, no em dashes.

const MASTERCLASS_DATE_LABEL = 'Sunday 17 January 2027, 8:00 PM Dubai time';
const MASTERCLASS_WHATSAPP_URL = 'https://chat.whatsapp.com/F070qRr0usl8eESgGhT3lE?mode=gi_t';
const INSTAGRAM_URL = 'https://www.instagram.com/jessfromplump/';

function firstName(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return 'there';
  return trimmed.split(/\s+/)[0];
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapHtml(paragraphs) {
  const body = paragraphs.map((line) => '<p style="margin:0 0 16px;line-height:1.55;">' + line + '</p>').join('');
  return (
    '<div style="font-family:Georgia,serif;font-size:16px;color:#111111;max-width:560px;">'
    + body
    + '<p style="margin:24px 0 0;line-height:1.55;">Jess<br>Plump Marketing</p>'
    + '</div>'
  );
}

function masterclassConfirmationEmail({ name, gender } = {}) {
  const greeting = firstName(name);
  const isMan = String(gender || '').toLowerCase() === 'man';
  const accessText = isMan
    ? 'The WhatsApp group is currently for women attending the session. To receive joining instructions, please DM me on Instagram: ' + INSTAGRAM_URL
    : 'The live Zoom link is shared in the WhatsApp group, not on the registration page. Please join the group so you receive it: ' + MASTERCLASS_WHATSAPP_URL;
  const accessHtml = isMan
    ? 'The WhatsApp group is currently for women attending the session. To receive joining instructions, please DM me on Instagram: <a href="' + INSTAGRAM_URL + '">instagram.com/jessfromplump</a>.'
    : 'The live Zoom link is shared in the WhatsApp group, not on the registration page. Please join the group so you receive it: <a href="' + MASTERCLASS_WHATSAPP_URL + '">Join the WhatsApp group</a>.';

  const subject = 'You are registered for Sunday 17 January 2027';
  const textContent = [
    'Hi ' + greeting + ',',
    '',
    'Thank you for registering for the free live masterclass on UGC and social media management.',
    '',
    MASTERCLASS_DATE_LABEL,
    '',
    'Join live for the teaching and Q&A. Registered attendees will also receive a 48-hour replay.',
    '',
    accessText,
    '',
    'This session is free. An optional paid Dubai Social Media Blueprint training and mentorship programme will be introduced at the end. No purchase is required to attend.',
    '',
    'Jess',
    'Plump Marketing',
  ].join('\n');

  const htmlContent = wrapHtml([
    'Hi ' + escapeHtml(greeting) + ',',
    'Thank you for registering for the free live masterclass on UGC and social media management.',
    '<strong>' + MASTERCLASS_DATE_LABEL + '</strong>',
    'Join live for the teaching and Q&amp;A. Registered attendees will also receive a 48-hour replay.',
    accessHtml,
    'This session is free. An optional paid Dubai Social Media Blueprint training and mentorship programme will be introduced at the end. No purchase is required to attend.',
  ]);

  return { subject, htmlContent, textContent };
}

function pitchEditWelcomeEmail({ name, creditCode, expiresLabel, creditUrl } = {}) {
  const greeting = firstName(name);
  const subject = 'Your Pitch Edit download and AED 135 Blueprint credit';
  const textContent = [
    'Hi ' + greeting + ',',
    '',
    'Thank you for buying The Pitch Edit. Your 30-page UAE UGC pitch guide is ready on the download page after checkout, and Stripe has sent your receipt.',
    '',
    'Your AED 135 already counts towards The Dubai Social Media Blueprint if you upgrade within 14 days. You do not pay for the guide twice.',
    '',
    'Your personal credit code: ' + creditCode,
    'Valid until: ' + expiresLabel,
    '',
    'Use this one-click link to apply the credit at checkout:',
    creditUrl,
    '',
    'The code is checked on our server before any discount is applied.',
    '',
    'The Blueprint is AED 5,499 pay in full, or Tamara where eligible, or 3 x AED 2,000, or 6 x AED 1,000. It includes 12 months of training and direct support, 1 private 30-minute kickoff call, and the weekly paid job board.',
    '',
    'Jess',
    'Plump Marketing',
  ].join('\n');

  const htmlContent = wrapHtml([
    'Hi ' + escapeHtml(greeting) + ',',
    'Thank you for buying The Pitch Edit. Your 30-page UAE UGC pitch guide is ready on the download page after checkout, and Stripe has sent your receipt.',
    'Your AED 135 already counts towards The Dubai Social Media Blueprint if you upgrade within 14 days. You do not pay for the guide twice.',
    '<strong>Your personal credit code: ' + escapeHtml(creditCode) + '</strong><br>Valid until: ' + escapeHtml(expiresLabel),
    'Use this one-click link to apply the credit at checkout:<br><a href="' + escapeHtml(creditUrl) + '">' + escapeHtml(creditUrl) + '</a>',
    'The code is checked on our server before any discount is applied.',
    'The Blueprint is AED 5,499 pay in full, or Tamara where eligible, or 3 x AED 2,000, or 6 x AED 1,000. It includes 12 months of training and direct support, 1 private 30-minute kickoff call, and the weekly paid job board.',
  ]);

  return { subject, htmlContent, textContent };
}

module.exports = {
  MASTERCLASS_DATE_LABEL,
  firstName,
  masterclassConfirmationEmail,
  pitchEditWelcomeEmail,
};
