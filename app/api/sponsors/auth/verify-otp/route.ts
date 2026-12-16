import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { consumeOtp, OTP_TOO_MANY_ATTEMPTS_MESSAGE } from '@/lib/security/otpCode';
import { ensureActiveSponsorCoupon } from '@/lib/services/sponsorCouponService';
import { createOtpSessionToken } from '@/lib/security/otpSessionAuth';
import { SPONSOR_SESSION_MAX_AGE_SECONDS } from '@/lib/security/sponsorAccess';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  try {
    const body = await req.json();
    const email = (body.email || '').trim().toLowerCase();
    const otp = (body.otp || '').trim();

    if (!email || !otp) {
      return NextResponse.json(
        { success: false, message: 'กรุณากรอกอีเมลและรหัสผ่านชั่วคราว ให้ครบถ้วน' },
        { status: 400 }
      );
    }

    // ตรวจสอบรูปแบบ OTP — ต้องเป็นตัวเลข 6 หลักเท่านั้น
    // (ยกเลิก master pass hardcode ทุกรูปแบบ)
    if (!/^\d{6}$/.test(otp)) {
      return NextResponse.json(
        { success: false, message: 'รหัสผ่านชั่วคราว ต้องเป็นตัวเลข 6 หลัก' },
        { status: 400 }
      );
    }

    const prismaAny = prisma as any;

    // ตรวจรหัส (ใช้ได้ครั้งเดียว / กรอกผิดเกินกำหนดต้องรอแล้วขอรหัสใหม่)
    const otpCheck = await consumeOtp(email, otp);
    if (!otpCheck.ok) {
      return NextResponse.json(
        {
          success: false,
          message: otpCheck.reason === 'too_many_attempts'
            ? OTP_TOO_MANY_ATTEMPTS_MESSAGE
            : 'รหัสผ่านชั่วคราว ไม่ถูกต้อง หรือหมดอายุแล้ว กรุณาขอรหัสใหม่',
        },
        { status: otpCheck.reason === 'too_many_attempts' ? 429 : 400 }
      );
    }

    // ดึงข้อมูลบริษัทสปอนเซอร์
    let sponsor: any = null;
    if (prismaAny.sponsors) {
      sponsor = await prismaAny.sponsors.findFirst({
        where: {
          contact_email: { equals: email, mode: 'insensitive' },
          is_active: true,
        },
        include: {
          quotas: {
            include: {
              meeting: true,
            },
          },
        },
      });
    } else {
      const spRows: any[] = await prisma.$queryRaw`
        SELECT * FROM sponsors WHERE LOWER(contact_email) = LOWER(${email}) AND is_active = true LIMIT 1
      `;
      if (spRows && spRows.length > 0) {
        sponsor = spRows[0];
        const qRows: any[] = await prisma.$queryRaw`
          SELECT sq.*, m.meeting_name, m.meeting_date
          FROM sponsor_quotas sq
          LEFT JOIN meetings m ON sq.meeting_id = m.meeting_id
          WHERE sq.sponsor_id = ${sponsor.id}
        `;
        sponsor.quotas = qRows.map((q) => ({
          ...q,
          meeting: {
            meeting_id: q.meeting_id,
            meeting_name: q.meeting_name,
            meeting_date: q.meeting_date,
          },
        }));
      }
    }

    if (!sponsor) {
      return NextResponse.json(
        { success: false, message: 'ไม่พบข้อมูลบริษัท หรือบัญชีถูกระงับการใช้งาน' },
        { status: 404 }
      );
    }

    // ดึงรายการงานประชุมที่เปิดอยู่ (upcoming)
    const upcomingMeetings = await prisma.meetings.findMany({
      where: {
        status: 'upcoming',
      },
      orderBy: {
        meeting_date: 'asc',
      },
    });

    // แมปโควต้าเข้ากับ meetings
    const meetingsWithQuota = upcomingMeetings.map((m) => {
      const quota = sponsor.quotas?.find((q: any) => q.meeting_id === m.meeting_id);
      return {
        meeting_id: m.meeting_id,
        meeting_name: m.meeting_name,
        meeting_date: m.meeting_date,
        location: m.location,
        base_price: m.base_price,
        quota_seats: quota ? quota.quota_seats : 0,
        used_seats: quota ? quota.used_seats : 0,
        remaining_seats: quota ? Math.max(0, quota.quota_seats - quota.used_seats) : 0,
        members_only: quota ? quota.members_only : true,
      };
    });

    // คูปองปัจจุบันของบริษัท (รหัสเดียวกับที่ส่งในอีเมล) เพื่อกรอกในฟอร์มให้อัตโนมัติ
    let couponCode: string | undefined;
    try {
      // โควต้าผูกกับรอบประชุม: ใช้รอบที่ฟอร์มกำลังลงทะเบียน (ไม่ส่งมา = รอบล่าสุดที่เปิดรับ)
      const couponInfo = await ensureActiveSponsorCoupon({ id: sponsor.id, name: sponsor.name }, typeof body?.meetingId === 'string' ? body.meetingId : null);
      couponCode = couponInfo.coupon?.code || undefined;
    } catch (couponErr) {
      console.error('[VerifyOTP] Failed to load sponsor coupon:', couponErr);
    }

    // สร้าง session payload
    const sessionData = {
      sponsorId: sponsor.id,
      sponsorName: sponsor.name,
      tier: sponsor.tier,
      contactEmail: email,
      contactName: sponsor.contact_name,
      verifiedAt: new Date().toISOString(),
      couponCode,
      // โทเค็นยืนยันสิทธิ์บริษัท ส่งกลับมาทุกครั้งที่เรียก API ในนามบริษัท
      sessionToken: createOtpSessionToken({
        email,
        userType: 'sponsor',
        sponsorId: sponsor.id,
        maxAgeSeconds: SPONSOR_SESSION_MAX_AGE_SECONDS,
      }),
    };

    return NextResponse.json({
      success: true,
      message: 'ยืนยันตัวตนสำเร็จ',
      sessionData,
      meetings: meetingsWithQuota,
    });
  } catch (error: any) {
    console.error('[VerifyOTP] Error:', error);
    return NextResponse.json(
      { success: false, message: 'เกิดข้อผิดพลาดในการตรวจสอบรหัสชั่วคราว' },
      { status: 500 }
    );
  }
}
