import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { testSmtpConnection, getMailTransporter, getDefaultFromAddress, getEmailLayoutContext } from '@/lib/email';
import { renderBaseEmailLayout } from '@/lib/emailTemplates/baseLayout';
import { card, esc, intro, kv } from '@/lib/emailTemplates/components';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';

export const dynamic = 'force-dynamic';

async function handlePOST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { host, port, secure, user, pass, testRecipient } = body;

    const config = host && user && pass ? { host, port: Number(port) || 587, secure: !!secure, user, pass } : undefined;

    // 1. Test SMTP Verification
    const verifyResult = await testSmtpConnection(config);
    if (!verifyResult.success) {
      return NextResponse.json({
        success: false,
        error: verifyResult.message,
        details: verifyResult.error,
      }, { status: 400 });
    }

    // 2. If testRecipient is provided, send a real test email
    if (testRecipient && testRecipient.includes('@')) {
      const transporter = getMailTransporter(config);
      if (transporter) {
        await transporter.sendMail({
          from: getDefaultFromAddress(),
          to: testRecipient,
          subject: 'ทดสอบการส่งอีเมลจากระบบสมาคมเวชศาสตร์การเจริญพันธุ์ไทย',
          html: renderBaseEmailLayout({
            title: 'ทดสอบการส่งอีเมลจากระบบ',
            preheader: 'ระบบส่งอีเมลของสมาคมเชื่อมต่อสำเร็จ',
            layout: await getEmailLayoutContext(),
            hero: 'assoc',
            tagline: 'ทดสอบระบบอีเมล',
            contentHtml: `
              ${intro({ chip: '✓ เชื่อมต่อสำเร็จ', title: 'ทดสอบการส่งอีเมลจากระบบสำเร็จ', lead: 'อีเมลนี้ใช้ตรวจสอบการเชื่อมต่อเซิร์ฟเวอร์ส่งอีเมลของสมาคม รวมถึงการแสดงผลโลโก้และรูปแบบอีเมลในแอปของผู้รับ' })}
              ${card('รายละเอียดการทดสอบ', kv([
                ['วันและเวลาที่ทดสอบ', esc(new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }))],
                ['ผู้ทดสอบ', esc(session.username || 'แอดมิน')],
              ]))}
            `,
          }),
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: testRecipient
        ? `ทดสอบการเชื่อมต่อสำเร็จ และได้ส่งอีเมลทดสอบไปยัง ${testRecipient} เรียบร้อยแล้ว`
        : 'เชื่อมต่อกับเซิร์ฟเวอร์ SMTP สำเร็จ',
    });
  } catch (error: any) {
    console.error('API /api/email/test-smtp error:', error);
    return NextResponse.json({
      success: false,
      error: error?.message || 'เกิดข้อผิดพลาดในการทดสอบ SMTP',
    }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'email', action: 'send' });
