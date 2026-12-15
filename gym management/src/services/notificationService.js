const nodemailer = require('nodemailer');

const BRAND = '365 FITNESS';
const LIME = '#c6f21d';
const CYAN = '#00d4ff';
const INK = '#06090a';

let transporter = null;
let transporterKey = '';

function isTest() {
  return process.env.NODE_ENV === 'test';
}

function log(...args) {
  if (!isTest()) console.log(...args);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function boolEnv(value) {
  return String(value || '').toLowerCase() === 'true';
}

function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST);
}

function getTransporter() {
  if (!smtpConfigured()) return null;

  const key = [
    process.env.SMTP_HOST,
    process.env.SMTP_PORT,
    process.env.SMTP_SECURE,
    process.env.SMTP_USER
  ].join('|');

  if (transporter && transporterKey === key) return transporter;

  const options = {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: boolEnv(process.env.SMTP_SECURE)
  };
  if (process.env.SMTP_USER) {
    options.auth = { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' };
  }

  transporter = nodemailer.createTransport(options);
  transporterKey = key;
  return transporter;
}

function mailFrom() {
  return process.env.MAIL_FROM || `${BRAND} <no-reply@365fitness.local>`;
}

/** Build a dark, branded, email-client-friendly HTML message. */
function renderEmail({ preheader, badge, heading, greeting, paragraphs = [], callout = null, footerNote = '' }) {
  const paragraphHtml = paragraphs
    .map(
      (text) =>
        `<p style="margin:0 0 14px;color:#c9d3d0;font-size:15px;line-height:1.65;">${text}</p>`
    )
    .join('');

  const calloutHtml = callout
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0;background:#0b1213;border:1px solid #233033;border-left:4px solid ${LIME};border-radius:12px;">
         <tr><td style="padding:18px 20px;">${callout}</td></tr>
       </table>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>${escapeHtml(BRAND)}</title>
</head>
<body style="margin:0;padding:0;background:${INK};font-family:Arial,Helvetica,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader || '')}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${INK};background-image:radial-gradient(rgba(255,255,255,0.06) 1px,transparent 1px);background-size:22px 22px;">
    <tr>
      <td align="center" style="padding:34px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
          <tr>
            <td style="padding:0 4px 20px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background:${LIME};color:${INK};font-weight:900;font-size:16px;letter-spacing:0.5px;padding:8px 12px;border-radius:9px;">365</td>
                  <td style="padding-left:10px;color:#ffffff;font-weight:800;font-size:20px;letter-spacing:2px;">FITNESS</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#0e1718;border:1px solid #223033;border-radius:20px;padding:34px 32px;box-shadow:0 24px 60px rgba(0,0,0,0.45);">
              <div style="display:inline-block;color:${LIME};background:rgba(198,242,29,0.1);border:1px solid rgba(198,242,29,0.25);font-size:11px;font-weight:800;letter-spacing:1.8px;text-transform:uppercase;padding:7px 11px;border-radius:999px;">${escapeHtml(badge)}</div>
              <h1 style="margin:20px 0 16px;color:#ffffff;font-size:30px;line-height:1.12;letter-spacing:-0.5px;font-weight:900;text-transform:uppercase;">${escapeHtml(heading)}</h1>
              ${greeting ? `<p style="margin:0 0 14px;color:#ffffff;font-size:16px;line-height:1.6;font-weight:700;">${escapeHtml(greeting)}</p>` : ''}
              ${paragraphHtml}
              ${calloutHtml}
              ${footerNote ? `<p style="margin:22px 0 0;padding-top:18px;border-top:1px solid #1e2a2d;color:#81908c;font-size:13px;line-height:1.6;">${footerNote}</p>` : ''}
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:22px 10px 0;color:#697773;font-size:12px;line-height:1.7;">
              <div style="color:${LIME};font-weight:800;letter-spacing:2px;">365 DAYS OF DEDICATION</div>
              <div style="margin-top:6px;">&copy; ${new Date().getFullYear()} ${escapeHtml(BRAND)}. All rights reserved.</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendMail({ to, subject, html, text }) {
  const transport = getTransporter();
  if (!transport) {
    log(`[notify:email:dev] ${subject} -> ${to}`);
    if (text) log(`[notify:email:dev] ${text.replace(/\s+/g, ' ').trim()}`);
    return { channel: 'email', status: 'logged' };
  }
  try {
    const info = await transport.sendMail({ from: mailFrom(), to, subject, html, text });
    return { channel: 'email', status: 'sent', messageId: info.messageId };
  } catch (err) {
    console.error(`[notify:email] Failed to send "${subject}" to ${to}:`, err.message);
    return { channel: 'email', status: 'failed', error: err.message };
  }
}

async function postWebhook(url, token, payload) {
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(Number(process.env.NOTIFY_TIMEOUT_MS || 10000))
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status}${body ? `: ${body.slice(0, 180)}` : ''}`);
    }
    return { channel: payload.type, status: 'sent' };
  } catch (err) {
    console.error(`[notify:${payload.type}] Webhook failed for ${payload.to}:`, err.message);
    return { channel: payload.type, status: 'failed', error: err.message };
  }
}

async function sendSms({ to, message, customer, meta }) {
  const url = process.env.SMS_WEBHOOK_URL;
  if (!url) {
    log(`[notify:sms:dev] ${message} -> ${to}`);
    return { channel: 'sms', status: 'skipped' };
  }
  if (!to) return { channel: 'sms', status: 'skipped' };
  return postWebhook(url, process.env.SMS_WEBHOOK_TOKEN, {
    to,
    message,
    type: 'sms',
    ...(customer ? { customer } : {}),
    ...(meta ? { meta } : {})
  });
}

async function sendWhatsApp({ to, message, customer, meta }) {
  const url = process.env.WHATSAPP_WEBHOOK_URL;
  if (!url) {
    log(`[notify:whatsapp:dev] ${message} -> ${to}`);
    return { channel: 'whatsapp', status: 'skipped' };
  }
  if (!to) return { channel: 'whatsapp', status: 'skipped' };
  return postWebhook(url, process.env.WHATSAPP_WEBHOOK_TOKEN, {
    to,
    message,
    type: 'whatsapp',
    ...(customer ? { customer } : {}),
    ...(meta ? { meta } : {})
  });
}

function anyConfigured() {
  return Boolean(
    smtpConfigured() ||
      process.env.SMS_WEBHOOK_URL ||
      process.env.WHATSAPP_WEBHOOK_URL
  );
}

function countSent(channels) {
  return Object.values(channels).filter((entry) => entry && entry.status === 'sent').length;
}

function countFailed(channels) {
  return Object.values(channels).filter((entry) => entry && entry.status === 'failed').length;
}

async function sendPasswordReset({ userType, user, code }) {
  const roleLabel = userType === 'owner' ? 'Owner' : 'Trainer';
  const subject = `${BRAND} password reset code: ${code}`;
  const text = `Hi ${user.name},\n\nYour ${BRAND} ${roleLabel} password reset code is ${code}.\nIt expires in 15 minutes. If you did not request this, you can ignore this email.\n\n— ${BRAND}`;

  const html = renderEmail({
    preheader: `Your ${BRAND} password reset code is ${code}. It expires in 15 minutes.`,
    badge: 'Password reset',
    heading: 'Reset your password',
    greeting: `Hi ${user.name},`,
    paragraphs: [
      `We received a request to reset the password for your <strong style="color:#ffffff;">${escapeHtml(BRAND)} ${roleLabel}</strong> account. Enter this one-time code to choose a new password:`
    ],
    callout: `<div style="color:#8d9b97;font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;margin-bottom:6px;">Your reset code</div>
      <div style="color:${LIME};font-size:34px;font-weight:900;letter-spacing:10px;font-family:'Courier New',Courier,monospace;">${escapeHtml(code)}</div>
      <div style="color:#8d9b97;font-size:13px;margin-top:8px;">Valid for 15 minutes &middot; Single use only</div>`,
    footerNote: 'If you did not request a password reset, no action is needed. Your current password will stay the same.'
  });

  const channels = { email: { status: 'skipped' }, sms: { status: 'skipped' }, whatsapp: { status: 'skipped' } };

  if (user.email) {
    channels.email = await sendMail({ to: user.email, subject, html, text });
  }
  if (user.phone && process.env.SMS_WEBHOOK_URL) {
    channels.sms = await sendSms({
      to: user.phone,
      message: `${BRAND}: Your ${roleLabel} password reset code is ${code}. It expires in 15 minutes.`,
      meta: { purpose: 'password_reset' }
    });
  }
  if (user.phone && process.env.WHATSAPP_WEBHOOK_URL) {
    channels.whatsapp = await sendWhatsApp({
      to: user.phone,
      message: `${BRAND}: Your ${roleLabel} password reset code is ${code}. It expires in 15 minutes.`,
      meta: { purpose: 'password_reset' }
    });
  }

  const configured = anyConfigured();
  if (!configured) {
    log(`[365 FITNESS] Password reset code for ${roleLabel} (${user.email || user.employee_id || user.id}): ${code} (valid 15 minutes)`);
  }

  return { configured, channels, sent: countSent(channels), failed: countFailed(channels) };
}

/**
 * Send membership expiry reminders by email, and by SMS/WhatsApp when
 * webhooks are configured. `daysBefore` is 5 or 0 (expiry day).
 */
async function sendExpiryReminder({ customer, daysBefore, endDate }) {
  const isToday = Number(daysBefore) === 0;
  const name = customer.full_name || 'Member';
  const packageName = customer.package_name || '365 FITNESS membership';
  const when = isToday ? 'today' : `in ${daysBefore} days`;
  const subject = isToday
    ? `Your ${BRAND} membership expires today`
    : `Your ${BRAND} membership expires in ${daysBefore} days`;

  const text = isToday
    ? `Hi ${name}, your ${packageName} membership at ${BRAND} expires today (${endDate}). Renew today to keep your streak alive!`
    : `Hi ${name}, your ${packageName} membership at ${BRAND} expires in ${daysBefore} days on ${endDate}. Renew at the front desk to keep your streak alive!`;

  const html = renderEmail({
    preheader: `${name}, your ${packageName} membership expires ${when}.`,
    badge: isToday ? 'Expires today' : `Renewal reminder · ${daysBefore} days left`,
    heading: isToday ? 'Your membership expires today' : `Your membership expires in ${daysBefore} days`,
    greeting: `Hi ${escapeHtml(name)},`,
    paragraphs: [
      `Your <strong style="color:#ffffff;">${escapeHtml(packageName)}</strong> membership at ${escapeHtml(BRAND)} is coming to an end.`,
      'Renew at the front desk to keep your routine, your progress and your streak going. Your trainer is ready when you are.'
    ],
    callout: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="color:#8d9b97;font-size:12px;padding:3px 0;">Membership</td><td align="right" style="color:#ffffff;font-size:14px;font-weight:700;padding:3px 0;">${escapeHtml(packageName)}</td></tr>
      <tr><td style="color:#8d9b97;font-size:12px;padding:3px 0;">Expiry date</td><td align="right" style="color:${isToday ? '#ff5f6d' : CYAN};font-size:14px;font-weight:800;padding:3px 0;">${escapeHtml(endDate)}</td></tr>
      <tr><td style="color:#8d9b97;font-size:12px;padding:3px 0;">Status</td><td align="right" style="color:${LIME};font-size:14px;font-weight:800;padding:3px 0;">${isToday ? 'Expires today' : 'Expiring soon'}</td></tr>
    </table>`,
    footerNote: '365 Days of Dedication. One more day. One more rep. One more renewal.'
  });

  const channels = { email: { status: 'skipped' }, sms: { status: 'skipped' }, whatsapp: { status: 'skipped' } };
  const customerMeta = { id: customer.id, full_name: customer.full_name };
  const meta = { purpose: 'membership_expiry', daysBefore: Number(daysBefore), endDate };

  if (customer.email) {
    channels.email = await sendMail({ to: customer.email, subject, html, text });
  }
  if (customer.phone) {
    channels.sms = await sendSms({ to: customer.phone, message: text, customer: customerMeta, meta });
    channels.whatsapp = await sendWhatsApp({ to: customer.phone, message: text, customer: customerMeta, meta });
  }

  return { channels, sent: countSent(channels), failed: countFailed(channels) };
}

module.exports = {
  BRAND,
  escapeHtml,
  renderEmail,
  smtpConfigured,
  anyConfigured,
  sendMail,
  sendSms,
  sendWhatsApp,
  sendPasswordReset,
  sendExpiryReminder
};
