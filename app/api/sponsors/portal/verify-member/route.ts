import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { describeRegistrationSources, getMemberRegistrationSummary } from '@/lib/services/registrationAddOnService';
import { resolveSponsorAccess, SPONSOR_SESSION_EXPIRED_MESSAGE } from '@/lib/security/sponsorAccess';
import { isActiveMembershipStatus } from '@/lib/memberRules';
import { isCompletePosition, memberPositionOf, requiresScientistLicense, scientistLicenseOf } from '@/lib/memberPosition';

// ฟังก์ชันช่วย normalize ชื่อเพื่อเปรียบเทียบ (ตัดคำนำหน้าส่วนหัว, ช่องว่าง, อักขระพิเศษ)
function normalizeName(name: string): string {
  if (!name) return '';
  return name
    .trim()
    .toLowerCase()
    .replace(
      /^(นายแพทย์|แพทย์หญิง|ทันตแพทย์หญิง|ทันตแพทย์|นพ\.|พญ\.|ทพ\.|ทญ\.|นพ|พญ|ทพ|ทญ|ดร\.|ดร|ศ\.|ศ|รศ\.|รศ|ผศ\.|ผศ|อาจารย์|อ\.|นาย|นางสาว|นาง|น\.ส\.|นส\.|dr\.|dr|prof\.|prof|assoc\.prof\.|asst\.prof\.|mr\.|mr|mrs\.|mrs|ms\.|ms)\s*/gi,
      ''
    )
    .replace(/\s+/g, '')
    .trim();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // ─── Sponsor Identity Verification ────────────────────────────────────
    // ต้องมีโทเค็นที่ได้หลังยืนยันรหัสผ่านชั่วคราวของบริษัทนี้ (หรือแอดมินทำรายการแทน)
    const sponsorId = (body.sponsorId || '').toString().trim();
    const access = resolveSponsorAccess(req, sponsorId, body.sessionToken);
    const sponsor = access.ok
      ? await prisma.sponsors.findFirst({
          where: { id: sponsorId, is_active: true },
          select: { id: true, name: true, contact_email: true },
        })
      : null;

    // ตัวแทนบริษัท: อีเมลในโทเค็นต้องยังเป็นอีเมลตัวแทนปัจจุบันของบริษัท
    const tokenEmail = access.ok && !access.isAdmin ? access.session.email : null;
    if (!sponsor || (tokenEmail !== null && tokenEmail !== sponsor.contact_email.trim().toLowerCase())) {
      return NextResponse.json(
        { success: false, valid: false, message: SPONSOR_SESSION_EXPIRED_MESSAGE },
        { status: 401 }
      );
    }
    // ──────────────────────────────────────────────────────────────────────

    const memberNoInput = (body.memberNo || '').toString().trim();
    const nameInput = (body.name || '').toString().trim();
    const nameThInput = (body.nameTh || '').toString().trim();
    const nameEnInput = (body.nameEn || '').toString().trim();
    const meetingId = (body.meetingId || '').toString().trim();
    // ฟอร์มลงทะเบียนแบบกลุ่มที่รองรับการลงทะเบียนกิจกรรมเพิ่มเติมสำหรับผู้ที่ลงทะเบียนแล้ว
    const allowAddOn = body.allowAddOn === true;



    if (!memberNoInput) {
      return NextResponse.json(
        {
          success: false,
          valid: false,
          message: 'กรุณาระบุเลขสมาชิก (Member No.)',
        },
        { status: 400 }
      );
    }

    // จัดรูปแบบเลขสมาชิกให้เป็นเลข 4 หลัก เช่น '1' -> '0001'
    let formattedMemberNo = memberNoInput;
    if (/^\d+$/.test(memberNoInput) && memberNoInput.length < 4) {
      formattedMemberNo = memberNoInput.padStart(4, '0');
    }

    // 1. ค้นหาสมาชิกในระบบ
    const member = await prisma.member.findFirst({
      where: {
        OR: [
          { member_no: formattedMemberNo },
          { member_no: memberNoInput },
        ],
      },
    });

    if (!member) {
      return NextResponse.json({
        success: false,
        valid: false,
        notFound: true,
        message: `ไม่พบข้อมูลสมาชิกหมายเลข ${memberNoInput} ในระบบ`,
      });
    }

    // 2. ตรวจสอบสถานะสมาชิกภาพ (ต้องเป็น Active)
    if (!isActiveMembershipStatus(member.membership_status)) {
      return NextResponse.json({
        success: false,
        valid: false,
        message: `สมาชิกหมายเลข ${member.member_no} สถานะปัจจุบันคือ "${member.membership_status}" ไม่สามารถใช้สิทธิ์ได้ (ต้องเป็นสถานะ Active)`,
        // ส่งข้อมูลเดิมกลับไปให้ฟอร์ม เพื่อให้ลงทะเบียนต่อในอัตราบุคคลทั่วไปได้โดยไม่ต้องต่ออายุ
        member: {
          member_no: member.member_no,
          fullNameTh: member.fullNameTh || '',
          fullNameEn: member.fullNameEn || '',
          email: member.email || '',
          workplace: member.workplace || '',
          position: member.position || member.job_category || '',
          membership_status: member.membership_status,
          expire_date: member.expire_date,
        },
      });
    }

    // 3. ตรวจสอบว่าสมาชิกเคยลงทะเบียนในงานประชุมนี้แล้วหรือยัง (ถ้ามี meetingId)
    let alreadyRegistered = false;
    let addOn: Record<string, unknown> | null = null;
    if (meetingId && allowAddOn) {
      // ลงทะเบียนแล้วยังเพิ่มกิจกรรมได้: ส่งรายการกิจกรรมที่ลงไว้แล้วกลับไปให้ฟอร์มล็อกไว้
      const registration = await getMemberRegistrationSummary(meetingId, member.member_no);
      if (registration.registered) {
        addOn = {
          memberNo: member.member_no,
          originalSlipId: registration.originalSlipId,
          ticketCode: registration.originalTicketCode,
          originalStatus: registration.originalStatus,
          registeredActivityIds: registration.registeredActivities.map((a) => a.id),
          registeredActivities: registration.registeredActivities,
          // บริษัท/ช่องทางที่ลงทะเบียนให้ไว้แล้ว ให้ผู้กรอกเห็นก่อนลงเพิ่ม
          registeredVia: describeRegistrationSources(registration.sources) || null,
          sources: registration.sources,
        };
      }
    } else if (meetingId) {
      const existingAttendance = await prisma.meeting_attendances.findFirst({
        where: {
          meeting_id: meetingId,
          member_no: member.member_no,
        },
      });

      if (existingAttendance) {
        alreadyRegistered = true;
        // ลงไว้แล้วเฉพาะเวิร์กช็อป: แนะนำให้ลงการประชุมหลักเพิ่มผ่านฟอร์มลงทะเบียนแบบกลุ่ม (รองรับการลงเพิ่ม)
        const registration = await getMemberRegistrationSummary(meetingId, member.member_no);
        const hasMain = registration.registeredActivities.some((a) => a.type === 'main');
        const registeredNames = registration.registeredActivities.map((a) => a.name).join(', ');
        return NextResponse.json({
          success: false,
          valid: false,
          alreadyRegistered: true,
          message: registration.registered && !hasMain
            ? `สมาชิกหมายเลข ${member.member_no} ลงทะเบียน ${registeredNames} ไว้แล้ว หากต้องการลงการประชุมหลักเพิ่ม กรุณาใช้ฟอร์มลงทะเบียนแบบกลุ่มที่หน้าแรกของระบบ`
            : `สมาชิกหมายเลข ${member.member_no} ได้ลงทะเบียนเข้าร่วมงานประชุมนี้แล้ว`,
        });
      }
    }

    // 4. ตรวจสอบว่ามีชื่อส่งมาด้วยหรือไม่ หากยังไม่มี ถือเป็นการ Lookup เพื่อ Autofill ข้อมูล
    const activeNameInput = nameThInput || nameEnInput || nameInput;
    if (!activeNameInput) {
      return NextResponse.json({
        success: true,
        valid: true,
        isLookup: true,
        addOn,
        message: `พบข้อมูลสมาชิก: ${member.fullNameTh || member.fullNameEn || member.member_no}`,
        member: {
          member_no: member.member_no,
          fullNameTh: member.fullNameTh || '',
          fullNameEn: member.fullNameEn || '',
          email: member.email || '',
          mobile: member.mobile || '',
          workplace: member.workplace || '',
          position: member.position || member.job_category || '',
          membership_status: member.membership_status,
          membership_type: member.membership_type,
          expire_date: member.expire_date,
        },
      });
    }

    const normTh = normalizeName(member.fullNameTh || '');
    const normEn = normalizeName(member.fullNameEn || '');

    // ตรวจสอบกับภาษาไทย หรือ ภาษาอังกฤษ แบบตรงกันทั้งหมด
    let isMatched = false;
    if (nameThInput) {
      const normInputTh = normalizeName(nameThInput);
      if (normInputTh && normTh && normInputTh === normTh) {
        isMatched = true;
      }
    }
    if (nameEnInput && !isMatched) {
      const normInputEn = normalizeName(nameEnInput);
      if (normInputEn && normEn && normInputEn === normEn) {
        isMatched = true;
      }
    }
    if (nameInput && !isMatched) {
      const normInputGeneral = normalizeName(nameInput);
      if (normInputGeneral && ((normTh && normInputGeneral === normTh) || (normEn && normInputGeneral === normEn))) {
        isMatched = true;
      }
    }

    if (!isMatched) {
      return NextResponse.json({
        success: false,
        valid: false,
        nameMismatch: true,
        message: 'ชื่อไม่ตรงกับเลขสมาชิกในระบบ',
        member: {
          member_no: member.member_no,
          fullNameTh: member.fullNameTh || '',
          fullNameEn: member.fullNameEn || '',
          email: member.email || '',
          position: member.position || member.job_category || '',
        },
      });
    }

    // สมาชิกถูกต้องสมบูรณ์
    return NextResponse.json({
      success: true,
      valid: true,
      addOn,
      message: 'ตรวจสอบสมาชิกสำเร็จ ข้อมูลถูกต้อง',
      member: {
        member_no: member.member_no,
        fullNameTh: member.fullNameTh,
        fullNameEn: member.fullNameEn,
        email: member.email,
        mobile: member.mobile,
        workplace: member.workplace,
        position: member.position || member.job_category || '',
        /** ทะเบียนมีตำแหน่งครบแล้ว — false = ฟอร์มบริษัทต้องให้เลือกตำแหน่ง */
        hasPosition: isCompletePosition(memberPositionOf(member)),
        /** เลขทะเบียน นว. ในทะเบียนสมาชิก (ตำแหน่ง 1 RM / 2 Fellow RM) — ฟอร์มนำมาแสดงและล็อกไว้ */
        scientistNo: scientistLicenseOf(member.scientist_license_no),
        /** ตำแหน่งในทะเบียนต้องมีเลขทะเบียน นว. — ใช้ตัดสินว่าฟอร์มต้องให้กรอกหรือไม่ */
        needsScientistNo: requiresScientistLicense(memberPositionOf(member)),
        membership_status: member.membership_status,
        membership_type: member.membership_type,
        expire_date: member.expire_date,
      },
    });
  } catch (error: any) {
    console.error('[VerifyMember] Error:', error);
    return NextResponse.json(
      { success: false, valid: false, message: 'เกิดข้อผิดพลาดในการตรวจสอบสมาชิก' },
      { status: 500 }
    );
  }
}
