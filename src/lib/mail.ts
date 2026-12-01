import nodemailer, { type Transporter } from "nodemailer";

let transporter: Transporter | undefined;

function getTransporter(): Transporter {
  if (!transporter) {
    const host = process.env.SMTP_HOST;
    if (!host) throw new Error("SMTP_HOST is not set");
    const port = Number(process.env.SMTP_PORT ?? 587);
    const user = process.env.SMTP_USER;
    transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465, // 465 = implicit TLS; other ports upgrade with STARTTLS when offered
      auth: user ? { user, pass: process.env.SMTP_PASS ?? "" } : undefined,
    });
  }
  return transporter;
}

/** Send one email through the SMTP server configured by the SMTP_* env vars. */
export async function sendMail(to: string, subject: string, text: string, html?: string): Promise<void> {
  const from = process.env.SMTP_FROM;
  if (!from) throw new Error("SMTP_FROM is not set");
  await getTransporter().sendMail({ from, to, subject, text, html });
}
