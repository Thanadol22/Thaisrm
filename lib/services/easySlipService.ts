import { promises as fs } from 'fs';
import path from 'path';

/**
 * ตัวเชื่อมต่อ EasySlip API v2 สำหรับตรวจสลิปโอนเงินกับข้อมูลธนาคาร
 * เอกสาร: https://document.easyslip.com/en/v2/
 * - ใช้ EASYSLIP_API_KEY จาก .env ถ้าไม่ได้ตั้งค่า ระบบถือว่าปิดการตรวจอัตโนมัติ (ส่งให้แอดมินตรวจเองแบบเดิม)
 * - ฟังก์ชันในไฟล์นี้ไม่ throw ออกไป คืนผลเป็น { ok: false, code } เสมอ เพื่อให้ผู้เรียกตกไปทางตรวจเองได้
 */

const BASE_URL = 'https://api.easyslip.com/v2';
const REQUEST_TIMEOUT_MS = 15_000;
// EasySlip รับรูปไม่เกิน 4 MB และรับเฉพาะไฟล์รูป (ไม่รับ PDF)
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

export type EasySlipParty = {
  bank?: { id?: string; name?: string; short?: string };
  account?: {
    name?: { th?: string; en?: string };
    bank?: { type?: string; account?: string };
    proxy?: { type?: string; account?: string };
  };
};

export type EasySlipRawSlip = {
  payload?: string;
  transRef: string;
  date: string;
  amount: { amount: number };
  sender?: EasySlipParty;
  receiver?: EasySlipParty;
};

export type EasySlipVerifyData = {
  remark?: string;
  isDuplicate: boolean;
  matchedAccount?: Record<string, unknown> | null;
  amountInOrder?: number;
  amountInSlip?: number;
  isAmountMatched?: boolean;
  rawSlip: EasySlipRawSlip;
};

export type EasySlipResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; status?: number };

export function isEasySlipConfigured(): boolean {
  return Boolean(process.env.EASYSLIP_API_KEY?.trim());
}

async function callEasySlip<T>(method: 'GET' | 'POST', endpoint: string, body?: unknown): Promise<EasySlipResult<T>> {
  const apiKey = process.env.EASYSLIP_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, code: 'NOT_CONFIGURED', message: 'ยังไม่ได้ตั้งค่า EASYSLIP_API_KEY' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE_URL}${endpoint}`, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });
    const json: any = await res.json().catch(() => null);
    if (res.ok && json?.success) {
      return { ok: true, data: json.data as T };
    }
    return {
      ok: false,
      status: res.status,
      code: String(json?.error?.code || `HTTP_${res.status}`),
      message: String(json?.error?.message || json?.message || res.statusText || 'EasySlip error'),
    };
  } catch (err: any) {
    const aborted = err?.name === 'AbortError';
    return {
      ok: false,
      code: aborted ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: aborted ? `EasySlip ไม่ตอบกลับภายใน ${REQUEST_TIMEOUT_MS / 1000} วินาที` : String(err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** ข้อมูลแอปพลิเคชัน แพ็กเกจ และโควตาคงเหลือ (ไม่กินโควตา) ใช้ทดสอบการเชื่อมต่อ */
export function getEasySlipInfo() {
  return callEasySlip<Record<string, unknown>>('GET', '/info');
}

/**
 * ตรวจสลิปธนาคารจากรูป base64
 * @param options.matchAmount ยอดที่ต้องได้รับ ให้ EasySlip เทียบกับยอดในสลิป
 * @param options.matchAccount เทียบบัญชีผู้รับกับบัญชีที่ลงทะเบียนไว้ในหน้า EasySlip
 * @param options.checkDuplicate ให้ EasySlip แจ้งว่าสลิปนี้เคยถูกตรวจแล้วหรือไม่
 */
export function verifyBankSlipBase64(
  base64: string,
  options: { matchAmount?: number; matchAccount?: boolean; checkDuplicate?: boolean; remark?: string } = {}
) {
  return callEasySlip<EasySlipVerifyData>('POST', '/verify/bank', {
    base64,
    checkDuplicate: options.checkDuplicate ?? true,
    matchAccount: options.matchAccount ?? true,
    ...(typeof options.matchAmount === 'number' ? { matchAmount: options.matchAmount } : {}),
    ...(options.remark ? { remark: options.remark.slice(0, 255) } : {}),
  });
}

/**
 * อ่านรูปสลิปจาก slip_url ที่ระบบเก็บไว้ แล้วแปลงเป็น data URI
 * รับเฉพาะไฟล์ใน Vercel Blob ของเรา หรือไฟล์ใน public/uploads (โหมด dev) เพื่อไม่ให้ดึง URL ภายนอกตามที่ผู้ใช้ส่งมา
 */
export async function loadSlipImageAsBase64(slipUrl: string): Promise<EasySlipResult<string>> {
  const url = String(slipUrl || '').trim();
  const ext = path.extname(url.split('?')[0]).toLowerCase();
  const mime = IMAGE_EXT_MIME[ext];
  if (!mime) {
    return { ok: false, code: 'UNSUPPORTED_FILE', message: 'ตรวจอัตโนมัติได้เฉพาะไฟล์รูป ไม่รองรับ PDF หรือไฟล์ชนิดอื่น' };
  }

  let bytes: Buffer;
  try {
    if (url.startsWith('/uploads/')) {
      const uploadsRoot = path.resolve(process.cwd(), 'public', 'uploads');
      const filePath = path.resolve(process.cwd(), 'public', url.replace(/^\/+/, ''));
      if (!filePath.startsWith(uploadsRoot + path.sep)) {
        return { ok: false, code: 'INVALID_URL', message: 'ที่อยู่ไฟล์สลิปไม่ถูกต้อง' };
      }
      bytes = await fs.readFile(filePath);
    } else {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.public.blob.vercel-storage.com')) {
        return { ok: false, code: 'INVALID_URL', message: 'รับเฉพาะสลิปที่อัปโหลดผ่านระบบ' };
      }
      const res = await fetch(parsed, { cache: 'no-store' });
      if (!res.ok) {
        return { ok: false, code: 'FETCH_FAILED', message: `โหลดรูปสลิปไม่สำเร็จ (${res.status})` };
      }
      bytes = Buffer.from(await res.arrayBuffer());
    }
  } catch (err: any) {
    return { ok: false, code: 'FETCH_FAILED', message: String(err?.message || err) };
  }

  if (bytes.length > MAX_IMAGE_BYTES) {
    return { ok: false, code: 'IMAGE_SIZE_TOO_LARGE', message: 'รูปสลิปใหญ่เกิน 4 MB' };
  }
  return { ok: true, data: `data:${mime};base64,${bytes.toString('base64')}` };
}
