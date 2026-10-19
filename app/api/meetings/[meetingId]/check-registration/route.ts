import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
  describeRegistrationSources,
  findGuestRegistration,
  getAddOnEligibility,
  getRegistrationSummary,
  parseSlipPayload,
} from '@/lib/services/registrationAddOnService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ meetingId: string }> }
) {
  try {
    const { meetingId } = await params;
    const { searchParams } = new URL(request.url);
    const memberNo = searchParams.get('memberNo')?.trim();
    const email = searchParams.get('email')?.trim();

    if (!meetingId) {
      return NextResponse.json(
        { success: false, error: 'Meeting ID is required' },
        { status: 400 }
      );
    }

    if (!memberNo && !email) {
      return NextResponse.json(
        { success: false, error: 'Either memberNo or email is required' },
        { status: 400 }
      );
    }

    // 1. ตรวจสอบกรณีเป็นสมาชิก (Member)
    if (memberNo) {
      // 1.1 ตรวจสอบใน payment_slips (pending หรือ approved)
      const slips = await prisma.$queryRaw<Array<{ slip_id: string; status: string; ticket_code: string | null }>>`
        SELECT slip_id, status, ticket_code 
        FROM payment_slips 
        WHERE meeting_id = ${meetingId} 
          AND member_no = ${memberNo} 
          AND status IN ('pending', 'approved') 
          AND COALESCE(selected_activities->>'type', '') NOT IN ('membership_registration', 'membership_group_registration')
        LIMIT 1
      `;
      const existingSlip = slips?.[0];

      // 1.2 ตรวจสอบใน meeting_attendances
      const attendances = await prisma.$queryRaw<Array<{ attendance_id: any; attendance_status: string }>>`
        SELECT attendance_id, attendance_status 
        FROM meeting_attendances 
        WHERE meeting_id = ${meetingId} 
          AND member_no = ${memberNo} 
          AND attendance_status NOT IN ('Cancelled', 'Rejected') 
        LIMIT 1
      `;
      const existingAttendance = attendances?.[0];
      // รายชื่อในรายการกลุ่มของบริษัท (เลขสมาชิกของรายการกลุ่มเป็นของผู้ลงทะเบียนคนแรกเท่านั้น)
      const groupListing = existingSlip || existingAttendance ? null : await getRegistrationSummary(meetingId, { memberNo });

      if (existingSlip || existingAttendance || groupListing?.registered) {
        const status =
          existingSlip?.status ||
          existingAttendance?.attendance_status ||
          (groupListing?.originalStatus === 'pending' ? 'pending' : 'approved');
        const isApproved = status === 'approved' || status === 'Registered' || status === 'Attended';
        
        return NextResponse.json({
          success: true,
          isRegistered: true,
          status: isApproved ? 'approved' : 'pending',
          ticketCode: existingSlip?.ticket_code || groupListing?.originalTicketCode || null,
          message: isApproved
            ? 'ท่านได้ลงทะเบียนเข้าร่วมงานประชุมนี้เรียบร้อยแล้ว'
            : 'ท่านมีรายการลงทะเบียนเข้าร่วมงานประชุมนี้แล้ว กำลังอยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบการชำระเงิน',
          ...(await buildAddOnInfo(meetingId, { memberNo })),
        });
      }
    }

    // 2. ตรวจสอบกรณีบุคคลทั่วไป (Non-Member / Guest)
    if (email) {
      const cleanEmail = email.toLowerCase().trim();
      // ตรวจทั้งรายการรายบุคคล รายชื่อในรายการกลุ่มของทุกบริษัท สิทธิ์เข้าร่วมที่บันทึกแล้ว
      // และรายการของสมาชิกเจ้าของอีเมลนี้ (เกณฑ์เดียวกับฝั่งบันทึก เพื่อให้หน้าฟอร์มเปิดโหมดลงเพิ่มได้ตรงกัน)
      const existingGuest = await findGuestRegistration(meetingId, cleanEmail);
      const emailListing = existingGuest ? null : await getRegistrationSummary(meetingId, { email: cleanEmail });

      if (existingGuest || emailListing?.registered) {
        const isApproved = existingGuest ? existingGuest.approved : emailListing!.originalStatus !== 'pending';

        return NextResponse.json({
          success: true,
          isRegistered: true,
          status: isApproved ? 'approved' : 'pending',
          ticketCode: existingGuest?.ticketCode ?? emailListing?.originalTicketCode ?? null,
          message: isApproved
            ? `อีเมลนี้ (${email}) ได้ลงทะเบียนเข้าร่วมงานประชุมนี้เรียบร้อยแล้ว`
            : `อีเมลนี้ (${email}) มีรายการลงทะเบียนแล้ว กำลังอยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบการชำระเงิน`,
          ...(await buildAddOnInfo(meetingId, { email })),
        });
      }
    }

    // ยังไม่เคยลงทะเบียน
    return NextResponse.json({
      success: true,
      isRegistered: false,
      message: 'สามารถลงทะเบียนได้',
    });
  } catch (error: any) {
    console.error('Error checking registration status:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการตรวจสอบสถานะการลงทะเบียน' },
      { status: 500 }
    );
  }
}

