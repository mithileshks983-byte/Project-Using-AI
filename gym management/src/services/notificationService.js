const nodemailer = require('nodemailer');

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass || String(user).includes('your_email')) return null;
  transporter = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE) === 'true',
    auth: { user, pass }
  });
  return transporter;
}

async function postWebhook(url, payload) {
  if (!url) return { skipped: true };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    console.error('[notify] webhook error:', err.message);
    return { ok: false, error: err.message };
  }
}

async function sendNotification({ toEmail, toPhone, subject, text, html }) {
  const results = { email: 'skipped', sms: 'skipped', whatsapp: 'skipped' };

  if (String(process.env.ENABLE_EMAIL_NOTIFICATIONS) === 'true' && toEmail) {
    const tx = getTransporter();
    if (tx) {
      try {
        await tx.sendMail({
          from: process.env.MAIL_FROM || process.env.SMTP_USER,
          to: toEmail,
          subject,
          text,
          html: html || `<p>${String(text).replace(/\n/g, '<br>')}</p>`
        });
        results.email = 'sent';
      } catch (err) {
        console.error('[notify] email error:', err.message);
        results.email = 'failed';
      }
    } else {
      console.log('[notify][email:dry-run]', { toEmail, subject, text });
      results.email = 'logged';
    }
  }

  const payload = { to: toPhone, subject, text };
  if (String(process.env.ENABLE_SMS_NOTIFICATIONS) === 'true' && toPhone) {
    if (process.env.SMS_WEBHOOK_URL) {
      results.sms = await postWebhook(process.env.SMS_WEBHOOK_URL, { channel: 'sms', ...payload });
    } else {
      console.log('[notify][sms:template]', payload);
      results.sms = 'logged';
    }
  }

  if (String(process.env.ENABLE_WHATSAPP_NOTIFICATIONS) === 'true' && toPhone) {
    if (process.env.WHATSAPP_WEBHOOK_URL) {
      results.whatsapp = await postWebhook(process.env.WHATSAPP_WEBHOOK_URL, { channel: 'whatsapp', ...payload });
    } else {
      console.log('[notify][whatsapp:template]', payload);
      results.whatsapp = 'logged';
    }
  }

  return results;
}

function templates() {
  return {
    paymentRecorded: (c) => ({
      subject: `Payment Received - ${c.packageName} | 365 FITNESS`,
      text: `Hi ${c.fullName}, we received your payment of ₹${Number(c.amount).toLocaleString('en-IN')} for the ${c.packageName} package. Your membership is active from ${c.startDate} to ${c.endDate}. - 365 FITNESS`
    }),
    expirySoon: (c) => ({
      subject: `Your 365 FITNESS membership expires in ${c.daysLeft} day${c.daysLeft === 1 ? '' : 's'}`,
      text: `Hi ${c.fullName}, your ${c.packageName} membership expires on ${c.endDate} (in ${c.daysLeft} day${c.daysLeft === 1 ? '' : 's'}). Please renew to avoid interruption. - 365 FITNESS`
    }),
    expiryToday: (c) => ({
      subject: 'Your 365 FITNESS membership expires today',
      text: `Hi ${c.fullName}, your ${c.packageName} membership expires today (${c.endDate}). Renew now to keep your access active. - 365 FITNESS`
    })
  };
}

module.exports = { sendNotification, templates };
