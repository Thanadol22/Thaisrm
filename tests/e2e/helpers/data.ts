// ข้อมูลสมมติสำหรับเทสต์เบราว์เซอร์ ห้ามใช้ข้อมูลจริงของบุคคล
import { resolve } from 'node:path';

const THAI_LETTERS = 'กขคงจฉชซญฎฐณดตถทธนบปผพฟภมยรลวศสหฬอฮ';
const EN_LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/** แปลงตัวเลขเป็นตัวอักษร เพื่อให้ชื่อไม่ซ้ำแต่ไม่มีตัวเลขปน */
function encode(n: number, alphabet: string): string {
  let out = '';
  let v = Math.abs(Math.floor(n));
  do {
    out = alphabet[v % alphabet.length] + out;
    v = Math.floor(v / alphabet.length);
  } while (v > 0);
  return out;
}

let counter = 0;

export interface FakePerson {
  nameTh: string;
  nameEn: string;
  email: string;
  mobile: string;
  workplace: string;
}

/** สร้างบุคคลสมมติที่ไม่ซ้ำ อีเมลเป็นโดเมนส่วนตัวเพราะระบบไม่รับอีเมลองค์กร แต่เมลทุกฉบับเข้า sink ในเครื่อง */
export function fakePerson(tag = 'e2e'): FakePerson {
  counter += 1;
  const seed = Date.now() * 10 + counter;
  const th = encode(seed % 1_000_000_007, THAI_LETTERS);
  const en = encode(seed % 1_000_000_007, EN_LETTERS);
  const mobile = `08${String(seed).slice(-8)}`;
  return {
    nameTh: `ทดสอบ ระบบ${th}`,
    nameEn: `Tsrmtest ${en.charAt(0).toUpperCase()}${en.slice(1)}`,
    email: `tsrmtest.${tag}.${en}@gmail.com`,
    mobile,
    workplace: 'โรงพยาบาลทดสอบระบบ',
  };
}

export const FIXTURES = {
  photo: resolve('tests/e2e/fixtures/tsrmtest-photo.png'),
  docPng: resolve('tests/e2e/fixtures/tsrmtest-doc.png'),
  docPdf: resolve('tests/e2e/fixtures/tsrmtest-doc.pdf'),
  slip: resolve('tests/e2e/fixtures/tsrmtest-slip.png'),
};
