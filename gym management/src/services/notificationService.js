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

function normalizePhone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (raw.startsWith('+')) return `+${digits}`;
  if (digits.startsWith('00')) digits = digits.slice(2);
  const countryCode = String(process.env.DEFAULT_COUNTRY_CODE || '91').replace(/\D/g, '') || '91';
  if (digits.length === 10) digits = `${countryCode}${digits}`;
  else if (digits.length === 11 && digits.startsWith('0')) digits = `${countryCode}${digits.slice(1)}`;
  return `+${digits}`;
}

function isTrue(value) {
  return String(value).toLowerCase() === 'true';
}

function twilioConfig() {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const smsFrom = process.env.TWILIO_SMS_FROM || process.env.TWILIO_FROM;
  const whatsappFrom = process.env.TWILIO_WHATSAPP_FROM;
  return {
    enabled: Boolean(sid && token),
    sid,
    token,
    smsFrom,
    whatsappFrom
  };
}

function metaWhatsAppConfig() {
  return {
    enabled: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN),
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
    token: process.env.WHATSAPP_ACCESS_TOKEN,
    version: process.env.WHATSAPP_API_VERSION || 'v23.0'
  };
}

async function sendTwilioMessage({ to, from, text }) {
  const cfg = twilioConfig();
  if (!cfg.enabled || !from || !to) return { skipped: true };
  const body = new URLSearchParams({ To: to, From: from, Body: text });
  const auth = Buffer.from(`${cfg.sid}:${cfg.token}`).toString('base64');
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${cfg.sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body,
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Twilio ${res.status}: ${detail.slice(0, 160)}`);
  }
  return { ok: true, status: res.status };
}

async function sendMetaWhatsApp({ to, text }) {
  const cfg = metaWhatsAppConfig();
  if (!cfg.enabled || !to) return { skipped: true };
  const res = await fetch(`https://graph.facebook.com/${cfg.version}/${cfg.phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: to.replace(/^\+/, ''),
      type: 'text',
      text: { body: text }
    })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Meta WhatsApp ${res.status}: ${detail.slice(0, 160)}`);
  }
  return { ok: true, status: res.status };
}

async function postWebhook(url, payload) {
  if (!url) return { skipped: true };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000)
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    console.error('[notify] webhook error:', err.message);
    return { ok: false, error: err.message };
  }
}

function resolveChannels(channels) {
  if (Array.isArray(channels) && channels.length) return channels;
  if (process.env.NOTIFY_CHANNELS) {
    return process.env.NOTIFY_CHANNELS.split(',').map((c) => c.trim().toLowerCase()).filter(Boolean);
  }
  return ['whatsapp', 'sms', 'email'];
}

function channelEnabled(name) {
  if (name === 'email') return isTrue(process.env.ENABLE_EMAIL_NOTIFICATIONS);
  if (name === 'sms') return isTrue(process.env.ENABLE_SMS_NOTIFICATIONS);
  if (name === 'whatsapp') return isTrue(process.env.ENABLE_WHATSAPP_NOTIFICATIONS);
  return false;
}

async function sendEmail({ toEmail, subject, text, html }) {
  if (!toEmail || !channelEnabled('email')) return 'skipped';
  const tx = getTransporter();
  if (!tx) {
    console.log('[notify][email:dry-run]', { toEmail, subject, text });
    return 'logged';
  }
  try {
    await tx.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: toEmail,
      subject,
      text,
      html: html || `<p>${String(text).replace(/\n/g, '<br>')}</p>`
    });
    return 'sent';
  } catch (err) {
    console.error('[notify] email error:', err.message);
    return 'failed';
  }
}

async function sendSms({ toPhone, text }) {
  if (!toPhone || !channelEnabled('sms')) return 'skipped';
  const to = normalizePhone(toPhone);
  if (!to) return 'skipped';
  const twilio = twilioConfig();

  try {
    if (twilio.enabled && twilio.smsFrom) {
      await sendTwilioMessage({ to, from: twilio.smsFrom, text });
      return 'sent';
    }
    if (process.env.SMS_WEBHOOK_URL) {
      const result = await postWebhook(process.env.SMS_WEBHOOK_URL, { channel: 'sms', to, text });
      return result.ok ? 'sent' : 'failed';
    }
    console.log('[notify][sms:dry-run]', { to, text });
    return 'logged';
  } catch (err) {
    console.error('[notify] SMS error:', err.message);
    return 'failed';
  }
}

async function sendWhatsApp({ toPhone, text }) {
  if (!toPhone || !channelEnabled('whatsapp')) return 'skipped';
  const to = normalizePhone(toPhone);
  if (!to) return 'skipped';
  const twilio = twilioConfig();
  const meta = metaWhatsAppConfig();

  try {
    if (twilio.enabled && twilio.whatsappFrom) {
      await sendTwilioMessage({
        to: `whatsapp:${to}`,
        from: twilio.whatsappFrom.startsWith('whatsapp:') ? twilio.whatsappFrom : `whatsapp:${twilio.whatsappFrom}`,
        text
      });
      return 'sent';
    }
    if (meta.enabled) {
      await sendMetaWhatsApp({ to, text });
      return 'sent';
    }
    if (process.env.WHATSAPP_WEBHOOK_URL) {
      const result = await postWebhook(process.env.WHATSAPP_WEBHOOK_URL, { channel: 'whatsapp', to, text });
      return result.ok ? 'sent' : 'failed';
    }
    console.log('[notify][whatsapp:dry-run]', { to, text });
    return 'logged';
  } catch (err) {
    console.error('[notify] WhatsApp error:', err.message);
    return 'failed';
  }
}

async function sendNotification({ toEmail, toPhone, subject, text, html, channels }) {
  const results = { email: 'skipped', sms: 'skipped', whatsapp: 'skipped' };
  const requested = resolveChannels(channels);

  await Promise.all(requested.map(async (channel) => {
    if (channel === 'email') {
      results.email = await sendEmail({ toEmail, subject, text, html });
    } else if (channel === 'sms') {
      results.sms = await sendSms({ toPhone, text });
    } else if (channel === 'whatsapp') {
      results.whatsapp = await sendWhatsApp({ toPhone, text });
    }
  }));

  console.log('[notify] delivery result:', results);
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
    }),
    resetCode: (c) => ({
      subject: '365 FITNESS Password Reset Code',
      text: `Your 365 FITNESS password reset code is ${c.code}. It expires in 10 minutes.`
    })
  };
}

function wasDelivered(results) {
  return Object.values(results).some((status) => status === 'sent');
}

module.exports = {
  sendNotification,
  templates,
  normalizePhone,
  wasDelivered,
  twilioConfig,
  metaWhatsAppConfig
};
