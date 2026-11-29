import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export type SendEmail = (message: EmailMessage) => Promise<void>;

/**
 * SMTP via Nodemailer when SMTP_HOST is set; otherwise the email is written to the log, so
 * dev works with no mail server and you can read exactly what a donor would receive.
 */
export function createEmailSender(): SendEmail {
  if (!env.SMTP_HOST) {
    logger.warn('SMTP_HOST not set: emails will be logged, not sent');
    return async (message) => {
      logger.info({ email: message }, 'Email (dev, not sent)');
    };
  }

  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    ...(env.SMTP_USER && { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }),
  });

  return async (message) => {
    await transport.sendMail({ from: env.EMAIL_FROM, ...message });
  };
}
