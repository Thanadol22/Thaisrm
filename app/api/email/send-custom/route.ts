import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import prisma from '@/lib/prisma';
import { sendCustomBroadcastEmail } from '@/lib/email';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { computeEventAttendees } from '@/lib/services/eventPassService';
import { BULK_EMAIL_BATCH_SIZE, runBulkSend, toBulkItemResult } from '@/lib/services/bulkEmailSender';

export const dynamic = 'force-dynamic';
// ส่งเป็นรอบ ๆ ละไม่เกิน BULK_EMAIL_BATCH_SIZE ฉบับ หน้าจอเรียกซ้ำจนครบ
export const maxDuration = 300;

async function handlePOST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      subject,
      content,
      targetType = 'custom', // 'custom' | 'all_members' | 'active_members' | 'meeting_attendees'
      targetMeetingId,
      customEmails = '', // Comma or newline separated
      isTest = false,
      testRecipient = '',
    } = body;

    if (!subject || !subject.trim()) {
      return NextResponse.json({ success: false, error: 'กรุณาระบุหัวข้ออีเมล' }, { status: 400 });
    }

    if (!content || !content.trim()) {
      return NextResponse.json({ success: false, error: 'กรุณากรอกเนื้อหาอีเมล' }, { status: 400 });
    }

    // 1. If Test Send
    if (isTest) {
      const email = (testRecipient || session.username || '').trim();
      if (!email || !email.includes('@')) {
        return NextResponse.json({
          success: false,
          error: 'กรุณาระบุอีเมลสำหรับรับข้อความทดสอบที่ถูกต้อง',
        }, { status: 400 });
      }

      const samplePlaceholders = {
        name: 'นายทดสอบ ระบบสมาชิก',
        email: email,
        member_no: '0999',
        meeting_name: 'การประชุมวิชาการประจำปี TSRM 2026',
        ticket_code: 'TSRM-2026-TEST',
      };

      const result = toBulkItemResult(await sendCustomBroadcastEmail({
        to: email,
        subject: `[ทดสอบ] ${subject}`,
        recipientName: 'ผู้รับทดสอบ',
        rawHtmlContent: content,
        placeholders: samplePlaceholders,
      }));

      return NextResponse.json({
        success: result.ok,
        message: result.ok ? `ส่งอีเมลทดสอบไปยัง ${email} สำเร็จ` : (result.error || 'ส่งเมลทดสอบล้มเหลว'),
      });
    }

    // 2. Resolve Target Recipients List
    let recipients: Array<{
      name: string;
      email: string;
      memberNo?: string;
      meetingName?: string;
      ticketCode?: string;
    }> = [];

    if (targetType === 'custom') {
      const rawList = customEmails
        .split(/[\n,;]+/)
        .map((e: string) => e.trim())
        .filter((e: string) => e && e.includes('@'));

      recipients = rawList.map((em: string) => ({
        name: em.split('@')[0],
        email: em,
      }));
    } else if (targetType === 'all_members' || targetType === 'active_members') {
      const whereCondition: any = {};
      if (targetType === 'active_members') {
        whereCondition.membership_status = 'Active';
      }

      const members = await prisma.member.findMany({
        where: {
          ...whereCondition,
          email: { not: null },
        },
        select: {
          fullNameTh: true,
          email: true,
          member_no: true,
        },
      });

      recipients = members
        .filter((m) => m.email && m.email.includes('@'))
        .map((m) => ({
          name: m.fullNameTh,
          email: m.email!,
          memberNo: m.member_no,
        }));
    } else if (targetType === 'meeting_attendees') {
      if (!targetMeetingId) {
        return NextResponse.json({ success: false, error: 'กรุณาเลือกงานประชุมที่ต้องการส่ง' }, { status: 400 });
      }

      const meeting = await prisma.meetings.findUnique({
        where: { meeting_id: targetMeetingId },
      });

      const attendees = await prisma.meeting_attendances.findMany({
        where: {
          meeting_id: targetMeetingId,
          attendance_status: { notIn: ['Cancelled', 'Rejected'] },
        },
        include: {
          members: {
            select: { fullNameTh: true, email: true, member_no: true },
          },
        },
      });

      // รหัสการลงทะเบียนจริงจากฟังก์ชันกลางเดียวกับบัตรเข้างาน (เฉพาะผู้ที่อนุมัติแล้ว) ดึงเฉพาะเมื่อข้อความใช้ตัวแปรนี้
      const codeByAttendance = new Map<bigint, string>();
      const codeByEmail = new Map<string, string>();
      if (meeting && !body.countOnly && /{{\s*ticket_code\s*}}/i.test(`${subject} ${content}`)) {
        const computed = await computeEventAttendees(targetMeetingId);
        for (const p of computed.attendees) {
          if (!p.ticketCode) continue;
          codeByAttendance.set(p.attendanceId, p.ticketCode);
          if (p.email) codeByEmail.set(p.email.toLowerCase(), p.ticketCode);
        }
      }

      recipients = attendees
        .map((a) => {
          const name = a.members?.fullNameTh || a.attendee_name || 'ผู้เข้าร่วมประชุม';
          const email = a.members?.email || a.attendee_email || '';
          return {
            name,
            email,
            memberNo: a.member_no || undefined,
            meetingName: meeting?.meeting_name,
            ticketCode: codeByAttendance.get(a.attendance_id) || codeByEmail.get(email.trim().toLowerCase()),
          };
        })
        .filter((r) => r.email && r.email.includes('@'));
    }

    if (recipients.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'ไม่พบรายชื่อผู้รับตามกลุ่มเป้าหมายที่เลือก',
      }, { status: 400 });
    }

    const unique = new Map<string, (typeof recipients)[number]>();
    for (const r of recipients) {
      const key = r.email.trim().toLowerCase();
      if (!unique.has(key)) unique.set(key, r);
    }

    // นับจำนวนผู้รับอย่างเดียว (หน้าจอใช้เตือนโควตาก่อนกดยืนยัน)
    if (body.countOnly) {
      return NextResponse.json({ success: true, data: { total: unique.size } });
    }

    // 3. ส่งเป็นรอบ: คำขอละไม่เกิน BULK_EMAIL_BATCH_SIZE ฉบับ ส่งพร้อมกันหลายฉบับ
    // หน้าจอส่ง doneEmails (อีเมลที่ส่งไปแล้วในรอบก่อน ทั้งสำเร็จและไม่สำเร็จ) กลับมาเพื่อไม่ส่งซ้ำ
    // ใช้รายชื่อที่ส่งแล้วแทนลำดับ (offset) เพราะฉบับที่โดนจำกัดการส่งอาจอยู่กลางชุด และรายชื่อในฐานเปลี่ยนได้ระหว่างส่ง
    const seen = new Set<string>(
      (Array.isArray(body.doneEmails) ? body.doneEmails : []).map((e: unknown) => String(e).trim().toLowerCase())
    );
    const queue = [...unique.entries()].filter(([key]) => !seen.has(key));

    const summary = await runBulkSend(queue.slice(0, BULK_EMAIL_BATCH_SIZE), async ([, r]) => {
      const result = await sendCustomBroadcastEmail({
        to: r.email,
        subject,
        recipientName: r.name,
        rawHtmlContent: content,
        placeholders: {
          name: r.name,
          email: r.email,
          member_no: r.memberNo || '',
          meeting_name: r.meetingName || '',
          ticket_code: r.ticketCode || '',
        },
        meetingName: r.meetingName,
      });
      return toBulkItemResult(result);
    }, { resumable: true });

    // รายการที่ยังไม่ได้ส่ง (โดนจำกัด/ถึงเพดานโควตา) ไม่นับเป็นส่งแล้ว กดส่งอีกครั้งจะส่งต่อ
    const processed = [...summary.sent.map((item) => item[0]), ...summary.failed.map((f) => f.item[0])];
    const errors = summary.failed.map(({ item, error }) => `${item[1].email}: ${error}`);

    return NextResponse.json({
      success: true,
      data: {
        total: unique.size,
        processed,
        successCount: summary.sent.length,
        failedCount: errors.length,
        errors,
        remaining: Math.max(0, queue.length - processed.length),
        stopped: summary.stopped,
      },
      message: summary.message,
    });
  } catch (error: any) {
    console.error('API /api/email/send-custom error:', error);
    return NextResponse.json({
      success: false,
      error: error?.message || 'เกิดข้อผิดพลาดในการส่งอีเมล',
    }, { status: 500 });
  }
}

// countOnly แค่นับผู้รับ ไม่ได้ส่งอะไร จึงไม่บันทึก
export const POST = withAdminAudit(handlePOST, { target: 'email', action: 'send', skip: (b) => b?.countOnly === true });
