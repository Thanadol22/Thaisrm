'use client';

import React, { useMemo, useState } from 'react';
import { CreditCard, FileText, Receipt } from 'lucide-react';
import { BrandButton } from '@/components/ui/brand';
import { BillReceiptBadge, BillStatusBadge } from '@/components/account/BillBadges';
import { useLanguage } from '@/context/LanguageContext';
import {
  Card,
  EmptyNote,
  FilterBar,
  FilterField,
  Pagination,
  PersonName,
  Select,
  baht,
  compareEnglishName,
  compareThaiName,
  formatThaiDate,
  usePagedList,
} from '@/components/account/accountUi';
import { meetingsOf, type SponsorBill, type SponsorBillAttendee, type SponsorInfo, type SponsorTab } from '@/components/account/sponsorTypes';

/** ยอดที่ชำระครบแล้ว (อนุมัติแล้วหรือไม่มีค่าใช้จ่าย) */
const isSettled = (b: SponsorBill) => b.billStatus === 'paid' || b.billStatus === 'free';

/** ลำดับรายชื่อในบิล: ตามที่ส่ง (ค่าเริ่มต้น) หรือตามชื่อ เลขลำดับในบิลคงเดิม */
const ATTENDEE_ORDERS = {
  seq: { label: 'ตามลำดับที่ส่งรายชื่อ', compare: (a: SponsorBillAttendee, b: SponsorBillAttendee) => a.seq - b.seq },
  name_en: { label: 'ชื่ออังกฤษ A ถึง Z', compare: compareEnglishName },
  name_th: { label: 'ชื่อไทย ก ถึง ฮ', compare: compareThaiName },
} as const;
type AttendeeOrder = keyof typeof ATTENDEE_ORDERS;

