import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

/**
 * Optional SMTP mailer (password-reset email).
 *
 * Email is NOT live until SMTP_HOST / SMTP_USER / SMTP_PASS /
 * MAIL_FROM are set in the server environment. When unconfigured,
 * sendMail reports { sent: false, reason: 'not_configured' } and the
 * caller must not claim an email was delivered. The reset token flow
 * itself (hashed, expiring, single-use) works regardless; only the
 * delivery channel needs SMTP credentials.
 */
export function isMailConfigured() {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.MAIL_FROM);
}

let transporter = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
  }
  return transporter;
}

/** Test hook: swap the transport (or reset with null). */
export function __setTransporterForTests(value) {
  transporter = value;
}

export async function sendMail({ to, subject, text, html }) {
  if (!isMailConfigured() && !transporter) {
    logger.warn('sendMail skipped: SMTP is not configured');
    return { sent: false, reason: 'not_configured' };
  }
  try {
    await getTransporter().sendMail({
      from: env.MAIL_FROM,
      to,
      subject,
      text,
      ...(html ? { html } : {}),
    });
    return { sent: true };
  } catch (error) {
    // Never log the recipient body/token; message only.
    logger.error('sendMail failed', error?.message || error);
    return { sent: false, reason: 'send_failed' };
  }
}

export function passwordResetEmail({ resetUrl, expiresMinutes }) {
  const subject = 'Pathshala CBS — password reset / পাসওয়ার্ড রিসেট';
  const text = [
    'Someone requested a password reset for your Pathshala CBS account.',
    `Open this link within ${expiresMinutes} minutes to set a new password:`,
    resetUrl,
    '',
    'If you did not request this, ignore this email — your password stays unchanged.',
    '',
    'আপনার পাঠশালা CBS অ্যাকাউন্টের পাসওয়ার্ড রিসেটের অনুরোধ এসেছে।',
    `${expiresMinutes} মিনিটের মধ্যে উপরের লিংকটি খুলে নতুন পাসওয়ার্ড সেট করুন।`,
    'আপনি অনুরোধ না করে থাকলে এই ইমেইলটি উপেক্ষা করুন।',
  ].join('\n');
  return { subject, text };
}
