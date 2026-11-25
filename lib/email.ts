import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import prisma from './prisma';
import { writeEmailLog, serializeAttachments, getEmailLog, markEmailLogResent } from './services/emailLog';
import { BULK_DEFERRED_LOG_NOTE, isInBulkSend } from './services/bulkSendContext';
import {
  DEFAULT_ASSOCIATION,
  eventHeaderFromMeeting,
  type EmailAssociationInfo,
  type EmailEventHeader,
  type EmailLayoutContext,
} from './emailTemplates/components';
import {
  renderSponsorHistoryEmail,
  sponsorHistoryEmailSubject,
  SponsorHistoryEmailOptions,
} from './emailTemplates/sponsorRegistrationHistoryTemplate';
import {
  renderMembershipApprovedEmail,
  renderMeetingApprovedEmail,
  renderCompanyGroupMembershipApprovedEmail,
  renderAttendeeSponsoredRegistrationEmail,
  MembershipApprovalEmailOptions,
  MeetingApprovalEmailOptions,
  CompanyGroupMembershipApprovalEmailOptions,
  AttendeeSponsoredRegistrationEmailOptions,
  MeetingApprovalItem,
} from './emailTemplates/approvalTemplate';
import {
  renderSlipRejectionEmail,
  SlipRejectionEmailOptions,
} from './emailTemplates/rejectionTemplate';
import {
  renderAttendeeTicketEmail,
  AttendeeTicketEmailOptions,
} from './emailTemplates/attendeeQrTemplate';
import {
  renderAttendeeOnlineEmail,
  AttendeeOnlineEmailOptions,
} from './emailTemplates/attendeeOnlineTemplate';
import { renderEventPassEmail, type EventPassEmailOptions } from './emailTemplates/eventPassTemplate';
import { renderMeetingReminderEmail, type MeetingReminderEmailOptions } from './emailTemplates/meetingReminderTemplate';
import {
  renderFormatChangeReceivedEmail,
  renderGroupFormatChangedEmail,
  renderPaymentApprovedEmail,
  renderPaymentRejectedEmail,
  renderSponsorSlipReceivedEmail,
  type FormatChangeReceivedEmailOptions,
  type GroupFormatChangedEmailOptions,
  type PaymentResultEmailOptions,
  type SponsorSlipReceivedEmailOptions,
} from './emailTemplates/requestNoticeTemplate';
import { billUpdateEmailSubject, renderBillUpdateEmail, type BillUpdateEmailOptions } from './emailTemplates/billUpdateTemplate';
import {
  renderCustomBroadcastEmail,
  CustomBroadcastEmailOptions,
} from './emailTemplates/customTemplate';
import {
  renderSponsorOtpEmail,
  SponsorOtpEmailOptions,
} from './emailTemplates/sponsorOtpTemplate';
import {
  renderMemberOtpEmail,
  MemberOtpEmailOptions,
} from './emailTemplates/memberOtpTemplate';
import {
  renderAccountOtpEmail,
  accountOtpSubject,
  type AccountOtpEmailOptions,
} from './emailTemplates/accountOtpTemplate';
import { contactEmailOf, contactWebsiteOf } from '@/lib/systemSettingsDefaults';

export interface SmtpConfig {
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from?: string;
}

const globalForMail = globalThis as unknown as {
  cachedTransporter?: nodemailer.Transporter | null;
  cachedTransporterKey?: string;
  /** จำนวนฉบับที่กำลังส่งของแต่ละ pool (ส่งพร้อมกันได้หลายฉบับ) */
  mailInFlight?: Map<nodemailer.Transporter, number>;
  /** pool ที่ถูกปลดจากแคชแล้ว รอปิดเมื่อฉบับที่ค้างอยู่ส่งจบ */
  mailRetired?: Set<nodemailer.Transporter>;
};

/**
 * Get configured Nodemailer Transporter
 */
export function getMailTransporter(customConfig?: SmtpConfig) {
  const host = customConfig?.host || process.env.SMTP_HOST;
  const port = customConfig?.port || (process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 587);
  const secure = customConfig?.secure !== undefined ? customConfig.secure : (process.env.SMTP_SECURE === 'true' || port === 465);
  const user = customConfig?.user || process.env.SMTP_USER;
  const pass = customConfig?.pass || process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null; // Return null if SMTP is not fully configured to trigger fallback log mode
  }

  // นอก production (dev ในเครื่อง) ห้ามส่งผ่าน SMTP จริง เพราะ Local DB อาจมีอีเมลจริงที่ดึงมาจาก Neon
  // อนุญาตเฉพาะ SMTP sink ในเครื่อง หรือเมื่อตั้ง ALLOW_REAL_SMTP_IN_DEV=true อย่างจงใจ
  if (
    process.env.NODE_ENV !== 'production' &&
    process.env.ALLOW_REAL_SMTP_IN_DEV !== 'true' &&
    !['localhost', '127.0.0.1', '::1'].includes(host)
  ) {
    console.warn(`📧 [DEV EMAIL GUARD] Blocked real SMTP host "${host}" outside production — using fallback log mode`);
    return null;
  }

  // If customConfig is provided, create a dedicated instance
  if (customConfig) {
    return nodemailer.createTransport({
      pool: true,
      maxConnections: 3,
      maxMessages: 50,
      host,
      port,
      secure,
      auth: {
        user,
        pass,
      },
      tls: {
        rejectUnauthorized: process.env.NODE_ENV === 'production',
      },
      connectionTimeout: 6000,
      greetingTimeout: 6000,
      socketTimeout: 8000,
    });
  }

  const key = `${host}:${port}:${user}:${secure}`;
  if (globalForMail.cachedTransporter && globalForMail.cachedTransporterKey === key) {
    return globalForMail.cachedTransporter;
  }
  // ค่าตั้ง SMTP เปลี่ยน: ปิด pool เดิม (รอฉบับที่ค้างอยู่ส่งจบก่อน)
  if (globalForMail.cachedTransporter) retireTransporter(globalForMail.cachedTransporter);

  const transporter = nodemailer.createTransport({
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === 'production',
    },
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: 8000,
  });

  globalForMail.cachedTransporter = transporter;
  globalForMail.cachedTransporterKey = key;
  return transporter;
}

