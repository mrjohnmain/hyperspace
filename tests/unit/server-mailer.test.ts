import net from 'node:net';
import { describe, expect, it } from 'vitest';
import { createMailer, escapeHtml, inviteEmail, logTransport, smtpTransport } from '../../server/mailer';

const details = { inviterName: 'Eve "<script>alert(1)</script>"\r\nBcc: x@y.test', inviterEmail: 'eve@x.test', to: 'bob@x.test', link: 'https://inn.test/friends/confirm?token=a&b', days: 7 };

describe('the invitation email', () => {
  const message = inviteEmail(details);

  it('names the inviter in one line, in the subject and the text', () => {
    expect(message.subject).toBe('Eve "<script>alert(1)</script>" Bcc: x@y.test would like to be friends on HyperSpace');
    expect(message.subject).not.toMatch(/[\r\n]/);
    expect(message.text).toContain('(eve@x.test) would like to be your friend');
    expect(message.text).toContain(details.link);
    expect(message.text).toContain('7 days');
  });

  it('escapes everything the inviter chose in the HTML', () => {
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain('Eve &quot;&lt;script&gt;alert(1)&lt;/script&gt;&quot;');
    expect(message.html).toContain('href="https://inn.test/friends/confirm?token=a&amp;b"');
    expect(escapeHtml(`<a href='x'>&</a>`)).toBe('&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;');
  });

  it('falls back to the address for a blank name, and shortens a long one', () => {
    expect(inviteEmail({ ...details, inviterName: '  ' }).subject).toBe('eve@x.test would like to be friends on HyperSpace');
    expect(inviteEmail({ ...details, inviterName: 'x'.repeat(500) }).subject.length).toBeLessThan(120);
  });
});

describe('sending', () => {
  it('writes the email, link and all, to the log when SMTP isn\'t set up', async () => {
    const lines: string[] = [];
    const mailer = createMailer({ log: (line) => lines.push(line) });
    expect(mailer.kind).toBe('log');
    await mailer.send(inviteEmail(details));
    expect(lines[0]).toContain('Email to bob@x.test');
    expect(lines[0]).toContain(details.link);
    await logTransport((line) => lines.push(line)).send({ ...inviteEmail(details), from: 'a@b.c' });
    expect(lines).toHaveLength(2);
  });

  it('uses a transport given in code, with the sender filled in', async () => {
    const sent: unknown[] = [];
    const mailer = createMailer({ transport: { send: async (message) => void sent.push(message) }, from: 'Inn <inn@x.test>' });
    expect(mailer.kind).toBe('custom');
    await mailer.send({ to: 'a@x.test', subject: 's', text: 't', html: 'h' });
    expect(sent).toEqual([{ to: 'a@x.test', subject: 's', text: 't', html: 'h', from: 'Inn <inn@x.test>' }]);
  });

  it('sends by SMTP, with nodemailer', async () => {
    const received: string[] = [];
    const server = net.createServer((socket) => {
      let data = false;
      let body = '';
      socket.write('220 fake ESMTP\r\n');
      socket.on('data', (chunk) => {
        for (const line of chunk.toString('utf8').split('\r\n')) {
          if (data) {
            if (line === '.') {
              data = false;
              received.push(body);
              socket.write('250 queued\r\n');
            } else body += `${line}\n`;
            continue;
          }
          if (!line) continue;
          const command = line.slice(0, 4).toUpperCase();
          if (command === 'EHLO' || command === 'HELO') socket.write('250 fake\r\n');
          else if (command === 'DATA') {
            data = true;
            socket.write('354 go on\r\n');
          } else if (command === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as net.AddressInfo).port;
      const mailer = createMailer({ smtp: { host: '127.0.0.1', port, from: 'HyperSpace <inn@x.test>' } });
      expect(mailer.kind).toBe('smtp');
      await mailer.send(inviteEmail({ ...details, inviterName: 'Ada' }));
      expect(received).toHaveLength(1);
      expect(received[0]).toMatch(/^To: bob@x\.test$/m);
      expect(received[0]).toMatch(/^From: HyperSpace <inn@x\.test>$/m);
      expect(received[0]).toMatch(/^Subject: Ada would like to be friends on HyperSpace$/m);
      // A second email reuses the same transport.
      await smtpTransport({ host: '127.0.0.1', port, from: 'x@y.test' }).send({ ...inviteEmail(details), from: 'x@y.test' });
      expect(received).toHaveLength(2);
    } finally {
      server.close();
    }
  });
});