/** ข้อมูลสำหรับการลงทะเบียนเพิ่มเติม (เพิ่มกิจกรรมเข้ารายการที่อนุมัติแล้ว) */
async function buildAddOnInfo(meetingId: string, identity: { memberNo?: string; email?: string }) {
  const eligibility = await getAddOnEligibility(meetingId, identity);
  // ลงทะเบียนไว้จากทุกช่องทางและทุกบริษัท (สมาชิกเทียบเลขสมาชิก บุคคลทั่วไปเทียบอีเมล)
  const summary = await getRegistrationSummary(meetingId, identity);
  const registeredVia = describeRegistrationSources(summary.sources) || null;
  const sources = summary.sources;

  // ลงทะเบียนแบบกลุ่มหรือเจ้าหน้าที่บันทึกให้: ลงกิจกรรมที่ยังไม่ได้ลงเป็นรายการรายบุคคลใหม่ได้
  if (eligibility.state !== 'eligible') {
    if (!summary.registered) {
      return { canAddOn: false, addOnState: eligibility.state, addOnMessage: null, registeredVia, sources };
    }
    return {
      canAddOn: false,
      addOnState: eligibility.state,
      addOnMessage: null,
      canRegisterSeparately: true,
      registeredVia,
      sources,
      priorRegistration: {
        ticketCode: summary.originalTicketCode,
        originalKind: summary.originalKind,
        originalStatus: summary.originalStatus === 'pending' ? 'pending' : 'approved',
        registeredActivityIds: summary.registeredActivities.map((a) => a.id),
        registeredActivities: summary.registeredActivities,
        registeredVia,
        sources,
      },
    };
  }

  const { originalSlip, pendingAddOnSlips } = eligibility;
  // รวมกิจกรรมที่ลงผ่านช่องทางอื่น (เช่น แบบกลุ่ม) เพื่อไม่ให้เลือกซ้ำ
  const registeredActivities = [...eligibility.registeredActivities];
  const seen = new Set(registeredActivities.map((a) => a.id));
  summary.registeredActivities.forEach((a) => !seen.has(a.id) && registeredActivities.push(a));
  const payload = parseSlipPayload(originalSlip.selected_activities);
  return {
    canAddOn: true,
    addOnState: eligibility.state,
    addOnMessage: null,
    registeredVia,
    sources,
    addOn: {
      originalSlipId: originalSlip.slip_id,
      ticketCode: originalSlip.ticket_code,
      originalStatus: originalSlip.status,
      pendingAddOnCount: pendingAddOnSlips.length,
      attendanceType: payload?.attendanceType || null,
      registeredActivityIds: registeredActivities.map((a) => a.id),
      registeredActivities,
      registeredVia,
      sources,
    },
  };
}
