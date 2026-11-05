import { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
  auditActionLabel,
  auditTargetLabel,
  type AdminAuditAction,
  type AdminAuditTarget,
} from '@/lib/adminAuditLabels';
import { adminDisplayName, getAdminAccounts } from '@/lib/security/adminAccounts';
import { getAdminSessionFromRequest, type AdminSessionPayload } from '@/lib/security/adminAuth';
import { getClientIp } from '@/lib/security/rateLimiter';

/* ─── ทำความสะอาดข้อมูลก่อนบันทึก ─────────────────────────────────────── */

const SENSITIVE_KEY = /password|passcode|secret|token|^otp|otp$|^pin$|hash$|credential|authorization|qr/i;
const MAX_STRING = 500;
const MAX_ARRAY = 50;
const MAX_DEPTH = 6;
const MAX_DETAIL_BYTES = 32 * 1024;

function sanitizeValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '…';
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ARRAY).map((item) => sanitizeValue(item, depth + 1));
    return value.length > MAX_ARRAY ? [...items, `…อีก ${value.length - MAX_ARRAY} รายการ`] : items;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) ? '[ซ่อน]' : sanitizeValue(item, depth + 1),
    ])
  );
}

/** ตัดรหัสผ่าน รหัสยืนยัน และข้อความยาวออก เพื่อไม่ให้ข้อมูลลับหรือไฟล์ขนาดใหญ่เข้าบันทึก */
export function sanitizeAuditDetail(detail: unknown): Prisma.InputJsonValue | undefined {
  if (detail === null || detail === undefined) return undefined;
  const clean = sanitizeValue(detail, 0);
  if (JSON.stringify(clean).length > MAX_DETAIL_BYTES) {
    return { note: 'ข้อมูลยาวเกินกว่าจะเก็บทั้งหมด' };
  }
  return clean as Prisma.InputJsonValue;
}

/* ─── เขียนบันทึก ───────────────────────────────────────────────────── */

export interface AdminAuditEntry {
  actorUsername: string;
  sessionId?: string | null;
  action: AdminAuditAction;
  target: AdminAuditTarget;
  targetId?: string | null;
  summary: string;
  detail?: unknown;
}

/** บันทึกไม่สำเร็จต้องไม่ทำให้งานหลักล้ม (เช่น ฐานข้อมูลยังไม่มีตาราง) จึงรายงานใน log แทน */
export async function recordAdminAudit(req: NextRequest, entry: AdminAuditEntry): Promise<void> {
  try {
    await prisma.admin_audit_logs.create({
      data: {
        actor_username: entry.actorUsername.slice(0, 255),
        actor_name: adminDisplayName(entry.actorUsername).slice(0, 255),
        session_id: entry.sessionId ?? null,
        action: entry.action,
        target_type: entry.target,
        target_id: entry.targetId ? entry.targetId.slice(0, 255) : null,
        summary: entry.summary,
        detail: sanitizeAuditDetail(entry.detail),
        method: req.method,
        path: `${req.nextUrl.pathname}${req.nextUrl.search}`.slice(0, 500),
        ip_address: getClientIp(req).slice(0, 64),
        user_agent: req.headers.get('user-agent')?.slice(0, 500) ?? null,
      },
    });
  } catch (error) {
    console.error('[AdminAudit] บันทึกไม่สำเร็จ:', { action: entry.action, target: entry.target, error });
  }
}

/* ─── ตัวครอบ route ที่เขียนข้อมูล ──────────────────────────────────────── */

type AuditBody = Record<string, unknown>;

export interface AdminAuditConfig {
  target: AdminAuditTarget;
  /** การกระทำ คงที่ หรือคำนวณจากข้อมูลที่ส่งมา เช่น approve / reject */
  action: AdminAuditAction | ((body: AuditBody) => AdminAuditAction);
  /** คำสั่งที่ไม่ได้เปลี่ยนอะไร ไม่ต้องบันทึก เช่น ดูตัวอย่างอีเมล */
  skip?: (body: AuditBody | null) => boolean;
}

