import { describe, expect, it } from 'vitest';
import { MEMBER_NO_MAX_LENGTH, memberNameMatches } from '@/lib/memberRules';
import { thaiDateTextToEnglish } from '@/lib/thaiDateText';
import { bankDisplayLabel } from '@/lib/revenueStatus';
import { applyCouponToAttendee, createCouponPool } from '@/lib/registrationRules';
import { couponDiscountError } from '@/lib/validators/couponDiscount';
import { dateOfDayKey, eventActivitiesError, formatSelectedDays, getEventDayChoices, withCurrentDates } from '@/lib/eventDays';
import { getMeetingProgramsAndDates } from '@/lib/services/dailyCheckinService';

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

describe('คูปองลดเป็นจำนวนเงิน', () => {
  const member = { isActiveMember: true };
  it('หักเฉพาะค่าการประชุมหลัก ไม่หักค่าเวิร์กช็อป', () => {
    const pool = createCouponPool('fixed', { fixedValue: 5000 });
    const r = applyCouponToAttendee(pool, [{ main: true, price: 4000 }, { main: false, price: 3500 }], member);
    expect(r.itemDiscounts).toEqual([4000, 0]);
    expect(pool.fixedLeft).toBe(1000);
  });
  it('ลงเฉพาะเวิร์กช็อปไม่ได้ส่วนลด และไม่ใช้ยอดส่วนลดของกลุ่ม', () => {
    const pool = createCouponPool('fixed', { fixedValue: 1000 });
    const r = applyCouponToAttendee(pool, [{ main: false, price: 3500 }], member);
    expect(r).toMatchObject({ discount: 0, result: 'none' });
    expect(pool.fixedLeft).toBe(1000);
  });
  it('ยอดส่วนลดใช้ร่วมกันทั้งกลุ่มตามลำดับ', () => {
    const pool = createCouponPool('fixed', { fixedValue: 1000 });
    expect(applyCouponToAttendee(pool, [{ main: true, price: 4000 }], member).discount).toBe(1000);
    expect(applyCouponToAttendee(pool, [{ main: true, price: 4000 }], member).discount).toBe(0);
  });
  it('บุคคลทั่วไปไม่ได้ส่วนลด', () => {
    const pool = createCouponPool('fixed', { fixedValue: 1000 });
    expect(applyCouponToAttendee(pool, [{ main: true, price: 5000 }], { isActiveMember: false }).result).toBe('not_eligible');
  });
  it('ยอดส่วนลดเหลือแต่สิทธิ์หมด: คนถัดไปไม่ได้ส่วนลด', () => {
    const pool = createCouponPool('fixed', { fixedValue: 5000, freeSeats: 1 });
    expect(applyCouponToAttendee(pool, [{ main: true, price: 4000 }], member).discount).toBe(4000);
    expect(applyCouponToAttendee(pool, [{ main: true, price: 4000 }], member)).toMatchObject({ discount: 0, result: 'quota_exceeded' });
  });
  it('ไม่มีชนิดเปอร์เซ็นต์', () => expect(createCouponPool('percentage', { fixedValue: 10 }).kind).toBeNull());
});

describe('stripSeatUsage', () => {
  it('ตัดค่าที่นั่งที่คำนวณไว้ ไม่ให้ค้างในฐานเมื่อบันทึกการประชุม', async () => {
    const { stripSeatUsage } = await import('@/lib/services/activitySeatService');
    const saved = stripSeatUsage([
      { id: 'main', type: 'main', maxSeats: 0 },
      { id: 'ws', type: 'workshop', maxSeats: 20, usedSeats: 20, remainingSeats: 0 },
    ]);
    expect(saved).toEqual([
      { id: 'main', type: 'main', maxSeats: 0 },
      { id: 'ws', type: 'workshop', maxSeats: 20 },
    ]);
  });
  it('ค่าที่ไม่ใช่รายการคืนตามเดิม', async () => {
    const { stripSeatUsage } = await import('@/lib/services/activitySeatService');
    expect(stripSeatUsage(null)).toBeNull();
    expect(stripSeatUsage({ a: 1 })).toEqual({ a: 1 });
  });
});