/** บัญชี SMTP ที่ใช้ส่งจริง (ตัวพิมพ์เล็ก) สำหรับนับโควตารายบัญชี */
export function smtpAccountOf(customConfig?: SmtpConfig): string {
  return String(customConfig?.user || process.env.SMTP_USER || '').trim().toLowerCase();
}

export function getDefaultFromAddress(): string {
  const fromEnv = process.env.SMTP_FROM;
  const userEnv = process.env.SMTP_USER || 'tsrm.support2026@gmail.com';
  if (!fromEnv) {
    return `สมาคมเวชศาสตร์การเจริญพันธุ์ไทย (TSRM) <${userEnv}>`;
  }
  if (!fromEnv.includes('<') && !fromEnv.includes('@')) {
    return `${fromEnv.replace(/"/g, '')} <${userEnv}>`;
  }
  return fromEnv;
}

/* ──────────────────────────────────────────────────────────────────────────
   ข้อมูลจริงสำหรับส่วนหัว/ท้ายอีเมล: ชื่อสมาคมและช่องทางติดต่อจาก system_settings,
   ชื่องาน วันที่ เวลา สถานที่ จากตาราง meetings (แคช 5 นาที ลดการ query ตอนส่งทีละมากๆ)
   ────────────────────────────────────────────────────────────────────────── */

const LAYOUT_CACHE_MS = 5 * 60 * 1000;
const layoutCache = globalThis as unknown as {
  emailAssociation?: { at: number; value: EmailAssociationInfo };
  emailEvents?: Map<string, { at: number; value: EmailEventHeader | null }>;
};

async function getAssociationInfo(): Promise<EmailAssociationInfo> {
  const cached = layoutCache.emailAssociation;
  if (cached && Date.now() - cached.at < LAYOUT_CACHE_MS) return cached.value;
  const value = { ...DEFAULT_ASSOCIATION };
  try {
    const rows = await prisma.system_settings.findMany({
      where: { key: { in: ['association_name_th', 'association_name_en', 'association_contact'] } },
      select: { key: true, value: true },
    });
    const get = (k: string) => rows.find((r) => r.key === k)?.value?.trim();
    value.nameTh = get('association_name_th') || value.nameTh;
    value.nameEn = get('association_name_en') || value.nameEn;
    const contact = get('association_contact') || '';
    value.email = contactEmailOf(contact) || value.email;
    value.website = contactWebsiteOf(contact) || value.website;
  } catch (err) {
    console.error('[EMAIL] Failed to load association settings:', err);
  }
  layoutCache.emailAssociation = { at: Date.now(), value };
  return value;
}

async function getEventHeader(meeting?: { id?: string | null; name?: string | null }): Promise<EmailEventHeader | null> {
  const key = meeting?.id ? `id:${meeting.id}` : meeting?.name ? `name:${meeting.name}` : '';
  if (!key) return null;
  layoutCache.emailEvents ||= new Map();
  const cached = layoutCache.emailEvents.get(key);
  if (cached && Date.now() - cached.at < LAYOUT_CACHE_MS) return cached.value;
  let value: EmailEventHeader | null = null;
  try {
    const row = await prisma.meetings.findFirst({
      where: meeting?.id ? { meeting_id: meeting.id } : { meeting_name: meeting!.name! },
      select: { meeting_name: true, start_date: true, end_date: true, meeting_date: true, meeting_time: true, location: true },
    });
    value = eventHeaderFromMeeting(row);
  } catch (err) {
    console.error('[EMAIL] Failed to load meeting header:', err);
  }
  layoutCache.emailEvents.set(key, { at: Date.now(), value });
  return value;
}

/** โดเมนสาธารณะของระบบ สำหรับรูปโลโก้และลิงก์ในอีเมล */
export function getPublicBaseUrl(): string {
  return (process.env.FRONTEND_URL || process.env.NEXTAUTH_URL || process.env.AUTH_URL || 'https://thaisrm.vercel.app').replace(/\/$/, '');
}

/** รวมข้อมูลจริงทั้งหมดที่ส่วนหัว/ท้ายอีเมลต้องใช้ */
export async function getEmailLayoutContext(meeting?: { id?: string | null; name?: string | null }): Promise<EmailLayoutContext> {
  const [association, event] = await Promise.all([getAssociationInfo(), getEventHeader(meeting)]);
  return { assetBaseUrl: getPublicBaseUrl(), association, event };
}

/**
 * Generate a QR Code base64 Data URL
 */
export async function generateQrCodeDataUrl(data: string): Promise<string> {
  try {
    return await QRCode.toDataURL(data, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 300,
      color: {
        dark: '#0026b3',
        light: '#ffffff',
      },
    });
  } catch (err) {
    console.error('Failed to generate QR Code Data URL:', err);
    return '';
  }
}

/**
 * Generate a QR Code Buffer for inline CID email attachment
 */
export async function generateQrCodeBuffer(data: string): Promise<Buffer | null> {
  try {
    return await QRCode.toBuffer(data, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 300,
      color: {
        dark: '#0026b3',
        light: '#ffffff',
      },
    });
  } catch (err) {
    console.error('Failed to generate QR Code Buffer:', err);
    return null;
  }
}

/**
 * Replace dynamic placeholders in subject and content
 */
