# Brevo and Netlify email automation setup

This guide is for Jess. It is not linked from the public site.

The website already accepts `/masterclass` registrations and Pitch Edit payments without Brevo. Email automation starts as soon as the environment variables below are saved in Netlify and the Stripe webhook is registered.

Do not use Zapier or MailerLite for this flow.

## 1. Netlify environment variables

In Netlify: Site configuration, then Environment variables. Add:

| Variable | Required | Example or notes |
| --- | --- | --- |
| `BREVO_API_KEY` | Yes, to send email | Brevo API key, starts with `xkeysib-` |
| `BREVO_SENDER_EMAIL` | Optional | Defaults to `hello@plumpmarketing.co.uk` |
| `BREVO_SENDER_NAME` | Optional | Defaults to `Jess Hillier` |
| `BREVO_MASTERCLASS_LIST_ID` | Yes, to add registrants to the masterclass list | Numeric list ID from Brevo, for example `12` |
| `BREVO_PITCH_EDIT_LIST_ID` | Yes, to add buyers to the Pitch Edit list | Numeric list ID from Brevo, for example `13` |
| `STRIPE_WEBHOOK_SECRET` | Yes, for Pitch Edit purchase emails | Signing secret from the Stripe webhook, starts with `whsec_` |

`STRIPE_SECRET_KEY` should already be set. The webhook uses it to confirm the payment and to generate the same AED 135 Blueprint credit code shown on `/pitch-edit-success`.

After saving variables, trigger a new deploy if Netlify asks for one. New sign-ups and purchases then sync automatically.

Until `BREVO_API_KEY` is set:

- `/masterclass` still shows the confirmation screen and WhatsApp step
- Pitch Edit checkout and download still work
- The functions log a notice and skip Brevo

Until `STRIPE_WEBHOOK_SECRET` is set, the webhook returns HTTP 400 and does not process events. Pitch Edit payments themselves are unchanged.

## 2. Brevo account setup

