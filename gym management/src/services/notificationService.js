const nodemailer = require('nodemailer');

let transporter = null;

function isTrue(value) {
  return String(value).toLowerCase() === 'true';
}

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

/**
 * Email is the only outbound channel left in the app. It is used solely for
 * password-reset codes; automated expiry reminders have been removed. When
 * SMTP is not configured the code is still printed to the server console by
 * the auth route, so resets remain testable.
 */
async function sendNotification({ toEmail, subject, text, html }) {
  if (!toEmail || !isTrue(process.env.ENABLE_EMAIL_NOTIFICATIONS)) return 'skipped';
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

module.exports = { sendNotification };
