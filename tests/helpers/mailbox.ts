// อ่านอีเมลที่ SMTP sink เก็บไว้ ใช้ตรวจเนื้อหาและดึง OTP ในเทสต์
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface CapturedMail {
  at: string;
  from: string;
  to: string[];
  subject: string;
  raw: string;
}

const SINK_FILE = resolve('tests/.tmp/smtp-sink.jsonl');

/** ถอดหัวข้ออีเมลแบบ RFC 2047 เพราะหัวข้อภาษาไทยถูกเข้ารหัส */
export function decodeHeader(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?UTF-8\?([BQ])\?([^?]*)\?=/gi, (_, encoding: string, text: string) => {
      if (encoding.toUpperCase() === 'B') return Buffer.from(text, 'base64').toString('utf8');
      const bytes = text
        .replace(/_/g, ' ')
        .replace(/=([0-9A-F]{2})/gi, (__, hex: string) => String.fromCharCode(parseInt(hex, 16)));
      return Buffer.from(bytes, 'latin1').toString('utf8');
    });
}

function subjectOf(raw: string): string {
  const headers = raw.split('\r\n\r\n')[0].replace(/\r\n[ \t]+/g, ' ');
  const match = headers.match(/^Subject:\s*(.*)$/im);
  return match ? decodeHeader(match[1]) : '';
}

export function readMailbox(): CapturedMail[] {
  if (!existsSync(SINK_FILE)) return [];
  return readFileSync(SINK_FILE, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const mail = JSON.parse(line);
      return { ...mail, subject: subjectOf(mail.raw) };
    });
}

export function mailsTo(address: string): CapturedMail[] {
  return readMailbox().filter((mail) => mail.to.includes(address));
}

/** ถอดเนื้อหาทุกส่วนของอีเมล (base64 / quoted-printable) เป็นข้อความเดียว */
export function decodeBody(raw: string): string {
  const parts = raw.split(/\r?\n--[^\r\n]+\r?\n/);
  return parts
    .map((part) => {
      const [head, ...rest] = part.split(/\r?\n\r?\n/);
      const body = rest.join('\n\n');
      if (/Content-Transfer-Encoding:\s*base64/i.test(head)) {
        return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
      }
      if (/Content-Transfer-Encoding:\s*quoted-printable/i.test(head)) {
        const bytes = body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
        return Buffer.from(bytes, 'latin1').toString('utf8');
      }
      return body;
    })
    .join('\n');
}

/** รหัส OTP 6 หลักล่าสุดที่ส่งถึงอีเมลนี้ หลังเวลาที่กำหนด */
export function latestOtpFor(address: string, since = 0): string | null {
  const mails = mailsTo(address).filter((m) => Date.parse(m.at) >= since);
  for (const mail of mails.reverse()) {
    const text = decodeBody(mail.raw).replace(/<[^>]+>/g, ' ');
    const match = text.match(/(?<!\d)(\d{6})(?!\d)/);
    if (match) return match[1];
  }
  return null;
}