const TARGET_ID_KEYS = ['slipId', 'attendanceId', 'sponsorId', 'memberNo', 'member_no', 'meetingId', 'id'];
const TARGET_NAME_KEYS = [
  'fullNameTh',
  'full_name_th',
  'nameTh',
  'meetingName',
  'meeting_name',
  'companyName',
  'company_name',
  'name',
  'title',
  'code',
];

function firstValue(sources: unknown[], keys: string[]): string | null {
  for (const source of sources) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) continue;
    for (const key of keys) {
      const value = (source as Record<string, unknown>)[key];
      if ((typeof value === 'string' && value.trim()) || typeof value === 'number') return String(value).trim();
    }
  }
  return null;
}

function sessionFrom(req: NextRequest): AdminSessionPayload | null {
  try {
    return getAdminSessionFromRequest(req);
  } catch {
    return null;
  }
}

async function readJson(source: Request | Response | null): Promise<AuditBody | null> {
  if (!source || !source.headers.get('content-type')?.includes('application/json')) return null;
  return source.json().catch(() => null);
}

const joinName = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ') || null;

/** ชื่อของรายการจากฐานข้อมูล ให้บันทึกอ่านรู้เรื่องแม้คำสั่งส่งมาแค่รหัส */
async function lookupTargetName(target: AdminAuditTarget, id: string): Promise<string | null> {
  const isNumeric = /^\d+$/.test(id);
  switch (target) {
    case 'slip':
    case 'registration': {
      const slip = await prisma.payment_slips.findUnique({
        where: { slip_id: id },
        select: { guest_name: true, ticket_code: true, members: { select: { fullNameTh: true } } },
      });
      return slip && joinName(slip.members?.fullNameTh || slip.guest_name, slip.ticket_code);
    }
    case 'attendee': {
      if (!isNumeric) return null;
      const row = await prisma.meeting_attendances.findUnique({
        where: { attendance_id: BigInt(id) },
        select: { attendee_name: true, members: { select: { fullNameTh: true } } },
      });
      return row && (row.members?.fullNameTh || row.attendee_name);
    }
    case 'member': {
      const member = await prisma.member.findFirst({
        where: { OR: [{ member_no: id }, ...(isNumeric ? [{ id: BigInt(id) }] : [])] },
        select: { fullNameTh: true },
      });
      return member?.fullNameTh ?? null;
    }
    case 'fellow': {
      if (!isNumeric) return null;
      const fellow = await prisma.fellows.findUnique({ where: { id: BigInt(id) }, select: { full_name_th: true } });
      return fellow?.full_name_th ?? null;
    }
    case 'sponsor': {
      const sponsor = await prisma.sponsors.findUnique({ where: { id }, select: { name: true } });
      return sponsor?.name ?? null;
    }
    case 'coupon': {
      const coupon = await prisma.coupons.findUnique({ where: { id }, select: { code: true } });
      return coupon?.code ?? null;
    }
    case 'meeting': {
      const meeting = await prisma.meetings.findUnique({ where: { meeting_id: id }, select: { meeting_name: true } });
      return meeting?.meeting_name ?? null;
    }
    case 'special_form': {
      const form = await prisma.special_forms.findUnique({ where: { id }, select: { title: true } });
      return form?.title ?? null;
    }
    default:
      return null;
  }
}

/** ข้อมูลที่ต้องอ่านก่อนรัน handler: body ถูกอ่านได้ครั้งเดียว และรายการอาจถูกลบไปแล้วหลังรัน */
async function readBeforeHandler<C>(req: NextRequest, ctx: C, config: AdminAuditConfig) {
  try {
    const body = await readJson(req.clone());
    const params = (await (ctx as { params?: Promise<Record<string, string>> } | undefined)?.params) ?? {};
    const paramId = Object.values(params)[0];
    const targetId = paramId ? decodeURIComponent(paramId) : firstValue([body], TARGET_ID_KEYS);
    const name =
      firstValue([body], TARGET_NAME_KEYS) || (targetId ? await lookupTargetName(config.target, targetId) : null);
    return { body, targetId, name };
  } catch (error) {
    console.error('[AdminAudit] อ่านข้อมูลก่อนทำรายการไม่สำเร็จ:', { path: req.nextUrl.pathname, error });
    return { body: null, targetId: null, name: null };
  }
}

