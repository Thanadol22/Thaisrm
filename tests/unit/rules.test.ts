import { describe, expect, it } from 'vitest';
import { MEMBER_NO_MAX_LENGTH, memberNameMatches } from '@/lib/memberRules';
import { thaiDateTextToEnglish } from '@/lib/thaiDateText';
import { bankDisplayLabel } from '@/lib/revenueStatus';

describe('memberNameMatches (กฎข้อ 10)', () => {
  const member = { fullNameTh: 'สมชาย  ใจดี', fullNameEn: 'Somchai Jaidee' };
  it('ตรงเมื่อชื่อไทยตรง แม้เว้นวรรคต่างกัน', () => expect(memberNameMatches({ nameTh: ' สมชาย ใจดี ' }, member)).toBe(true));
  it('ตรงเมื่อชื่ออังกฤษตรง ไม่สนตัวพิมพ์', () => expect(memberNameMatches({ nameEn: 'somchai JAIDEE' }, member)).toBe(true));
  it('ไม่ตรงเมื่อเป็นคนละชื่อ', () => expect(memberNameMatches({ nameTh: 'สมหญิง ใจดี', nameEn: 'Somying' }, member)).toBe(false));
  it('ช่องว่างไม่นับว่าตรง', () => expect(memberNameMatches({ nameTh: '', nameEn: '' }, { fullNameTh: '', fullNameEn: '' })).toBe(false));
});

describe('thaiDateTextToEnglish', () => {
  it('แปลงวันที่หลักสูตร', () => expect(thaiDateTextToEnglish('วันที่ 24, 25, 26 มีนาคม 2570')).toBe('24, 25, 26 March 2027'));
  it('แปลงช่วงวันที่', () => expect(thaiDateTextToEnglish('23 - 26 มีนาคม 2570')).toBe('23 - 26 March 2027'));
  it('ข้อความอังกฤษคืนค่าเดิม', () => expect(thaiDateTextToEnglish('March 2027')).toBe('March 2027'));
});

describe('อื่น ๆ', () => {
  it('ตัด (Pay Later) จากรายการเก่า', () => expect(bankDisplayLabel('ชำระเงินภายหลัง (Pay Later)')).toBe('ชำระเงินภายหลัง'));
  it('เลขสมาชิกรองรับเกิน 4 หลัก', () => expect(MEMBER_NO_MAX_LENGTH).toBeGreaterThanOrEqual(5));
});
