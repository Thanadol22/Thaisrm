// API แอดมินทุก route ต้องปฏิเสธคำขอที่ไม่ได้ล็อกอิน หรือใช้คุกกี้แอดมินปลอม/หมดอายุ
// รายการ route อ่านจากโฟลเดอร์ app/api/admin ตอนรัน route ใหม่จึงถูกตรวจด้วยโดยไม่ต้องแก้เทสต์
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test, expect } from '@playwright/test';

const ROOT = join(process.cwd(), 'app', 'api', 'admin');
/** route ที่ตั้งใจเปิดให้เรียกได้โดยไม่ล็อกอิน */
const PUBLIC = new Set(['POST /api/admin/auth/login', 'POST /api/admin/auth/logout']);

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === 'route.ts' ? [full] : [];
  });
}

const endpoints = routeFiles(ROOT).flatMap((file) => {
  const path = '/api/admin/' + relative(ROOT, file).split(sep).slice(0, -1).join('/');
  const url = path.replace(/\[[^\]]+\]/g, 'tsrmtest-nonexistent').replace(/\/$/, '');
  const source = readFileSync(file, 'utf8');
  const methods = [...source.matchAll(/export\s+(?:(?:async\s+)?function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
  return methods.map((method) => ({ method, path, url }));
});

test.describe('API แอดมินต้องปฏิเสธคนที่ไม่ใช่แอดมิน', () => {
  test.skip(({ isMobile }) => isMobile, 'API ไม่ขึ้นกับขนาดจอ รันครั้งเดียวพอ');

  test('พบ route แอดมินครบ', () => {
    // 41 ไฟล์ บางไฟล์มีหลาย method และบางไฟล์ประกาศแบบ export const GET = withAdminAudit(...)
    expect(endpoints.length).toBeGreaterThanOrEqual(61);
  });

  // ไม่มีคุกกี้ / คุกกี้รูปแบบผิด / คุกกี้ที่ลายเซ็นไม่ถูก (สร้างจาก payload ที่ดูเหมือนจริง)
  const forgedPayload = Buffer.from(JSON.stringify({ username: 'admin', sessionId: '00000000-0000-4000-8000-000000000000', role: 'admin', issuedAt: Math.floor(Date.now() / 1000), expiresAt: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const cookies = {
    'ไม่มีคุกกี้': undefined,
    'คุกกี้มั่ว': 'tsrm_admin_session=not-a-token',
    'คุกกี้ลายเซ็นปลอม': `tsrm_admin_session=${forgedPayload}.${'a'.repeat(43)}`,
  } as const;

  for (const [label, cookie] of Object.entries(cookies)) {
    test(`${label}: ทุก route ตอบ 401 หรือ 403`, async ({ request }) => {
      test.setTimeout(5 * 60_000);
      const leaks: string[] = [];
      for (const { method, path, url } of endpoints) {
        if (PUBLIC.has(`${method} ${path}`)) continue;
        const res = await request.fetch(url, {
          method,
          headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json', 'x-real-ip': `10.77.${label.length}.1` },
          data: method === 'GET' || method === 'DELETE' ? undefined : {},
          failOnStatusCode: false,
          maxRedirects: 0,
        });
        const status = res.status();
        // auth/me ตอบ 200 ได้เฉพาะเมื่อบอกว่ายังไม่ได้ล็อกอิน
        if (path === '/api/admin/auth/me' && status === 200) {
          const body = await res.json().catch(() => ({}));
          if (body?.authenticated === true || body?.user || body?.username) leaks.push(`${status} ${method} ${path} ${JSON.stringify(body)}`);
          continue;
        }
        if (status !== 401 && status !== 403) leaks.push(`${status} ${method} ${path}`);
      }
      expect(leaks, leaks.join('\n')).toEqual([]);
    });
  }
});