describe('describeGroupPerson: สมัครสมาชิกแบบกลุ่ม', () => {
  it('ไม่มีราคารายคน แบ่งยอดบิลเท่ากัน เศษไว้ที่คนแรก รวมเท่ายอดบิล', async () => {
    const { describeGroupPerson } = await import('@/lib/services/sponsorRegistrationService');
    const people = [{ nameTh: 'ก' }, { nameTh: 'ข' }, { nameTh: 'ค' }];
    const nets = people.map((att, index) =>
      describeGroupPerson(att, { meetingActs: [], isMembership: true, couponCode: null, bill: { amount: 3001, count: 3, index } }).netPrice
    );
    expect(nets).toEqual([1001, 1000, 1000]);
  });
  it('มีราคารายคนอยู่แล้ว ใช้ราคานั้น', async () => {
    const { describeGroupPerson } = await import('@/lib/services/sponsorRegistrationService');
    const p = describeGroupPerson({ nameTh: 'ก', price: 500 }, { meetingActs: [], isMembership: true, couponCode: null, bill: { amount: 3000, count: 3, index: 0 } });
    expect(p.netPrice).toBe(500);
  });
});

describe('parseProgramImageInput: วันที่', () => {
  const base = { kind: 'main', imageUrl: 'https://example.test/tsrmtest-photo.png' };
  it('วันที่ไม่มีจริงถูกปฏิเสธ ไม่เลื่อนไปเดือนถัดไป', async () => {
    const { parseProgramImageInput } = await import('@/lib/services/programImageService');
    expect(parseProgramImageInput({ ...base, programDate: '2026-02-30' }).error).toBeTruthy();
    expect(parseProgramImageInput({ ...base, programDate: '2026-03-01', programEndDate: '2026-04-31' }).error).toBeTruthy();
  });
  it('วันที่ถูกต้องผ่าน', async () => {
    const { parseProgramImageInput } = await import('@/lib/services/programImageService');
    expect(parseProgramImageInput({ ...base, programDate: '2028-02-29', programEndDate: '2028-03-01' }).data?.programEndDate).toBe('2028-03-01');
  });
});

describe('couponDiscountError (B45)', () => {
  it.each([0, -500, 'abc', '', null, undefined, 10.5])('ลดเป็นเงินค่า %s ถูกปฏิเสธ', (value) =>
    expect(couponDiscountError({ discountType: 'fixed', discountValue: value })).toBeTruthy());
  it('ลดเป็นเงินมากกว่า 0 และแบบฟรีผ่าน', () => {
    expect(couponDiscountError({ discountType: 'fixed', discountValue: 1000, maxUses: 2 })).toBeNull();
    expect(couponDiscountError({ discountType: 'free', discountValue: 0 })).toBeNull();
  });
  it.each([0, -1, 'x', 1.5])('จำนวนสิทธิ์ %s ถูกปฏิเสธ', (uses) =>
    expect(couponDiscountError({ discountType: 'free', discountValue: 0, maxUses: uses })).toBeTruthy());
});

