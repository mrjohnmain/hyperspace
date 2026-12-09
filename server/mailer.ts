/**
 * Sending email: friend invitations, and messages from the contact form. By SMTP when it's set up in the secrets file;
 * otherwise each email, link and all, is written to the server's log instead, which is enough
 * for running it yourself. The transport can be swapped, as the tests do.
 */

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Where a reply goes, if not to the sender: the visitor who wrote, for the contact form. */
  replyTo?: string;
}

export interface MailTransport {
  send(message: MailMessage & { from: string }): Promise<void>;
}

export interface SmtpOptions {
  host: string;
  port?: number;
  /** TLS from the start, as on port 465. Otherwise STARTTLS is used when the server offers it. */
  secure?: boolean;
  user?: string;
  password?: string;
  /** The sender, such as `HyperSpace <hello@example.com>`. */
  from: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
  /** 'smtp', 'log', or 'custom' for one given in code. */
  readonly kind: 'smtp' | 'log' | 'custom';
}

const DEFAULT_FROM = 'HyperSpace <hyperspace@localhost>';

/** Writes the email to the log, for a server with no SMTP set up. */
export function logTransport(log: (line: string) => void = console.log): MailTransport {
  return {
    async send(message) {
      const replyTo = message.replyTo ? `\nReply-To: ${message.replyTo}` : '';
      log(`Email to ${message.to} (SMTP isn't set up, so it's written here instead)\nSubject: ${message.subject}${replyTo}\n\n${message.text}`);
    },
  };
}

/** Sends by SMTP, with nodemailer, loaded only when it's needed. */
export function smtpTransport(options: SmtpOptions): MailTransport {
  let transporter: Promise<{ sendMail(message: object): Promise<unknown> }> | null = null;
  const connect = async () => {
    const nodemailer = (await import('nodemailer')).default;
    return nodemailer.createTransport({
      host: options.host,
      port: options.port ?? (options.secure ? 465 : 587),
      secure: !!options.secure,
      ...(options.user ? { auth: { user: options.user, pass: options.password ?? '' } } : {}),
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
  };
  return {
    async send(message) {
      transporter ??= connect();
      await (await transporter).sendMail({
        from: message.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      });
    },
  };
}

export function createMailer(options: { transport?: MailTransport; smtp?: SmtpOptions; from?: string; log?: (line: string) => void } = {}): Mailer {
  const kind = options.transport ? 'custom' : options.smtp ? 'smtp' : 'log';
  const transport = options.transport ?? (options.smtp ? smtpTransport(options.smtp) : logTransport(options.log));
  const from = options.smtp?.from ?? options.from ?? DEFAULT_FROM;
  return { kind, send: (message) => transport.send({ ...message, from }) };
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** A name fit for a subject line: one line, not too long. */
const oneLine = (text: string, max = 80) => {
  const flat = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/** The invitation a friend gets: who's asking, and the link that accepts it. */
export function inviteEmail(details: { inviterName: string; inviterEmail: string; to: string; link: string; days: number }): MailMessage {
  const name = oneLine(details.inviterName) || oneLine(details.inviterEmail);
  const email = oneLine(details.inviterEmail, 320);
  const text = [
    `${name} (${email}) would like to be your friend on HyperSpace.`,
    '',
    `Friends can visit the bookmarks each other shares. To accept, open this link and sign in with Google as ${details.to}:`,
    '',
    details.link,
    '',
    `The link works for ${details.days} days. If you don't know ${name}, you can ignore this email.`,
  ].join('\n');
  const html = [
    '<!doctype html><html><body style="font-family: sans-serif; line-height: 1.5">',
    `<p><strong>${escapeHtml(name)}</strong> (${escapeHtml(email)}) would like to be your friend on HyperSpace.</p>`,
    `<p>Friends can visit the bookmarks each other shares. To accept, sign in with Google as ${escapeHtml(details.to)}:</p>`,
    `<p><a href="${escapeHtml(details.link)}">Accept the invitation</a></p>`,
    `<p style="color: #666">The link works for ${details.days} days. If you don't know ${escapeHtml(name)}, you can ignore this email.</p>`,
    '</body></html>',
  ].join('\n');
  return { to: details.to, subject: `${name} would like to be friends on HyperSpace`, text, html };
}

/**
 * A message from the contact form, to whoever runs the site. Replying answers the visitor. Their
 * name and address are checked to be one line before this (api.ts), and are flattened again here.
 */
export function contactEmail(details: { name: string; email: string; message: string; to: string }): MailMessage {
  const name = oneLine(details.name, 100);
  const email = oneLine(details.email, 254);
  const text = [`From: ${name} <${email}>`, '', details.message, '', '—', 'Sent with the contact form. Reply to answer them.'].join('\n');
  const html = [
    '<!doctype html><html><body style="font-family: sans-serif; line-height: 1.5">',
    `<p>From: <strong>${escapeHtml(name)}</strong> &lt;${escapeHtml(email)}&gt;</p>`,
    `<div style="white-space: pre-wrap">${escapeHtml(details.message)}</div>`,
    '<p style="color: #666">Sent with the contact form. Reply to answer them.</p>',
    '</body></html>',
  ].join('\n');
  return { to: details.to, subject: `HyperSpace contact: ${name}`, text, html, replyTo: email };
}