export function substitutePlaceholders(text: string, values: Record<string, string | number | undefined | null>): string {
  let result = text;
  for (const [key, val] of Object.entries(values)) {
    const regex = new RegExp(`{{\\s*${key}\\s*}}`, 'gi');
    result = result.replace(regex, val !== undefined && val !== null ? String(val) : '');
  }
  return result;
}

export interface EmailSendResult {
  success: boolean;
  messageId?: string;
  fallback?: boolean;
  error?: string;
  /** เซิร์ฟเวอร์อีเมลจำกัดการส่ง (ส่งถี่เกิน/เกินโควตา) — ผู้ส่งเป็นชุดควรหยุดรอบนั้น */
  rateLimited?: boolean;
}

/**
 * Utility to strip HTML tags and generate clean plain text representation
 * Prevents MIME_HTML_ONLY anti-spam penalty
 */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<\/tr>|<\/p>|<\/div>|<br\s*\/?>/gi, '\n')
    .replace(/<\/td>/gi, '  ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n\s*\n\s*\n/g, '\n\n')
    .trim();
}

// ข้อผิดพลาดชั่วคราว (การเชื่อมต่อหลุด/หมดเวลา/เซิร์ฟเวอร์ขอให้ลองใหม่) — ส่งซ้ำได้โดยเปิดการเชื่อมต่อใหม่
function isTransientSmtpError(error: any): boolean {
  const code = String(error?.code || '');
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNRESET', 'EPIPE', 'EDNS'].includes(code)) return true;
  const responseCode = Number(error?.responseCode);
  if (responseCode >= 400 && responseCode < 500) return true;
  return /timeout|closed|reset|socket/i.test(String(error?.message || ''));
}

// เซิร์ฟเวอร์ปฏิเสธเพราะ "บัญชีผู้ส่ง" ส่งถี่เกินหรือเกินโควตา ห้ามลองซ้ำทันที เพราะยิ่งส่งถี่ยิ่งเสี่ยงโดนระงับทั้งบัญชี
// จับเฉพาะข้อความฝั่งผู้ส่ง ไม่จับปัญหาของผู้รับรายคน (เช่น 552 5.2.2 mailbox exceeded quota)
// และไม่จับข้อผิดพลาดชั่วคราวทั่วไป (421 4.3.0 / 421 4.4.2 ... try again later) ซึ่งยังลองซ้ำตามปกติ
const SENDER_RATE_LIMIT_PATTERNS = [
  /\b5\.4\.5\b/, // Gmail: Daily user sending limit exceeded
  /\b4\.7\.28\b/, // Gmail: unusual rate of unsolicited mail
  /\b4\.7\.0\b.*(try again later|too many|rate)/i, // Gmail: 421/454 4.7.0 Try again later / Too many login attempts
  /daily user sending/i,
  /sending (limit|quota)/i,
  /rate limit/i,
  /too many (messages|emails|connections|login)/i,
  /max(imum)? (number of )?(emails|messages) per (hour|day)/i, // โฮสต์ (Exim/DirectAdmin)
];

export function isRateLimitSmtpError(error: { response?: string; message?: string } | null | undefined): boolean {
  const text = `${error?.response || ''} ${error?.message || ''}`;
  return SENDER_RATE_LIMIT_PATTERNS.some((re) => re.test(text));
}

/* ส่งพร้อมกันหลายฉบับผ่าน pool เดียว: นับฉบับที่กำลังส่งแยกราย pool
   pool ที่ต้องทิ้ง (ส่งล้มเพราะการเชื่อมต่อค้าง / เปลี่ยนค่าตั้ง) จะถูกปลดจากแคชทันทีให้ฉบับใหม่ได้ pool ใหม่
   แล้วค่อยปิดเมื่อฉบับที่ยังค้างใน pool นั้นจบครบ เพื่อไม่ให้ฉบับอื่นล้มตาม */
function mailInFlight(): Map<nodemailer.Transporter, number> {
  return (globalForMail.mailInFlight ||= new Map());
}
function mailRetired(): Set<nodemailer.Transporter> {
  return (globalForMail.mailRetired ||= new Set());
}

function closeQuietly(transporter: nodemailer.Transporter) {
  try {
    transporter.close();
  } catch {
    // ignore
  }
}

function acquireTransporter(transporter: nodemailer.Transporter) {
  mailInFlight().set(transporter, (mailInFlight().get(transporter) || 0) + 1);
}

function releaseTransporter(transporter: nodemailer.Transporter) {
  const left = (mailInFlight().get(transporter) || 1) - 1;
  if (left > 0) {
    mailInFlight().set(transporter, left);
    return;
  }
  mailInFlight().delete(transporter);
  if (mailRetired().delete(transporter)) closeQuietly(transporter);
}

function retireTransporter(transporter: nodemailer.Transporter) {
  if (mailInFlight().get(transporter)) mailRetired().add(transporter);
  else closeQuietly(transporter);
}

/** ทิ้ง pool ที่ส่งล้ม — ถ้าฉบับอื่นเปลี่ยนเป็น pool ใหม่ไปแล้วก็ไม่ต้องทำซ้ำ */
function resetCachedTransporter(failed: nodemailer.Transporter) {
  if (globalForMail.cachedTransporter !== failed) return;
  globalForMail.cachedTransporter = null;
  globalForMail.cachedTransporterKey = undefined;
  retireTransporter(failed);
}

const MAX_SEND_ATTEMPTS = 3;

/**
 * Core Generic Mail Dispatcher
 */