describe('วันของงานประชุม (B55)', () => {
  it('งานเดือนเดียวได้รหัสและวันที่เหมือนเดิม', () => {
    expect(getEventDayChoices('23 - 26 มีนาคม 2570').map((c) => c.id)).toEqual(['all', 'd-23', 'd-24', 'd-25', 'd-26']);
    expect(getEventDayChoices('25-28 ก.ย. 2569')[1]).toMatchObject({ value: '25 ก.ย. 2569', dayNum: 25, monthYear: 'ก.ย. 2569' });
    expect(dateOfDayKey('d-24', '2027-03-23', '2027-03-26')).toBe('2027-03-24');
    expect(getEventDayChoices('25 ก.ย. 2569')).toEqual([{ id: 'd-25', label: 'วันที่ 25', value: '25 ก.ย. 2569', dayNum: 25, monthYear: 'ก.ย. 2569' }]);
  });
  it('งานคร่อมเดือนเลือกได้ทุกวัน และรหัสเป็นเลขวันที่จริง', () => {
    const choices = getEventDayChoices('30 มี.ค. - 2 เม.ย. 2570');
    expect(choices.map((c) => c.id)).toEqual(['all', 'd-30', 'd-31', 'd-1', 'd-2']);
    expect(choices[3].value).toBe('1 เมษายน 2570');
    expect(dateOfDayKey('d-1', '2027-03-30', '2027-04-02')).toBe('2027-04-01');
    expect(dateOfDayKey('d-31', '2027-03-30', '2027-04-02')).toBe('2027-03-31');
  });
  it('งานคร่อมปี', () => {
    expect(getEventDayChoices('30 ธันวาคม 2569 - 1 มกราคม 2570').map((c) => c.value).slice(1)).toEqual(['30 ธันวาคม 2569', '31 ธันวาคม 2569', '1 มกราคม 2570']);
    expect(getEventDayChoices('30 ธ.ค. - 1 ม.ค. 2570').map((c) => c.id)).toEqual(['all', 'd-30', 'd-31', 'd-1']);
  });
  it('บัตรของงานคร่อมเดือนออกตรงวัน และไม่มีวันเกินมา', () => {
    const days = getMeetingProgramsAndDates({
      meeting_id: 'x', meeting_name: 'x', meeting_date: '2027-03-30T00:00:00Z', start_date: '2027-03-30T00:00:00Z', end_date: '2027-04-02T00:00:00Z',
      activities: [{ id: 'm', name: 'main', type: 'main', selectedDays: ['d-30', 'd-31', 'd-1', 'd-2'] }],
    }).map((p) => p.date);
    expect(days).toEqual(['2027-03-30', '2027-03-31', '2027-04-01', '2027-04-02']);
  });
  it('หลักสูตรไม่มีชื่อ ไม่มีวัน หรือวันอยู่นอกช่วง บันทึกไม่ได้ (B56)', () => {
    const range = '29 พฤศจิกายน - 2 ธันวาคม 2569';
    expect(eventActivitiesError([{ name: ' ', date: '', selectedDays: ['d-29'] }], range)).toContain('ชื่อหลักสูตร');
    expect(eventActivitiesError([{ name: 'Main', date: '', selectedDays: [] }], range)).toContain('เลือกวันที่จัด');
    expect(eventActivitiesError([{ name: 'Main', date: 'x', selectedDays: ['d-15'] }], range)).toContain('ไม่อยู่ในช่วง');
    expect(eventActivitiesError([{ name: 'Main', date: 'x', selectedDays: ['d-30', 'd-1'] }], range)).toBeNull();
    expect(eventActivitiesError([{ name: 'งานเก่า', date: '15 ตุลาคม 2568', selectedDays: [] }], '')).toBeNull();
  });
  it('ข้อความวันจัดตามช่วงวันล่าสุด', () => {
    expect(formatSelectedDays(['d-24', 'd-25'], '23 - 26 มีนาคม 2570')).toBe('วันที่ 24, 25 มีนาคม 2570');
    expect(formatSelectedDays(['d-30', 'd-1'], '29 พฤศจิกายน - 2 ธันวาคม 2569')).toBe('30 พฤศจิกายน 2569, 1 ธันวาคม 2569');
    expect(formatSelectedDays(['d-23', 'd-24', 'd-25', 'd-26'], '23 - 26 มีนาคม 2570')).toBe('23 - 26 มีนาคม 2570');
    expect(withCurrentDates([{ date: 'วันที่ 24 มีนาคม 2570', selectedDays: ['d-24'] }], '23 - 26 เมษายน 2570')[0].date).toBe('วันที่ 24 เมษายน 2570');
    expect(withCurrentDates([{ date: '15 ตุลาคม 2568', selectedDays: [] }], '')[0].date).toBe('15 ตุลาคม 2568');
  });
});
