// ไฟล์อันตรายในการอัปโหลด (เก็บในเครื่อง) ข้อมูลสมมติ ไม่ส่งไฟล์เข้า Blob
import { rm } from 'fs/promises';
import path from 'path';
import { afterAll, describe, expect, it } from 'vitest';

const BASE = 'http://localhost:3000';
const ip = `10.81.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const created: string[] = [];
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

async function upload(name: string, content: Buffer, folder = 'slips', type = 'image/png') {
  const fd = new FormData();
  fd.append('file', new File([new Uint8Array(content)], name, { type }));
  fd.append('folder', folder);
  const res = await fetch(`${BASE}/api/upload-local`, { method: 'POST', headers: { 'x-real-ip': ip, 'x-forwarded-for': ip }, body: fd });
  const json = (await res.json()) as Record<string, any>;
  if (json.url) created.push(json.url);
  return { status: res.status, json };
}

afterAll(async () => {
  for (const url of created) await rm(path.join(process.cwd(), 'public', url), { force: true });
});

describe('ไฟล์อันตราย', () => {
  it.each([
    ['page.html', '<html><script>alert(1)</script></html>'],
    ['pic.svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'],
    ['slip.png', 'MZ\x90\x00 this program cannot be run'],
    ['slip.pdf', '<?php system($_GET[0]); ?>'],
    ['empty.png', ''],
  ])('%s ที่เนื้อไฟล์ไม่ใช่รูปหรือ PDF ถูกปฏิเสธ', async (name, content) => {
    expect((await upload(name, Buffer.from(content, 'latin1'))).status).toBe(400);
  });

  it.each(['x.html', 'x.svg', 'x.png.htm', 'x.HTML', 'x.shtml.', '..html', '.htaccess'])(
    'ชื่อ %s ที่ขึ้นต้นด้วยหัวไฟล์รูป ถูกเก็บเป็นนามสกุลตามเนื้อไฟล์',
    async (name) => {
      const r = await upload(name, Buffer.from('GIF89a<script>alert(1)</script>'));
      expect(r.status).toBe(200);
      expect(r.json.url).toMatch(/^\/uploads\/slips\/\d+_[A-Za-z0-9_-]+\.gif$/);
    }
  );

  it('ปลายทางนอกรายการ หลบโฟลเดอร์ และโฟลเดอร์ของแอดมิน ถูกปฏิเสธ', async () => {
    for (const folder of ['../../app', 'programs', 'x', '']) {
      const r = await upload('a.png', PNG, folder);
      if (folder === '') expect(r.json.url).toMatch(/^\/uploads\/slips\//);
      else expect(r.status, folder).toBe(400);
    }
    expect((await upload('../../../app/x.png', PNG)).json.url).toMatch(/^\/uploads\/slips\/\d+_[^/]+\.png$/);
  });

  it('ใหญ่เกิน 10 MB ถูกปฏิเสธ', async () => {
    const r = await upload('big.png', Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]));
    expect([r.status >= 400, r.json.success]).toEqual([true, false]);
  });
});
