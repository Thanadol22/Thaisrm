import prisma from '@/lib/prisma';

/**
 * อีเมลนี้มีคำขอสมัครสมาชิกที่รอตรวจสลิปอยู่แล้วหรือไม่ — ใช้ทั้งการสมัครแบบรายบุคคลและแบบกลุ่ม
 * นับเฉพาะสลิปสมัครสมาชิก (สลิปลงทะเบียนประชุมที่รอตรวจไม่กันการสมัครสมาชิก)
 * - ใบสมัครรายบุคคล: อีเมลผู้สมัครอยู่ที่ memberPayload.email (หรือ guest_email)
 * - ใบสมัครกลุ่ม: guest_email เป็นอีเมลบริษัท ผู้สมัครแต่ละท่านอยู่ใน applicants[].email
 */
export async function hasPendingMembershipRequest(
  email: string | null | undefined,
  db: Pick<typeof prisma, '$queryRaw'> = prisma
): Promise<boolean> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return false;

  const rows = await db.$queryRaw<Array<{ slip_id: string }>>`
    SELECT slip_id FROM payment_slips
    WHERE status = 'pending'
      AND jsonb_typeof(selected_activities) = 'object'
      AND (
        (
          (selected_activities->>'type' = 'membership_registration' OR selected_activities ? 'memberPayload')
          AND (
            LOWER(TRIM(guest_email)) = ${cleanEmail}
            OR LOWER(TRIM(selected_activities->'memberPayload'->>'email')) = ${cleanEmail}
          )
        )
        OR (
          selected_activities->>'type' = 'membership_group_registration'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(selected_activities->'applicants') = 'array'
                THEN selected_activities->'applicants' ELSE '[]'::jsonb END
            ) AS applicant
            WHERE LOWER(TRIM(applicant->>'email')) = ${cleanEmail}
          )
        )
      )
    LIMIT 1
  `;
  return rows.length > 0;
}

export function pendingMembershipRequestMessage(email: string): string {
  return `อีเมล ${email} มีคำขอสมัครสมาชิกอยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบสลิปแล้ว ไม่สามารถส่งซ้ำได้`;
}

export class PendingMembershipRequestError extends Error {
  constructor(readonly email: string) {
    super(pendingMembershipRequestMessage(email));
  }
}

/** เรียกใน transaction ก่อนบันทึกใบสมัคร: ใบสมัครที่ส่งพร้อมกันต่อคิวทีละใบแล้วตรวจซ้ำ (กดส่งซ้อนหรือเปิดสองแท็บ) */
export async function claimMembershipRequest(
  tx: Pick<typeof prisma, '$queryRaw'>,
  emails: Array<string | null | undefined>
): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('membership-request'))`;
  for (const raw of emails) {
    const email = String(raw || '').trim().toLowerCase();
    if (email && (await hasPendingMembershipRequest(email, tx))) throw new PendingMembershipRequestError(email);
  }
}
