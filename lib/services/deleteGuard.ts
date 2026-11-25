import type { Prisma } from '@prisma/client';

/**
 * ตัวกันก่อนลบสมาชิก การประชุม และบริษัท — ใช้จุดเดียวกันทุก route
 * ตารางบิล (payment_slips) และประวัติเข้าร่วม (meeting_attendances) ตั้ง FK เป็น ON DELETE CASCADE
 * ลบต้นทางแล้วบิลที่อนุมัติและประวัติจะหายถาวร จึงไม่ให้ลบเมื่อมีรายการแล้ว (แนวเดียวกับฟอร์มพิเศษ)
 */
export class DeleteBlockedError extends Error {}

type Tx = Prisma.TransactionClient;

function assertEmpty(what: string, counts: Array<[label: string, count: number]>, advice: string) {
  const found = counts.filter(([, n]) => n > 0).map(([label, n]) => `${label} ${n} รายการ`);
  if (found.length === 0) return;
  throw new DeleteBlockedError(`ลบ${what}ไม่ได้ เพราะมี${found.join(' ')} ซึ่งจะหายถาวร ${advice}`);
}

export async function assertMemberDeletable(tx: Tx, memberNo: string) {
  const where = { member_no: memberNo };
  const slips = await tx.payment_slips.count({ where });
  const attendances = await tx.meeting_attendances.count({ where });
  const groupRows = await tx.sponsor_group_members.count({ where });
  assertEmpty(
    'สมาชิก',
    [['บิลชำระเงิน', slips], ['ประวัติเข้าร่วมประชุม', attendances], ['รายการที่บริษัทส่งลงทะเบียน', groupRows]],
    'ให้เปลี่ยนสถานะเป็นไม่ปกติแทน'
  );
}

export async function assertMeetingDeletable(tx: Tx, meetingId: string) {
  const where = { meeting_id: meetingId };
  const slips = await tx.payment_slips.count({ where });
  const attendances = await tx.meeting_attendances.count({ where });
  const groupRows = await tx.sponsor_group_members.count({ where });
  const booths = await tx.sponsor_booth_slips.count({ where });
  const couponUses = await tx.coupon_usages.count({ where });
  assertEmpty(
    'การประชุม',
    [
      ['บิลชำระเงิน', slips],
      ['ผู้เข้าร่วม', attendances],
      ['รายการที่บริษัทส่งลงทะเบียน', groupRows],
      ['สลิปค่าบูธ', booths],
      ['การใช้คูปอง', couponUses],
    ],
    'ให้เปลี่ยนสถานะเป็นจบแล้วแทน'
  );
}

export async function assertSponsorDeletable(tx: Tx, sponsorId: string) {
  const where = { sponsor_id: sponsorId };
  const booths = await tx.sponsor_booth_slips.count({ where });
  const receipts = await tx.sponsor_receipt_requests.count({ where });
  assertEmpty('บริษัท', [['สลิปค่าบูธ', booths], ['คำขอใบเสร็จ', receipts]], 'ให้ปิดใช้งานบริษัทแทน');
}