function AttendeeTable({ bill, showRound, order }: { bill: SponsorBill; showRound?: number; order: AttendeeOrder }) {
  const attendees = [...bill.attendees].sort(ATTENDEE_ORDERS[order].compare);
  return (
    <>
      {/* มือถือ: เรียงเป็นรายการ เพื่อให้เห็นราคาครบโดยไม่ต้องเลื่อนตารางด้านข้าง */}
      <ul className="sm:hidden divide-y divide-slate-100 border-y border-slate-200 text-sm">
        {attendees.map((a) => (
          <li key={a.key} className="py-3 space-y-1.5">
            <div className="flex items-start gap-2">
              <span className="text-slate-500 tabular-nums shrink-0">{showRound ? `${showRound}.${a.seq}` : a.seq}.</span>
              <div className="min-w-0 space-y-0.5">
                <PersonName name={a.name} nameEn={a.nameEn} size="sm" />
                {a.memberNo && <div className="text-xs text-slate-500">เลขสมาชิก {a.memberNo}</div>}
                {a.pricingReason && <div className="text-xs text-amber-700">{a.pricingReason}</div>}
                <div className="text-slate-700 break-words">{a.programs || 'การประชุมหลัก'}</div>
              </div>
            </div>
            <dl className="grid grid-cols-3 gap-2 pl-6 text-xs">
              <div>
                <dt className="text-slate-500">ราคา</dt>
                <dd className="text-sm tabular-nums">{a.originalPrice.toLocaleString('th-TH')}</dd>
              </div>
              <div>
                <dt className="text-slate-500">ส่วนลด</dt>
                <dd className="text-sm tabular-nums text-rose-700">{a.discount ? `-${a.discount.toLocaleString('th-TH')}` : '-'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">สุทธิ</dt>
                <dd className="text-sm tabular-nums font-semibold">{a.netPrice.toLocaleString('th-TH')}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-sm min-w-[560px]">
          <thead>
            <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
              <th className="py-2 pr-2 w-10">ลำดับ</th>
              <th className="py-2 pr-2">ชื่อ-นามสกุล</th>
              <th className="py-2 pr-2">หลักสูตร</th>
              <th className="py-2 pr-2 text-right">ราคา</th>
              <th className="py-2 pr-2 text-right">ส่วนลด</th>
              <th className="py-2 text-right">สุทธิ</th>
            </tr>
          </thead>
          <tbody>
            {attendees.map((a) => (
              <tr key={a.key} className="border-b border-slate-100 align-top">
                <td className="py-2 pr-2 text-slate-500">{showRound ? `${showRound}.${a.seq}` : a.seq}</td>
                <td className="py-2 pr-2">
                  <PersonName name={a.name} nameEn={a.nameEn} size="sm" />
                  {a.memberNo && <div className="text-xs text-slate-500">เลขสมาชิก {a.memberNo}</div>}
                  {a.pricingReason && <div className="text-xs text-amber-700">{a.pricingReason}</div>}
                </td>
                <td className="py-2 pr-2 text-slate-700">{a.programs || 'การประชุมหลัก'}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{a.originalPrice.toLocaleString('th-TH')}</td>
                <td className="py-2 pr-2 text-right tabular-nums text-rose-700">{a.discount ? `-${a.discount.toLocaleString('th-TH')}` : '-'}</td>
                <td className="py-2 text-right tabular-nums font-semibold">{a.netPrice.toLocaleString('th-TH')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function BillHeader({ sponsor, meetingName, title, sub }: { sponsor: SponsorInfo; meetingName: string; title: string; sub: string }) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-3 border-b border-slate-200">
      <div>
        <div className="text-xs font-semibold text-slate-500">{t.associationName}</div>
        <div className="text-lg font-black text-slate-900">{title}</div>
        <div className="text-sm text-slate-700">{meetingName}</div>
      </div>
      <div className="sm:text-right text-sm">
        <div className="font-bold text-slate-900">{sponsor.name}</div>
        <div className="text-slate-600">{sub}</div>
      </div>
    </div>
  );
}

function StatusChip({ bill }: { bill: SponsorBill }) {
  return <BillStatusBadge status={bill.billStatus} label={bill.billStatusLabel} />;
}

/** ขั้นต่อไปของบิล: สถานะใบเสร็จ และปุ่มไปแท็บแนบสลิป/ขอใบเสร็จ ของบิลใบเดียวกัน */
function BillNextSteps({ bill, onNavigate }: { bill: SponsorBill; onNavigate: (tab: SponsorTab) => void }) {
  const showReceipt = bill.receipt !== 'not_applicable';
  if (!showReceipt && !bill.canAttachSlip) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
      {showReceipt && (
        <span className="inline-flex items-center gap-2 text-sm">
          <span className="font-semibold text-brand-600">ใบเสร็จ</span>
          <BillReceiptBadge status={bill.receipt} label={bill.receiptLabel} />
        </span>
      )}
      <span className="ml-auto flex flex-wrap gap-2">
        {bill.canAttachSlip && (
          <BrandButton variant="cta" size="sm" icon={CreditCard} onClick={() => onNavigate('payment')}>
            แนบสลิปชำระเงิน
          </BrandButton>
        )}
        {bill.canRequestReceipt && (
          <BrandButton variant="secondary" size="sm" icon={FileText} onClick={() => onNavigate('receipts')}>
            ขอใบเสร็จ
          </BrandButton>
        )}
      </span>
    </div>
  );
}

/**
 * บิลของบริษัท
 * - แยกรายรอบ: บิลของการส่งรายชื่อแต่ละรอบ
 * - รวมทุกรอบ: รวมทุกบิลของการประชุมที่เลือกเป็นบิลเดียว (ไม่นับบิลที่ถูกส่งกลับ)
 * ดูยอดได้อย่างเดียว ไม่มีการพิมพ์ (เอกสารที่ออกให้บริษัทคือใบเสร็จจากสมาคม)
 */
export function SponsorBills({ bills, sponsor, onNavigate }: { bills: SponsorBill[]; sponsor: SponsorInfo; onNavigate: (tab: SponsorTab) => void }) {
  const meetings = useMemo(() => meetingsOf(bills), [bills]);
  const [meetingId, setMeetingId] = useState(meetings[0]?.id || '');
  const [mode, setMode] = useState<'separate' | 'combined'>('separate');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [attendeeOrder, setAttendeeOrder] = useState<AttendeeOrder>('seq');

  const meetingBills = useMemo(
    () => bills.filter((b) => b.meetingId === meetingId).sort((a, b) => new Date(a.billDate).getTime() - new Date(b.billDate).getTime()),
    [bills, meetingId]
  );
  // เลขรอบมาจากระบบกลาง (ตรงกับแท็บแนบสลิปและขอใบเสร็จ) คงเดิมแม้กรองสถานะ
  const roundOf = (bill: SponsorBill) => bill.round || meetingBills.indexOf(bill) + 1;

  // ตัวเลือกสถานะเฉพาะที่มีในการประชุมนี้ พร้อมจำนวนบิล
  const statusOptions = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const b of meetingBills) {
      const cur = map.get(b.billStatus);
      map.set(b.billStatus, { label: cur?.label || b.billStatusLabel, count: (cur?.count || 0) + 1 });
    }
    return [...map].map(([key, v]) => ({ key, ...v }));
  }, [meetingBills]);
  const activeStatus = statusOptions.some((o) => o.key === statusFilter) ? statusFilter : 'all';

  const visibleBills = meetingBills.filter((b) => activeStatus === 'all' || b.billStatus === activeStatus);
  // รวมทุกรอบ: ไม่นับบิลที่ถูกส่งกลับ เว้นแต่เลือกดูสถานะนั้นโดยตรง
  const activeBills = activeStatus === 'all' ? visibleBills.filter((b) => b.billStatus !== 'rejected') : visibleBills;
  const meetingName = meetings.find((m) => m.id === meetingId)?.name || '';
  const total = activeBills.reduce((s, b) => s + b.billAmount, 0);
  const settled = activeBills.filter(isSettled).reduce((s, b) => s + b.billAmount, 0);

  // ทั้งแยกรายรอบและบิลรวมเรียงตามที่เลือก ค่าเริ่มต้นรอบล่าสุดก่อน (ไม่ต้องเลื่อนหารอบใหม่)
  const ordered = (list: SponsorBill[]) => (sort === 'newest' ? [...list].reverse() : list);
  const resetKey = JSON.stringify([meetingId, activeStatus, sort, mode]);
  const { anchorRef: separateListRef, ...separatePager } = usePagedList(ordered(visibleBills), { pageSize: 5, resetKey });
  const { anchorRef: combinedListRef, ...combinedPager } = usePagedList(ordered(activeBills), { pageSize: 5, resetKey });

  if (bills.length === 0) {
    return (
      <Card title="บิล" icon={Receipt}>
        <EmptyNote>บริษัทยังไม่มีบิล</EmptyNote>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card title="บิล" icon={Receipt}>
        <div className="space-y-3">
          <div className="inline-flex w-full sm:w-auto rounded-xl border border-slate-300 p-1 bg-slate-50" role="tablist" aria-label="รูปแบบบิล">
            {(
              [
                ['separate', 'แยกรายรอบ'],
                ['combined', 'รวมทุกรอบ'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mode === key}
                onClick={() => setMode(key)}
                className={`flex-1 sm:flex-none min-h-[42px] px-4 rounded-lg text-sm font-bold cursor-pointer transition ${mode === key ? 'bg-brand-600 text-white shadow' : 'text-slate-600 hover:bg-white'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <FilterBar
            resultText={`${mode === 'separate' ? visibleBills.length : activeBills.length} บิลในการประชุมนี้`}
            onReset={activeStatus !== 'all' || sort !== 'newest' || attendeeOrder !== 'seq' ? () => {
              setStatusFilter('all');
              setSort('newest');
              setAttendeeOrder('seq');
            } : undefined}
            activeCount={(activeStatus !== 'all' ? 1 : 0) + (sort !== 'newest' ? 1 : 0) + (attendeeOrder !== 'seq' ? 1 : 0)}
            pinned={
              <FilterField label="การประชุม">
                <Select value={meetingId} onChange={(e) => setMeetingId(e.target.value)}>
                  {meetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </FilterField>
            }
          >
            <FilterField label="สถานะบิล">
              <Select value={activeStatus} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">ทุกสถานะ ({meetingBills.length})</option>
                {statusOptions.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label} ({o.count})
                  </option>
                ))}
              </Select>
            </FilterField>
            <FilterField label="เรียงรอบ">
              <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                <option value="newest">รอบล่าสุดก่อน</option>
                <option value="oldest">รอบแรกก่อน</option>
              </Select>
            </FilterField>
            <FilterField label="เรียงรายชื่อในบิล">
              <Select value={attendeeOrder} onChange={(e) => setAttendeeOrder(e.target.value as AttendeeOrder)}>
                {Object.entries(ATTENDEE_ORDERS).map(([key, o]) => (
                  <option key={key} value={key}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </FilterField>
          </FilterBar>
        </div>
      </Card>

      {mode === 'separate' && visibleBills.length === 0 && (
        <Card>
          <EmptyNote>ไม่มีบิลในสถานะนี้</EmptyNote>
        </Card>
      )}

      {mode === 'separate' && visibleBills.length > 0 && (
        <div ref={separateListRef} className="space-y-4 scroll-mt-24">
          {separatePager.pageItems.map((bill) => (
            <Card key={bill.billNo}>
              <div className="space-y-3">
                <BillHeader
                  sponsor={sponsor}
                  meetingName={meetingName}
                  title={`บิลรอบที่ ${roundOf(bill)}`}
                  sub={`เลขที่ ${bill.billNo} วันที่ ${formatThaiDate(bill.billDate)}`}
                />
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <StatusChip bill={bill} />
                  <span className="text-slate-600">{bill.billType}</span>
                  {bill.couponCode && <span className="text-slate-600">คูปอง {bill.couponCode}</span>}
                  <span className="ml-auto text-base font-black text-slate-900">
                    ยอดรวม {baht(bill.billAmount)} <span className="text-sm font-semibold text-slate-500">({bill.attendees.length} คน)</span>
                  </span>
                </div>
                <BillNextSteps bill={bill} onNavigate={onNavigate} />
                <AttendeeTable bill={bill} order={attendeeOrder} />
              </div>
            </Card>
          ))}
          <Pagination {...separatePager} itemLabel="บิล" pageSizeOptions={[5, 10, 20]} />
        </div>
      )}

      {mode === 'combined' && (
        <Card>
          <div className="space-y-4">
            <BillHeader
              sponsor={sponsor}
              meetingName={meetingName}
              title="บิลรวมทุกรอบ"
              sub={`${activeBills.length} รอบ ${activeBills.reduce((s, b) => s + b.attendees.length, 0)} คน`}
            />
            {/* ยอดสรุปอยู่บนสุด ไม่ต้องเลื่อนลงไปท้ายรายการ */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-xs font-semibold text-slate-500">ยอดรวมทั้งหมด</div>
                <div className="text-lg font-black text-slate-900">{baht(total)}</div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="text-xs font-semibold text-emerald-700">ชำระแล้ว</div>
                <div className="text-lg font-black text-emerald-800">{baht(settled)}</div>
              </div>
              <div className="rounded-xl border border-orange-200 bg-orange-50 p-3">
                <div className="text-xs font-semibold text-orange-700">รอชำระหรือรอตรวจสอบ</div>
                <div className="text-lg font-black text-orange-800">{baht(total - settled)}</div>
              </div>
            </div>
            {visibleBills.length > activeBills.length && (
              <p className="text-xs text-slate-500">ไม่รวมบิลที่ไม่อนุมัติ {visibleBills.length - activeBills.length} รายการ</p>
            )}
            {activeBills.length === 0 ? (
              <EmptyNote>{activeStatus === 'all' ? 'ไม่มีบิลในการประชุมนี้' : 'ไม่มีบิลในสถานะนี้'}</EmptyNote>
            ) : (
              <div ref={combinedListRef} className="space-y-4 scroll-mt-24">
                {combinedPager.pageItems.map((bill) => (
                  <div key={bill.billNo} className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-bold text-slate-900">รอบที่ {roundOf(bill)}</span>
                      <span className="text-slate-600">
                        {formatThaiDate(bill.billDate)} เลขที่ {bill.billNo}
                      </span>
                      <StatusChip bill={bill} />
                      <BillReceiptBadge status={bill.receipt} label={bill.receiptLabel} />
                      <span className="ml-auto font-bold text-slate-800">
                        รวมรอบที่ {roundOf(bill)} {baht(bill.billAmount)}
                      </span>
                    </div>
                    <AttendeeTable bill={bill} showRound={roundOf(bill)} order={attendeeOrder} />
                  </div>
                ))}
                <Pagination {...combinedPager} itemLabel="รอบ" pageSizeOptions={[5, 10, 20]} />
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