/**
 * ครอบ route handler ให้บันทึกว่าแอดมินคนไหนทำรายการอะไร เมื่อทำสำเร็จเท่านั้น
 * ใช้ session จาก cookie จึงครอบ route ที่ใช้ได้ทั้งแอดมินและบุคคลทั่วไปได้ (ไม่มี session = ไม่บันทึก)
 */
export function withAdminAudit<C>(
  handler: (req: NextRequest, ctx: C) => Promise<Response>,
  config: AdminAuditConfig
) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    const session = sessionFrom(req);
    if (!session) return handler(req, ctx);

    const { body, targetId, name } = await readBeforeHandler(req, ctx, config);
    const response = await handler(req, ctx);
    if (!response.ok) return response;

    try {
      const responseJson = await readJson(response.clone());
      if (responseJson?.success === false || config.skip?.(body)) return response;

      const action = typeof config.action === 'function' ? config.action(body ?? {}) : config.action;
      const label = `${auditActionLabel(action)}${auditTargetLabel(config.target)}`;
      const resolvedName = name || firstValue([responseJson?.data], TARGET_NAME_KEYS);

      await recordAdminAudit(req, {
        actorUsername: session.username,
        sessionId: session.sessionId,
        action,
        target: config.target,
        targetId: targetId || firstValue([responseJson?.data], TARGET_ID_KEYS),
        summary: resolvedName ? `${label}: ${resolvedName}` : label,
        detail: body,
      });
    } catch (error) {
      console.error('[AdminAudit] บันทึกไม่สำเร็จ:', { path: req.nextUrl.pathname, error });
    }
    return response;
  };
}

/* ─── อ่านบันทึก ────────────────────────────────────────────────────── */

export interface AdminAuditQuery {
  actor?: string;
  action?: string;
  target?: string;
  search?: string;
  /** วันที่แบบ YYYY-MM-DD ตามเวลาไทย */
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export async function listAdminAuditLogs(query: AdminAuditQuery) {
  const createdAt: Prisma.DateTimeFilter = {};
  if (query.from && DATE_PATTERN.test(query.from)) createdAt.gte = new Date(`${query.from}T00:00:00+07:00`);
  if (query.to && DATE_PATTERN.test(query.to)) createdAt.lte = new Date(`${query.to}T23:59:59.999+07:00`);

  const where: Prisma.admin_audit_logsWhereInput = {
    ...(query.actor ? { actor_username: query.actor } : {}),
    ...(query.action ? { action: query.action } : {}),
    ...(query.target ? { target_type: query.target } : {}),
    ...(Object.keys(createdAt).length > 0 ? { created_at: createdAt } : {}),
    ...(query.search
      ? {
          OR: [
            { summary: { contains: query.search, mode: 'insensitive' as const } },
            { target_id: { contains: query.search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };

  const [rows, total, actorRows] = await Promise.all([
    prisma.admin_audit_logs.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.admin_audit_logs.count({ where }),
    prisma.admin_audit_logs.findMany({ distinct: ['actor_username'], select: { actor_username: true, actor_name: true } }),
  ]);

  // ตัวเลือกผู้ทำรายการ: บัญชีปัจจุบัน + บัญชีเก่าที่ยังมีประวัติ
  const actors = new Map(getAdminAccounts().map((a) => [a.username, a.name]));
  for (const row of actorRows) {
    if (!actors.has(row.actor_username)) actors.set(row.actor_username, row.actor_name || row.actor_username);
  }

  return {
    total,
    actors: [...actors].map(([username, name]) => ({ username, name })),
    logs: rows.map((row) => ({
      id: row.id.toString(),
      actorUsername: row.actor_username,
      actorName: row.actor_name || row.actor_username,
      sessionId: row.session_id,
      action: row.action,
      target: row.target_type,
      targetId: row.target_id,
      summary: row.summary,
      detail: row.detail,
      path: row.path,
      method: row.method,
      ipAddress: row.ip_address,
      userAgent: row.user_agent,
      createdAt: row.created_at.toISOString(),
    })),
  };
}