async function dispatchEmail({
  to,
  subject,
  html,
  text,
  attachments,
  customConfig,
}: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: any[];
  customConfig?: SmtpConfig;
}): Promise<EmailSendResult> {
  const from = customConfig?.from || getDefaultFromAddress();

  if (!getMailTransporter(customConfig)) {
    console.warn('📧 [EMAIL FALLBACK / TEST MODE] SMTP not configured — email NOT sent:', {
      to,
      subject,
      timestamp: new Date().toISOString(),
    });
    await writeEmailLog({ to, subject, status: 'fallback', error: 'ยังไม่ได้ตั้งค่า SMTP', attempts: 0, at: new Date().toISOString() });

    return {
      success: true,
      fallback: true,
      messageId: `mock-msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    };
  }

  const replyTo = process.env.SMTP_REPLY_TO || process.env.SMTP_USER || 'tsrm.support2026@gmail.com';
  // บัญชีที่ใช้ส่ง สำหรับนับโควตาแยกรายบัญชี (เช่น สลับไปใช้บัญชีสำรอง)
  const account = smtpAccountOf(customConfig);
  const plainTextContent = text || htmlToPlainText(html) || subject;
  let lastError: any = null;
  let attempts = 0;
  let rateLimited = false;

  for (attempts = 1; attempts <= MAX_SEND_ATTEMPTS; attempts++) {
    const transporter = getMailTransporter(customConfig);
    if (!transporter) break;
    if (!customConfig) acquireTransporter(transporter);
    let inFlightReleased = Boolean(customConfig);
    const releaseInFlight = () => {
      if (inFlightReleased) return;
      inFlightReleased = true;
      releaseTransporter(transporter);
    };
    try {
      const info = await transporter.sendMail({
        from,
        to,
        replyTo,
        subject,
        html,
        text: plainTextContent,
        attachments,
        headers: {
          'X-Mailer': 'TSRM Notification System',
          'X-Auto-Response-Suppress': 'OOF, AutoReply',
        },
      });
      releaseInFlight();
      if (customConfig) transporter.close();

      console.log('📧 [EMAIL DELIVERED] Successfully sent to:', to, 'ID:', info.messageId, attempts > 1 ? `(attempt ${attempts})` : '');
      await writeEmailLog({ to, subject, status: 'sent', messageId: info.messageId, attempts, at: new Date().toISOString(), account });
      return {
        success: true,
        messageId: info.messageId,
        fallback: false,
      };
    } catch (error: any) {
      lastError = error;
      releaseInFlight();
      if (customConfig) transporter.close();
      console.error(`❌ [EMAIL SEND ERROR] Failed to send email to: ${to} (attempt ${attempts}/${MAX_SEND_ATTEMPTS})`, error?.code, error?.responseCode, error?.message);
      if (isRateLimitSmtpError(error)) {
        rateLimited = true;
        break;
      }
      if (!isTransientSmtpError(error) || attempts >= MAX_SEND_ATTEMPTS) break;
      // การเชื่อมต่อใน pool อาจค้างจากการที่ serverless ถูกพักไว้ — ทิ้งแล้วเปิดใหม่ก่อนลองอีกครั้ง
      if (!customConfig) resetCachedTransporter(transporter);
      await new Promise((r) => setTimeout(r, 1000 * attempts));
    }
  }

  const errorMessage = lastError?.message || 'SMTP Transmission failed';
  // ส่งเป็นชุดแล้วโดนจำกัดการส่ง: เมนูส่งชุดจะนำรายการนี้กลับมาส่งเองเมื่อกดส่งอีกครั้ง
  // จึงไม่เก็บเนื้อหาให้กดส่งซ้ำจากประวัติ (กันผู้รับได้ 2 ฉบับ) และไม่นับเป็นรายการที่ต้องแก้
  const deferred = rateLimited && isInBulkSend();
  await writeEmailLog({
    to,
    subject,
    status: 'failed',
    error: deferred ? `${BULK_DEFERRED_LOG_NOTE} (${errorMessage})` : errorMessage,
    attempts: Math.min(attempts, MAX_SEND_ATTEMPTS),
    at: new Date().toISOString(),
    account,
    deferred: deferred || undefined,
    payload: deferred ? undefined : { html, text: plainTextContent, attachments: serializeAttachments(attachments) },
  });
  return {
    success: false,
    error: errorMessage,
    rateLimited,
  };
}

/**
 * ส่งอีเมลที่เคยส่งไม่สำเร็จซ้ำจากเนื้อหาที่บันทึกไว้
 */
export async function resendLoggedEmail(logId: string): Promise<EmailSendResult> {
  const entry = await getEmailLog(logId);
  if (!entry) return { success: false, error: 'ไม่พบประวัติอีเมลนี้' };
  if (entry.resentAt) return { success: false, error: 'อีเมลนี้ส่งซ้ำสำเร็จไปแล้ว' };
  if (!entry.payload?.html) return { success: false, error: 'ไม่มีเนื้อหาอีเมลสำหรับส่งซ้ำ' };

  const result = await dispatchEmail({
    to: entry.to,
    subject: entry.subject,
    html: entry.payload.html,
    text: entry.payload.text,
    attachments: entry.payload.attachments?.map((a) => ({
      filename: a.filename,
      content: a.content,
      encoding: 'base64',
      cid: a.cid,
      contentType: a.contentType,
      contentDisposition: a.cid ? 'inline' : undefined,
    })),
  });

  if (result.success && !result.fallback) {
    await markEmailLogResent(logId, null);
  }
  return result;
}

/* ──────────────────────────────────────────────────────────────────────────
   TRANSACTIONAL EMAIL HANDLERS
   ────────────────────────────────────────────────────────────────────────── */

export interface SendMembershipApprovedParams {
  to: string;
  recipientName: string;
  memberNo: string;
  amountPaid: number;
  qrCodeData?: string;
  qrCodeImageUrl?: string;
}

/**
 * Send email when membership application slip is approved
 */
export async function sendMembershipApprovedEmail(params: SendMembershipApprovedParams): Promise<EmailSendResult> {
  const qrPayload = params.qrCodeData || `TSRM-MEMBER:${params.memberNo}`;
  const qrBuffer = await generateQrCodeBuffer(qrPayload);
  const cid = `member-qr-${params.memberNo}`;
  
  // ใช้รูป QR ที่แนบในอีเมล (cid) เพื่อไม่ต้องโหลดจากเว็บภายนอก ซึ่งหลายแอปอีเมลบล็อกไว้; ใช้ลิงก์ HTTPS เฉพาะตอนสร้างไฟล์ QR ไม่ได้
  const httpsQrUrl = params.qrCodeImageUrl || `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(qrPayload)}&color=0026b3`;
  const qrCodeUrl = qrBuffer ? `cid:${cid}` : httpsQrUrl;

  const layout = await getEmailLayoutContext();
  const member = await prisma.member
    .findUnique({ where: { member_no: params.memberNo }, select: { applied_at: true } })
    .catch(() => null);
  const html = renderMembershipApprovedEmail({
    recipientName: params.recipientName,
    memberNo: params.memberNo,
    amountPaid: params.amountPaid,
    qrCodeUrl,
    loginUrl: `${layout.assetBaseUrl}/account`,
    appliedAt: member?.applied_at,
    layout,
  });

  return dispatchEmail({
    to: params.to,
    subject: `ยินดีต้อนรับสมาชิกใหม่ - รหัสสมาชิกของคุณคือ ${params.memberNo}`,
    html,
    attachments: qrBuffer ? [{
      filename: `member-qr-${params.memberNo}.png`,
      content: qrBuffer,
      cid,
      contentType: 'image/png',
      contentDisposition: 'inline',
      headers: {
        'Content-ID': `<${cid}>`,
        'X-Attachment-Id': cid,
      },
    }] : undefined,
  });
}

export interface SendCompanyGroupApprovalParams {
  to: string;
  companyName: string;
  coordinatorName?: string;
  ticketCode: string;
  amountPaid: number;
  isPayLater: boolean;
  applicants: Array<{
    name: string;
    email: string;
    memberNo: string;
  }>;
}

/**
 * Send email to company / coordinator when group membership application is approved
 */
export async function sendCompanyGroupMembershipApprovedEmail(params: SendCompanyGroupApprovalParams): Promise<EmailSendResult> {
  const html = renderCompanyGroupMembershipApprovedEmail({
    companyName: params.companyName,
    coordinatorName: params.coordinatorName || params.companyName,
    ticketCode: params.ticketCode,
    amountPaid: params.amountPaid,
    isPayLater: params.isPayLater,
    applicants: params.applicants,
    layout: await getEmailLayoutContext(),
  });

  return dispatchEmail({
    to: params.to,
    subject: `แจ้งผลการอนุมัติสมาชิกแบบกลุ่ม - ${params.companyName} (${params.applicants.length} ท่าน)`,
    html,
  });
}

export interface SendRegistrationApprovedParams {
  to: string;
  recipientName: string;
  meetingName: string;
  meetingDate?: string;
  ticketCode?: string;
  amountPaid: number;
  isMember: boolean;
  nameEn?: string;
  memberNo?: string;
  position?: string;
  workplace?: string;
  email?: string;
  phone?: string;
  attendanceType?: string;
  sponsorCompanyName?: string;
  isCouponSponsored?: boolean;
  couponCode?: string;
  isFreeRegistration?: boolean;
  qrCodeData?: string;
  selectedActivities?: any;
  items?: MeetingApprovalItem[];
  /** ส่งเป็นฉบับแก้ไขแทนอีเมลยืนยันฉบับก่อนหน้า (HTML) */
  correctionNote?: string;
}

/**
 * Send email when meeting registration payment slip is approved or free registration completed
 */
export async function sendRegistrationApprovedEmail(params: SendRegistrationApprovedParams): Promise<EmailSendResult> {
  const html = renderMeetingApprovedEmail({
    recipientName: params.recipientName,
    meetingName: params.meetingName,
    meetingDate: params.meetingDate,
    ticketCode: params.ticketCode,
    amountPaid: params.amountPaid,
    isMember: params.isMember,
    nameEn: params.nameEn,
    memberNo: params.memberNo,
    position: params.position,
    workplace: params.workplace,
    email: params.email || params.to,
    phone: params.phone,
    attendanceType: params.attendanceType,
    sponsorCompanyName: params.sponsorCompanyName,
    isCouponSponsored: params.isCouponSponsored,
    couponCode: params.couponCode,
    isFreeRegistration: params.isFreeRegistration,
    selectedActivities: params.selectedActivities,
    items: params.items,
    correctionNote: params.correctionNote,
    layout: await getEmailLayoutContext({ name: params.meetingName }),
  });

  return dispatchEmail({
    to: params.to,
    subject: `${params.correctionNote ? '[ฉบับแก้ไข] ' : ''}ยืนยันการลงทะเบียนเข้าร่วมประชุม ${params.meetingName}`,
    html,
  });
}

export interface SendAttendeeSponsoredRegistrationParams {
  to: string;
  recipientName: string;
  recipientEmail?: string;
  memberNo?: string;
  workplace?: string;
  companyName: string;
  meetingName: string;
  meetingDate?: string;
  ticketCode?: string;
  items?: MeetingApprovalItem[];
  format?: string;
}

/**
 * Send email to individual attendee whose registration was sponsored and registered by a corporate/sponsor
 */
export async function sendAttendeeSponsoredRegistrationEmail(params: SendAttendeeSponsoredRegistrationParams): Promise<EmailSendResult> {
  const html = renderAttendeeSponsoredRegistrationEmail({
    recipientName: params.recipientName,
    recipientEmail: params.recipientEmail || params.to,
    memberNo: params.memberNo,
    workplace: params.workplace,
    companyName: params.companyName,
    meetingName: params.meetingName,
    meetingDate: params.meetingDate,
    ticketCode: params.ticketCode,
    items: params.items,
    format: params.format,
    layout: await getEmailLayoutContext({ name: params.meetingName }),
  });

  return dispatchEmail({
    to: params.to,
    subject: `ยืนยันการลงทะเบียนเข้าร่วมประชุม ${params.meetingName} - ได้รับการสนับสนุนโดย ${params.companyName}`,
    html,
  });
}

export interface SendSlipRejectionParams {
  to: string;
  recipientName: string;
  meetingName: string;
  rejectionReason: string;
  resubmitUrl: string;
  ticketCode?: string;
  amount?: number;
  applicantEmail?: string;
  applicantPhone?: string;
  applicantWorkplace?: string;
  isCorporate?: boolean;
  companyName?: string;
  rejectType?: 'info' | 'slip';
}

/**
 * Send email when payment slip is rejected with a direct resubmit link
 */
export async function sendSlipRejectionEmail(params: SendSlipRejectionParams): Promise<EmailSendResult> {
  const isInfoMode = params.rejectType === 'info' || (params.rejectionReason?.includes('ข้อมูล') && !params.rejectionReason?.includes('สลิป'));
  const html = renderSlipRejectionEmail({
    recipientName: params.recipientName,
    meetingName: params.meetingName,
    rejectionReason: params.rejectionReason,
    resubmitUrl: params.resubmitUrl,
    ticketCode: params.ticketCode,
    amount: params.amount,
    applicantEmail: params.applicantEmail,
    applicantPhone: params.applicantPhone,
    applicantWorkplace: params.applicantWorkplace,
    isCorporate: params.isCorporate,
    companyName: params.companyName,
    rejectType: params.rejectType,
    layout: await getEmailLayoutContext({ name: params.meetingName }),
  });

  const subjectPrefix = isInfoMode ? 'แจ้งผลการตรวจสอบข้อมูล' : 'แจ้งผลการตรวจสอบสลิปการโอนเงิน';
  const refSuffix = params.ticketCode ? ` - ${params.ticketCode}` : '';

  return dispatchEmail({
    to: params.to,
    subject: `${subjectPrefix} รายการ ${params.meetingName}${refSuffix}`,
    html,
  });
}

export interface SendAttendeeTicketParams {
  to: string;
  recipientName: string;
  meetingName: string;
  meetingDate?: string;
  location?: string;
  ticketCode: string;
  memberNo?: string;
  attendanceStatus?: string;
  extraNote?: string;
  qrCodeData?: string;
  dailyProgram?: string;
  customConfig?: SmtpConfig;
}

/**
 * Send Attendee E-Ticket with QR Code to meeting participants
 */
export async function sendAttendeeTicketEmail(params: SendAttendeeTicketParams): Promise<EmailSendResult> {
  const qrPayload = params.qrCodeData || `TSRM-PASS:${params.ticketCode}`;
  const qrBuffer = await generateQrCodeBuffer(qrPayload);
  const cid = `pass-qr-${params.ticketCode}`;
  
  // ใช้รูป QR ที่แนบในอีเมล (cid) เพื่อไม่ต้องโหลดจากเว็บภายนอก ซึ่งหลายแอปอีเมลบล็อกไว้; ใช้ลิงก์ HTTPS เฉพาะตอนสร้างไฟล์ QR ไม่ได้
  const httpsQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(qrPayload)}&color=0026b3`;
  const qrCodeUrl = qrBuffer ? `cid:${cid}` : httpsQrUrl;

  const html = renderAttendeeTicketEmail({
    recipientName: params.recipientName,
    meetingName: params.meetingName,
    meetingDate: params.meetingDate,
    location: params.location,
    ticketCode: params.ticketCode,
    memberNo: params.memberNo,
    attendanceStatus: params.attendanceStatus,
    qrCodeUrl,
    extraNote: params.extraNote,
    layout: await getEmailLayoutContext({ name: params.meetingName }),
  });

  const programText = params.dailyProgram ? ` ${params.dailyProgram}` : '';
  return dispatchEmail({
    to: params.to,
    subject: `บัตรเข้างาน${programText} ${params.meetingName} - คุณ ${params.recipientName}`,
    html,
    attachments: qrBuffer ? [{
      filename: `pass-qr-${params.ticketCode}.png`,
      content: qrBuffer,
      cid,
      contentType: 'image/png',
      contentDisposition: 'inline',
      headers: {
        'Content-ID': `<${cid}>`,
        'X-Attachment-Id': cid,
      },
    }] : undefined,
    customConfig: params.customConfig,
  });
}

export interface SendEventPassParams extends Omit<EventPassEmailOptions, 'qrCodeUrl'> {
  to: string;
  shortDateLabel: string; // วันที่แบบย่อสำหรับหัวข้ออีเมล เช่น 20 ต.ค. 2569
  customConfig?: SmtpConfig;
}

/**
 * ส่งบัตรเข้างานรายหลักสูตร 1 ใบ (QR = รหัสบัตร 6 ตัวอักษร)
 */
export async function sendEventPassEmail(params: SendEventPassParams): Promise<EmailSendResult> {
  const { to, shortDateLabel, customConfig, ...options } = params;
  const qrBuffer = await generateQrCodeBuffer(options.passCode);
  const cid = `event-pass-${options.passCode}`;
  // ใช้รูป QR ที่แนบในอีเมล (cid) เพื่อไม่ต้องโหลดจากเว็บภายนอก ซึ่งหลายแอปอีเมลบล็อกไว้; ใช้ลิงก์ HTTPS เฉพาะตอนสร้างไฟล์ QR ไม่ได้
  const qrCodeUrl = qrBuffer
    ? `cid:${cid}`
    : `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(options.passCode)}&color=0026b3`;

  return dispatchEmail({
    to,
    subject: `บัตรเข้างาน ${options.programName} ${shortDateLabel} | ${options.meetingName}`,
    html: renderEventPassEmail({ ...options, qrCodeUrl, layout: options.layout || (await getEmailLayoutContext({ name: options.meetingName })) }),
    attachments: qrBuffer
      ? [{
          filename: `QR-${options.passCode}.png`,
          content: qrBuffer,
          cid,
          contentType: 'image/png',
          contentDisposition: 'inline',
          headers: { 'Content-ID': `<${cid}>`, 'X-Attachment-Id': cid },
        }]
      : undefined,
    customConfig,
  });
}

export interface SendAttendeeOnlineParams {
  to: string;
  recipientName: string;
  meetingName: string;
  meetingDate?: string;
  ticketCode: string;
  memberNo?: string;
  attendanceStatus?: string;
  zoomUrl?: string;
  meetingIdCredentials?: string;
  passcode?: string;
  onlineInstructions?: string;
  extraNote?: string;
  customConfig?: SmtpConfig;
}

/**
 * Send Online Access Confirmation (No QR code) to online meeting participants
 */
export async function sendAttendeeOnlineEmail(params: SendAttendeeOnlineParams): Promise<EmailSendResult> {
  const html = renderAttendeeOnlineEmail({
    recipientName: params.recipientName,
    meetingName: params.meetingName,
    meetingDate: params.meetingDate,
    ticketCode: params.ticketCode,
    memberNo: params.memberNo,
    attendanceStatus: params.attendanceStatus,
    zoomUrl: params.zoomUrl,
    meetingIdCredentials: params.meetingIdCredentials,
    passcode: params.passcode,
    onlineInstructions: params.onlineInstructions,
    extraNote: params.extraNote,
    layout: await getEmailLayoutContext({ name: params.meetingName }),
  });

  return dispatchEmail({
    to: params.to,
    subject: `ยืนยันสิทธิ์เข้าร่วมประชุมออนไลน์ ${params.meetingName} - คุณ ${params.recipientName}`,
    html,
    customConfig: params.customConfig,
  });
}

/**
 * อีเมลเชิญชวนและเตือนความจำก่อนเริ่มการประชุม 1 วัน (ผู้ลงทะเบียนสำเร็จทุกคน)
 */
export async function sendMeetingReminderEmail(
  params: MeetingReminderEmailOptions & { to: string; customConfig?: SmtpConfig }
): Promise<EmailSendResult> {
  return dispatchEmail({
    to: params.to,
    subject: `ขอเชิญเข้าร่วมการประชุมวันพรุ่งนี้ ${params.meetingName}`,
    html: renderMeetingReminderEmail({ ...params, layout: params.layout || (await getEmailLayoutContext({ name: params.meetingName })) }),
    customConfig: params.customConfig,
  });
}

export interface SendCustomBroadcastParams {
  to: string;
  subject: string;
  recipientName?: string;
  rawHtmlContent: string;
  placeholders?: Record<string, string | number | undefined | null>;
  /** ชื่องานเมื่อส่งถึงผู้เข้าร่วมประชุม (แสดงส่วนหัวแบบงานประชุม) */
  meetingName?: string;
  customConfig?: SmtpConfig;
}

/**
 * Send custom or broadcast email with placeholder replacement
 */
export async function sendCustomBroadcastEmail(params: SendCustomBroadcastParams): Promise<EmailSendResult> {
  let subject = params.subject;
  let content = params.rawHtmlContent;

  if (params.placeholders) {
    subject = substitutePlaceholders(subject, params.placeholders);
    content = substitutePlaceholders(content, params.placeholders);
  }

  const html = renderCustomBroadcastEmail({
    subject,
    recipientName: params.recipientName,
    rawHtmlContent: content,
    meetingName: params.meetingName,
    layout: await getEmailLayoutContext(params.meetingName ? { name: params.meetingName } : undefined),
  });

  return dispatchEmail({
    to: params.to,
    subject,
    html,
    customConfig: params.customConfig,
  });
}

/**
 * ส่งสรุปประวัติการลงทะเบียน / แจ้งยอดค้างชำระ ให้ผู้ติดต่อของบริษัท
 */
export async function sendSponsorHistoryEmail(
  params: SponsorHistoryEmailOptions & { to: string; subjectPrefix?: string; customConfig?: SmtpConfig }
): Promise<EmailSendResult> {
  const subject = `${params.subjectPrefix || ''}${sponsorHistoryEmailSubject(params.kind, params.companyName)}`;
  return dispatchEmail({
    to: params.to,
    subject,
    html: renderSponsorHistoryEmail({ ...params, layout: params.layout || (await getEmailLayoutContext({ name: params.bills[0]?.meetingName })) }),
    customConfig: params.customConfig,
  });
}

/* ──────────────────────────────────────────────────────────────────────────
   แจ้งรับคำขอ (ส่งกลับไปยังผู้ส่งคำขอ) และแจ้งบริษัทเมื่อคำขอของผู้เข้าร่วมในรายการกลุ่มได้รับอนุมัติ
   ────────────────────────────────────────────────────────────────────────── */

/** ผู้เข้าร่วมส่งคำขอเปลี่ยนรูปแบบการเข้าร่วม (พร้อมสลิปค่าธรรมเนียม) */
export async function sendFormatChangeReceivedEmail(
  params: Omit<FormatChangeReceivedEmailOptions, 'layout'> & { to: string }
): Promise<EmailSendResult> {
  const { to, ...options } = params;
  const html = renderFormatChangeReceivedEmail({ ...options, layout: await getEmailLayoutContext({ name: options.meetingName }) });
  return dispatchEmail({ to, subject: `ได้รับคำขอเปลี่ยนรูปแบบการเข้าร่วม ${options.meetingName}`, html });
}

/** บริษัทแนบสลิปชำระค่าลงทะเบียนในเมนูบริษัท */
export async function sendSponsorSlipReceivedEmail(
  params: Omit<SponsorSlipReceivedEmailOptions, 'layout'> & { to: string }
): Promise<EmailSendResult> {
  const { to, ...options } = params;
  const html = renderSponsorSlipReceivedEmail({ ...options, layout: await getEmailLayoutContext({ name: options.meetingName }) });
  return dispatchEmail({ to, subject: `ได้รับสลิปการชำระเงิน ${options.companyName} - ${options.meetingName}`, html });
}

/** แจ้งผลตรวจสลิป: ชำระเงินเรียบร้อย (รายการชำระภายหลังที่อนุมัติสิทธิ์แล้ว) */
export async function sendPaymentApprovedEmail(
  params: Omit<PaymentResultEmailOptions, 'layout'> & { to: string }
): Promise<EmailSendResult> {
  const { to, ...options } = params;
  const html = renderPaymentApprovedEmail({ ...options, layout: await getEmailLayoutContext({ name: options.meetingName }) });
  return dispatchEmail({ to, subject: `ยืนยันการชำระเงินเรียบร้อย ${options.recipientName} - ${options.meetingName}`, html });
}

/** แจ้งผลตรวจสลิป: ไม่อนุมัติ ให้แนบสลิปใหม่ (สิทธิ์ผู้เข้าร่วมคงเดิม) */
export async function sendPaymentRejectedEmail(
  params: Omit<PaymentResultEmailOptions, 'layout'> & { to: string }
): Promise<EmailSendResult> {
  const { to, ...options } = params;
  const html = renderPaymentRejectedEmail({ ...options, layout: await getEmailLayoutContext({ name: options.meetingName }) });
  return dispatchEmail({ to, subject: `สลิปไม่ผ่านการตรวจสอบ กรุณาแนบสลิปใหม่ ${options.recipientName} - ${options.meetingName}`, html });
}

/** แจ้งผลการตรวจบิลพร้อมบิลรวมปัจจุบันของเจ้าของรายการ (ประกอบข้อมูลที่ lib/services/billNotificationService.ts) */
export async function sendBillUpdateEmail(
  params: Omit<BillUpdateEmailOptions, 'layout'> & { to: string }
): Promise<EmailSendResult> {
  const { to, ...options } = params;
  const html = renderBillUpdateEmail({ ...options, layout: await getEmailLayoutContext({ name: options.meetingName }) });
  return dispatchEmail({ to, subject: billUpdateEmailSubject(options), html });
}

/** แจ้งบริษัทเมื่อผู้เข้าร่วมในรายการกลุ่มเปลี่ยนรูปแบบการเข้าร่วมสำเร็จ */
export async function sendGroupFormatChangedEmail(
  params: Omit<GroupFormatChangedEmailOptions, 'layout'> & { to: string }
): Promise<EmailSendResult> {
  const { to, ...options } = params;
  const html = renderGroupFormatChangedEmail({ ...options, layout: await getEmailLayoutContext({ name: options.meetingName }) });
  return dispatchEmail({ to, subject: `ผู้เข้าร่วมเปลี่ยนรูปแบบการเข้าร่วม ${options.attendeeName} - ${options.meetingName}`, html });
}

/**
 * Test SMTP Server Connection
 */
export async function testSmtpConnection(config?: SmtpConfig): Promise<{ success: boolean; message: string; error?: string }> {
  const transporter = getMailTransporter(config);
  if (!transporter) {
    return {
      success: true,
      message: 'อยู่ในโหมด Fallback / Simulation Mode (ยังไม่ได้ตั้งค่า SMTP Host/User/Pass ในระบบ)',
    };
  }

  try {
    await transporter.verify();
    return {
      success: true,
      message: 'เชื่อมต่อกับเซิร์ฟเวอร์ SMTP สำเร็จ พร้อมใช้งานส่งอีเมลจริง',
    };
  } catch (err: any) {
    return {
      success: false,
      message: 'ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ SMTP ได้',
      error: err?.message || 'Verification failed',
    };
  }
}

/**
 * Send OTP Email to Corporate Sponsor Representative
 */
export async function sendSponsorOtpEmail(
  to: string,
  options: SponsorOtpEmailOptions,
  customConfig?: SmtpConfig
) {
  const isMembership = options.systemType === 'membership';
  const subject = isMembership
    ? `รหัสผ่านชั่วคราวสำหรับเข้าสู่ระบบสมัครสมาชิกบริษัท: ${options.otpCode}`
    : `รหัสผ่านชั่วคราวสำหรับเข้าสู่ระบบลงทะเบียนบริษัท: ${options.otpCode}`;
  const html = renderSponsorOtpEmail({
    ...options,
    layout: options.layout || (await getEmailLayoutContext(options.systemType === 'membership' ? undefined : { name: options.meetingName })),
  });

  return dispatchEmail({
    to,
    subject,
    html,
    customConfig,
  });
}

/**
 * Send OTP Email to Individual Member for Profile Update
 */
export async function sendMemberOtpEmail(
  to: string,
  options: MemberOtpEmailOptions,
  customConfig?: SmtpConfig
) {
  const subject = `รหัสผ่านชั่วคราวสำหรับตรวจสอบและแก้ไขข้อมูลสมาชิก: ${options.otpCode}`;
  const html = renderMemberOtpEmail({ ...options, layout: options.layout || (await getEmailLayoutContext()) });

  return dispatchEmail({
    to,
    subject,
    html,
    customConfig,
  });
}



/**
 * Send OTP Email for the /account login system (first login, password reset, email change)
 */
export async function sendAccountOtpEmail(to: string, options: AccountOtpEmailOptions, customConfig?: SmtpConfig) {
  const html = renderAccountOtpEmail({ ...options, layout: options.layout || (await getEmailLayoutContext()) });
  return dispatchEmail({ to, subject: accountOtpSubject(options.purpose, options.otpCode), html, customConfig });
}
