// ใช้ฝั่งหน้าจอ: ข้อความเตือนโควตาอีเมลรายวัน ต่อท้ายกล่องยืนยันก่อนส่งเป็นชุด
// โหลดไม่สำเร็จจะคืนข้อความว่าง ไม่ขวางการส่ง (ฝั่ง server ยังหยุดที่เพดานโควตาเองใน runBulkSend)
import type { EmailQuotaStatus } from '@/lib/services/emailLog';

export async function fetchEmailQuota(): Promise<EmailQuotaStatus | null> {
  try {
    const res = await fetch('/api/email/quota', { cache: 'no-store' });
    const json = await res.json();
    return json.success ? (json.data as EmailQuotaStatus) : null;
  } catch {
    return null;
  }
}

/**
 * toSend = จำนวนที่จะส่งรอบนี้ (ไม่รู้จำนวน ให้ส่ง null)
 * คืนข้อความเตือนเมื่อส่งแล้วจะถึงเพดานการส่งเป็นชุด (90% ของโควตา) หรือข้อความว่างเมื่อยังเหลือพอ
 */
export async function emailQuotaWarning(toSend: number | null): Promise<string> {
  const q = await fetchEmailQuota();
  if (!q) return '';
  if (q.sentLast24h + (toSend ?? 0) < q.warnAt) return '';
  const head = `⚠️ ใน 24 ชม. ที่ผ่านมาบัญชีผู้ส่งส่งไปแล้ว ${q.sentLast24h} ฉบับ จากโควตาประมาณ ${q.limit} ฉบับต่อวัน`;
  const tail =
    toSend !== null && toSend > q.bulkRemaining
      ? `รอบนี้ส่งได้อีก ${q.bulkRemaining} จาก ${toSend} ฉบับ แล้วระบบจะหยุดที่ ${q.warnAt} ฉบับ เพื่อเหลือโควตาไว้ให้อีเมลรหัสผ่านชั่วคราวและอีเมลอนุมัติ ส่วนที่เหลือส่งต่อได้เมื่อโควตาคืน (นับย้อนหลัง 24 ชม.) หรือสลับบัญชีผู้ส่ง`
      : `ระบบจะหยุดส่งเป็นชุดเมื่อถึง ${q.warnAt} ฉบับ เพื่อเหลือโควตาไว้ให้อีเมลรหัสผ่านชั่วคราวและอีเมลอนุมัติ`;
  return `${head}\n${tail}`;
}