1. Create a free Brevo account at [https://www.brevo.com](https://www.brevo.com).
2. Open **Senders, Domains & Dedicated IPs** and add `plumpmarketing.co.uk`.
3. Authenticate the domain:
   - Add the Brevo DKIM records in the domain DNS.
   - Add a DMARC record if one is not already present, for example `v=DMARC1; p=none; rua=mailto:hello@plumpmarketing.co.uk`.
   - Wait until Brevo shows the domain as authenticated.
4. Confirm the sender `Jess Hillier <hello@plumpmarketing.co.uk>`.
5. Create two contact lists:
   - `Masterclass - 17 Jan 2027`
   - `Pitch Edit Buyers`
6. Copy each list ID from the list URL or list settings. Paste them into `BREVO_MASTERCLASS_LIST_ID` and `BREVO_PITCH_EDIT_LIST_ID`.
7. Create these contact attributes if they are not already present. Names must be uppercase.

Masterclass list attributes:

| Attribute | Type |
| --- | --- |
| `FIRSTNAME` | Text (already in Brevo) |
| `MASTERCLASS_DATE` | Text |
| `SOURCE` | Text |

Pitch Edit list attributes:

| Attribute | Type |
| --- | --- |
| `FIRSTNAME` | Text (already in Brevo) |
| `PITCH_EDIT_BUYER` | Boolean |
| `PITCH_EDIT_PURCHASED_AT` | Text |
| `BLUEPRINT_CREDIT_CODE` | Text |
| `BLUEPRINT_CREDIT_EXPIRES` | Text |
| `BLUEPRINT_CREDIT_URL` | Text |

8. Open **SMTP & API**, then **API keys**, and generate a key. Paste it into `BREVO_API_KEY`. Keep the key private.

The live site writes these values automatically:

- Masterclass: `MASTERCLASS_DATE` = `2027-01-17 20:00 Asia/Dubai`, `SOURCE` = `plumpmarketing.co.uk/masterclass`
- Pitch Edit: buyer flag, purchase time, personal credit code, expiry, and `/payment?credit=...` link

## 3. Stripe webhook

Pitch Edit checkout creates a Stripe PaymentIntent. It does not use Checkout Sessions. Enable the PaymentIntent event so each standalone AED 135 purchase can trigger the welcome email.

1. Open the Stripe Dashboard for the same account as `STRIPE_SECRET_KEY`.
2. Go to **Developers**, then **Webhooks**, then **Add endpoint**.
3. Endpoint URL:

```
https://plumpmarketing.co.uk/.netlify/functions/stripe-webhook
```

4. Enable this event:

```
payment_intent.succeeded
```

You may also enable `checkout.session.completed`. The function ignores that event unless the session belongs to a standalone Pitch Edit PaymentIntent. Blueprint, Starter Sprint, and Pitch Edit add-on payments are ignored either way.

5. Copy the endpoint signing secret into Netlify as `STRIPE_WEBHOOK_SECRET`.
6. Send a test event from Stripe, or buy a real Pitch Edit, and confirm the function returns HTTP 200.

The emailed credit code matches the code on `/pitch-edit-success` and the `/payment?credit=...` link. The code lasts 14 days from purchase.

## 4. Brevo automations

Create these as Brevo automations. Use the copy below as written. Transactional confirmation and Pitch Edit welcome emails are already sent by the website, so these automations cover the follow-up sequence only.

Enrolment close for the masterclass sequence is 48 hours after the live session, when the replay window ends.

### Masterclass: 24-hour reminder

**Trigger:** contact added to `Masterclass - 17 Jan 2027`  
**Wait:** until 24 hours before Sunday 17 January 2027, 8:00 PM Dubai time  
**Subject:** Tomorrow at 8:00 PM Dubai time

Hi {{ contact.FIRSTNAME }},

This is a reminder that the free live masterclass is tomorrow, Sunday 17 January 2027, at 8:00 PM Dubai time.

Join live for the teaching and Q&A. The Zoom link is shared in the WhatsApp group, not on the registration page.

If you have not joined the group yet, use the same WhatsApp button from the confirmation screen on plumpmarketing.co.uk/masterclass.

This session is free. An optional paid Blueprint programme is introduced at the end. No purchase is required to attend.

Jess  
Plump Marketing

### Masterclass: 1-hour reminder

**Trigger:** contact added to `Masterclass - 17 Jan 2027`  
**Wait:** until 1 hour before Sunday 17 January 2027, 8:00 PM Dubai time  
**Subject:** We start in one hour

Hi {{ contact.FIRSTNAME }},

The free live masterclass starts in one hour, at 8:00 PM Dubai time today.

Please open the WhatsApp group now so you have the Zoom link ready. Bring the question you most want answered in the live Q&A.

See you shortly.

Jess  
Plump Marketing

### Masterclass: 48-hour replay and enrolment close

**Trigger:** contact added to `Masterclass - 17 Jan 2027`  
**Wait:** until 48 hours after Sunday 17 January 2027, 8:00 PM Dubai time  
**Subject:** Your 48-hour replay, and enrolment closes tonight

Hi {{ contact.FIRSTNAME }},

Thank you for registering for the masterclass. If you joined live, or if you are catching up now, the replay is available for 48 hours after the session.

If the longer route feels like a fit, The Dubai Social Media Blueprint January 2027 intake is open until this replay window closes.

The Blueprint includes:

- 12 months of training and access to the core materials
- 12 months of direct support
- 1 private 30-minute kickoff call
- Weekly coaching and the weekly paid job board

You can enrol at plumpmarketing.co.uk/payment:

- AED 5,499 pay in full
- Tamara, where eligible
- 3 x AED 2,000
- 6 x AED 1,000

There is no obligation to buy. The masterclass stands on its own.

Jess  
Plump Marketing

### Pitch Edit: Day 4 check-in

**Trigger:** contact added to `Pitch Edit Buyers`  
**Wait:** 4 days  
**Subject:** How are the pitches feeling?

Hi {{ contact.FIRSTNAME }},

You bought The Pitch Edit a few days ago. I hope the guide is already helping you write outreach that sounds commercial and easy to reply to.

If you want the full training route after the guide, your AED 135 Pitch Edit purchase can still count towards The Dubai Social Media Blueprint for 14 days from purchase.

Your personal credit code is {{ contact.BLUEPRINT_CREDIT_CODE }}.  
Use it here: {{ contact.BLUEPRINT_CREDIT_URL }}

The code is checked on our server before any discount is applied.

Jess  
Plump Marketing

### Pitch Edit: Day 10 reminder

**Trigger:** contact added to `Pitch Edit Buyers`  
**Wait:** 10 days  
**Subject:** Your AED 135 Blueprint credit is still available

Hi {{ contact.FIRSTNAME }},

A short reminder: your Pitch Edit purchase still counts towards The Dubai Social Media Blueprint if you upgrade within 14 days.

Your personal credit code: {{ contact.BLUEPRINT_CREDIT_CODE }}  
Upgrade link: {{ contact.BLUEPRINT_CREDIT_URL }}

The Blueprint is AED 5,499 pay in full, or Tamara where eligible, or 3 x AED 2,000, or 6 x AED 1,000. It includes 12 months of training and direct support, 1 private 30-minute kickoff call, and the weekly paid job board.

If now is not the right time, keep using the guide. The credit simply ends after the 14-day window.

Jess  
Plump Marketing

### Pitch Edit: Day 13 final reminder

**Trigger:** contact added to `Pitch Edit Buyers`  
**Wait:** 13 days  
**Subject:** 24 hours left on your AED 135 credit

Hi {{ contact.FIRSTNAME }},

Your Pitch Edit upgrade credit ends in 24 hours.

Your personal credit code: {{ contact.BLUEPRINT_CREDIT_CODE }}  
Expiry: {{ contact.BLUEPRINT_CREDIT_EXPIRES }}  
Upgrade link: {{ contact.BLUEPRINT_CREDIT_URL }}

If you upgrade before then, AED 135 is taken off the Blueprint enrolment. After that, the usual checkout prices apply: AED 5,499 pay in full, Tamara where eligible, 3 x AED 2,000, or 6 x AED 1,000.

Jess  
Plump Marketing

## 5. What the website sends immediately

These two emails are sent by Netlify Functions, not by the automations above.

**Masterclass confirmation**, sent on form submit:

- Confirms Sunday 17 January 2027, 8:00 PM Dubai time
- Points women to the WhatsApp group for the Zoom link
- Asks men to DM Jess on Instagram for joining instructions

**Pitch Edit welcome**, sent after `payment_intent.succeeded` for a standalone AED 135 purchase:

- Confirms the purchase
- Includes the personal credit code, the 14-day expiry date, and the `/payment?credit=...` link

## 6. Quick checks after go-live

1. Submit `/masterclass` with a real inbox. Confirm the contact appears on the masterclass list and the confirmation email arrives.
2. Complete a Pitch Edit payment. Confirm `/pitch-edit-success` still shows the download and credit code.
3. Confirm the buyer appears on the Pitch Edit Buyers list and the welcome email contains the same code.
4. Open the emailed `/payment?credit=...` link and check that checkout accepts the code.
