import prisma from '@/lib/prisma';
import { ReceiptData, ReceiptItemLine, ReceiptPaymentState, GROUP_ATTENDEE_RECEIPT_PREFIX, groupAttendeeReceiptKey } from '@/types/receipt';
import { isUnpaidPayLater } from '@/lib/services/programRevenueService';
import { generateReceiptNo, DEFAULT_RECEIPT_START_SEQ } from '@/lib/receiptNumber';
import { SYSTEM_SETTING_KEYS } from '@/lib/services/settingsService';
import { getPaymentSlipSnapshot } from '@/lib/services/paymentSlipSnapshot';
import { createTableSnapshot } from '@/lib/services/tableSnapshot';
import { sanitizeReceiptRequest } from '@/lib/receiptRequest';
import { parseSlipPayload } from '@/lib/services/registrationAddOnService';
import { DEFAULT_SYSTEM_SETTINGS } from '@/lib/systemSettingsDefaults';
import { isGroupConferenceTicket, isGroupMembershipTicket } from '@/lib/slipKind';

interface DbReceiptRow {
  id: string;
  receipt_no: string;
  receipt_date: string;
  purpose_text: string;
  payer_type: string;
  payer_name: string;
  branch_name: string | null;
  payer_address_line1: string | null;
  payer_address_line2: string | null;
  payer_phone: string | null;
  payer_tax_id: string | null;
  items: any;
  total_amount: number;
  thai_baht_text_override: string | null;
  payer_signer_name: string | null;
  payer_signer_role: string | null;
  payer_signed_date: string | null;
  authorized_signer_name: string;
  authorized_signer_role: string | null;
  authorized_signed_date: string | null;
  prepared_by_name: string;
  prepared_by_role: string | null;
  prepared_by_signed_date: string | null;
  association_name_th: string | null;
  association_name_en: string | null;
  association_address: string | null;
  association_contact: string | null;
  association_tax_id: string | null;
  meeting_id: string | null;
  attendee_id: string | null;
  slip_id: string | null;
  status: string;
  created_at: Date;
  updated_at: Date;
}

function mapRowToReceiptData(row: DbReceiptRow): ReceiptData {
  let items: ReceiptItemLine[] = [];
  if (Array.isArray(row.items)) {
    items = row.items;
  } else if (typeof row.items === 'string') {
    try {
      items = JSON.parse(row.items);
    } catch {
      items = [];
    }
  }

  // Sanitize subDetails to ensure member number is not displayed in receipts
  const sanitizedItems = items.map((item) => ({
    ...item,
    subDetails: (item.subDetails || []).filter((line) => {
      const trimmed = (line || '').trim();
      return !/^รหัสสมาชิก/i.test(trimmed) && !/^Member No/i.test(trimmed);
    }),
  }));

  return {
    id: row.id,
    receiptNo: row.receipt_no,
    receiptDate: row.receipt_date,
    purposeText: row.purpose_text,
    payerType: (row.payer_type as any) || 'individual',
    payerName: row.payer_name,
    branchName: row.branch_name || undefined,
    payerAddressLine1: row.payer_address_line1 || '',
    payerAddressLine2: row.payer_address_line2 || '',
    payerPhone: row.payer_phone || undefined,
    payerTaxId: row.payer_tax_id || undefined,
    items: sanitizedItems,
    totalAmount: Number(row.total_amount) || 0,
    thaiBahtTextOverride: row.thai_baht_text_override || undefined,
    payerSignerName: row.payer_signer_name || undefined,
    payerSignerRole: row.payer_signer_role || 'ผู้จ่ายเงิน',
    payerSignedDate: row.payer_signed_date || undefined,
    authorizedSignerName: row.authorized_signer_name,
    authorizedSignerRole: row.authorized_signer_role || undefined,
    authorizedSignedDate: row.authorized_signed_date || undefined,
    preparedByName: row.prepared_by_name,
    preparedByRole: row.prepared_by_role || DEFAULT_SYSTEM_SETTINGS.receipt_prepared_role,
    preparedBySignedDate: row.prepared_by_signed_date || undefined,
    associationNameTh: row.association_name_th || undefined,
    associationNameEn: row.association_name_en || undefined,
    associationAddress: row.association_address || undefined,
    associationContact: row.association_contact || undefined,
    associationTaxId: row.association_tax_id || undefined,
    meetingId: row.meeting_id || undefined,
    attendeeId: row.attendee_id || undefined,
    slipId: row.slip_id || undefined,
    createdAt: row.created_at ? new Date(row.created_at).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
    status: (row.status as any) || 'issued',
    isGroupAttendee: isGroupAttendeeRow(row),
  };
}

/** ตาราง receipts ทั้งตารางจากแคชที่ตรวจการเปลี่ยนแปลงแล้ว (หน้าใบเสร็จอ่านทั้งตารางทุกครั้งที่เปิด) */
const getReceiptSnapshot = createTableSnapshot<DbReceiptRow>('receipts', () =>
  prisma.$queryRawUnsafe<DbReceiptRow[]>(`SELECT * FROM receipts`)
);

const byReceiptCreatedDesc = (a: DbReceiptRow, b: DbReceiptRow) =>
  new Date(b.created_at).getTime() - new Date(a.created_at).getTime();

/** สลิปที่อนุมัติแล้ว พร้อมข้อมูลสมาชิกและการประชุมที่ใช้ออกใบเสร็จ (เรียงเก่าสุดก่อน) */
async function loadApprovedSlipsForReceipts(): Promise<any[]> {
  const slips = (await getPaymentSlipSnapshot())
    .filter((s) => s.status === 'approved')
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
  if (slips.length === 0) return [];
  const memberNos = [...new Set(slips.map((s) => s.member_no).filter((v): v is string => Boolean(v)))];
  const [members, meetings] = await Promise.all([
    memberNos.length > 0
      ? prisma.member.findMany({
          where: { member_no: { in: memberNos } },
          select: { member_no: true, fullNameTh: true, address: true, workplace: true },
        })
      : Promise.resolve([]),
    prisma.meetings.findMany({
      select: { meeting_id: true, meeting_name: true, meeting_date: true, location: true, start_date: true, end_date: true },
    }),
  ]);
  const memberByNo = new Map(members.map((m) => [m.member_no, m]));
  const meetingById = new Map(meetings.map((m) => [m.meeting_id, m]));
  return slips.map((s) => {
    const m = s.member_no ? memberByNo.get(s.member_no) : undefined;
    const mtg = meetingById.get(s.meeting_id);
    return {
      ...s,
      member_full_name_th: m?.fullNameTh ?? null,
      member_address: m?.address ?? null,
      member_workplace: m?.workplace ?? null,
      meeting_name: mtg?.meeting_name ?? null,
      meeting_date: mtg?.meeting_date ?? null,
      meeting_location: mtg?.location ?? null,
      meeting_start_date: mtg?.start_date ?? null,
      meeting_end_date: mtg?.end_date ?? null,
    };
  });
}

function isGroupAttendeeRow(row: { attendee_id: string | null }): boolean {
  return Boolean(row.attendee_id?.startsWith(GROUP_ATTENDEE_RECEIPT_PREFIX));
}

/**
 * Auto-sync approved payment slips into the receipts table so that all approved payments
 * have an associated receipt record with complete relationship.
 * คืนแถวใบเสร็จที่อ่านมาเมื่อไม่มีการแก้ไขใดๆ (ผู้เรียกใช้ต่อได้โดยไม่ต้องอ่านทั้งตารางซ้ำ) หรือ null เมื่อมีการเขียน/ผิดพลาด
 */
export async function syncApprovedSlipsToReceipts(): Promise<DbReceiptRow[] | null> {
  let wrote = false;
  try {
    const [existingReceipts, approvedSlips, dbSettings] = await Promise.all([
      getReceiptSnapshot(),
      loadApprovedSlipsForReceipts(),
      prisma.$queryRawUnsafe<any[]>(`SELECT key, value FROM system_settings WHERE key = ANY($1::text[])`, SYSTEM_SETTING_KEYS),
    ]);

    if (!Array.isArray(approvedSlips) || approvedSlips.length === 0) {
      return existingReceipts;
    }

    const settingsMap: Record<string, string> = {};
    if (Array.isArray(dbSettings)) {
      dbSettings.forEach((s) => {
        settingsMap[s.key] = s.value;
      });
    }

    const existingSlipIds = new Set<string>();
    const existingAttendeeRows = new Map<string, DbReceiptRow>();
    let maxSeq = DEFAULT_RECEIPT_START_SEQ - 1;
    let maxId = 0;

    if (Array.isArray(existingReceipts)) {
      for (const r of existingReceipts) {
        if (isGroupAttendeeRow(r)) existingAttendeeRows.set(r.attendee_id as string, r);
        else if (r.slip_id) existingSlipIds.add(r.slip_id);
        const match = r.receipt_no?.match(/-(\d+)$/);
        if (match) {
          const num = parseInt(match[1], 10);
          if (num > maxSeq) maxSeq = num;
        }
        const numId = parseInt(r.id, 10);
        if (!isNaN(numId) && numId > maxId) maxId = numId;
      }
    }

    const parseActivities = (raw: any) => {
      if (typeof raw !== 'string') return raw;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    };
    const groupPeopleOf = (act: any): any[] => {
      const people = act?.groupPayload?.attendees || act?.groupPayload?.applicants || act?.attendees || act?.applicants;
      return Array.isArray(people) ? people : [];
    };

    // ข้อมูลสมาชิกของผู้ลงทะเบียนในบิลกลุ่ม ใช้เป็นชื่อและที่อยู่บนใบเสร็จรายคน
    const groupMemberNos = new Set<string>();
    for (const slip of approvedSlips) {
      groupPeopleOf(parseActivities(slip.selected_activities)).forEach((p) => {
        if (p?.memberNo) groupMemberNos.add(String(p.memberNo));
      });
    }
    const groupMembers = new Map<string, { full_name_th: string | null; address: string | null; workplace: string | null }>();
    if (groupMemberNos.size > 0) {
      const rows = await prisma.$queryRawUnsafe<any[]>(
        `SELECT member_no, full_name_th, address, workplace FROM members WHERE member_no = ANY($1::text[])`,
        [...groupMemberNos]
      );
      rows.forEach((r) => groupMembers.set(r.member_no, r));
    }

    for (const slip of approvedSlips) {
      const parsedAct: any = parseActivities(slip.selected_activities);

      const isGroup =
        Boolean(parsedAct?.isGroup) ||
        parsedAct?.type === 'membership_group_registration' ||
        parsedAct?.type === 'conference_group_registration' ||
        isGroupConferenceTicket(slip.ticket_code) ||
        isGroupMembershipTicket(slip.ticket_code);

      const isMembership =
        parsedAct?.type === 'membership_registration' ||
        parsedAct?.type === 'membership_group_registration' ||
        parsedAct?.isMembership;

      const groupPayload = parsedAct?.groupPayload || (isGroup && parsedAct?.applicants ? parsedAct : null) || (isGroup && parsedAct?.attendees ? parsedAct : null);

      const companyName = groupPayload?.companyName || slip.guest_workplace || slip.member_workplace || '';
      const payerType: 'company' | 'individual' = (isGroup && companyName) ? 'company' : 'individual';
      const payerName = payerType === 'company'
        ? companyName
        : (slip.member_full_name_th || slip.guest_name || 'ผู้ลงทะเบียน');

      const payerAddressLine1 = payerType === 'company'
        ? (groupPayload?.taxInvoiceAddress || groupPayload?.companyAddress || slip.guest_workplace || '')
        : (slip.member_address || slip.member_workplace || slip.guest_workplace || '');

      // ผู้ลงทะเบียนขอใบเสร็จในนามอื่น: ใช้ชื่อ ที่อยู่ เลขผู้เสียภาษี และเบอร์ที่แจ้งไว้กับใบเสร็จของบิล
      const issueToOther = sanitizeReceiptRequest(parsedAct?.receiptRequest ?? groupPayload?.receiptRequest);
      const otherPayer = issueToOther?.issueTo === 'other' && issueToOther.name ? issueToOther : null;
      const billPayerName = otherPayer ? otherPayer.name : payerName;
      const payerTaxId = otherPayer ? otherPayer.taxId : (groupPayload?.taxId || '');

      let meetingDateStr = '';
      if (slip.meeting_start_date && slip.meeting_end_date) {
        const start = new Date(slip.meeting_start_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
        const end = new Date(slip.meeting_end_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
        meetingDateStr = start === end ? `จัดขึ้นวันที่ ${start}` : `จัดขึ้นวันที่ ${start} - ${end}`;
      } else if (slip.meeting_date) {
        meetingDateStr = `จัดขึ้นวันที่ ${new Date(slip.meeting_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })}`;
      }

      const meetingLocationStr = slip.meeting_location ? `${slip.meeting_location}` : '';

      const subDetails: string[] = [];
      if (isMembership) {
        subDetails.push(settingsMap['association_name_th'] || DEFAULT_SYSTEM_SETTINGS.association_name_th);
        if (payerType === 'company') {
          subDetails.push(companyName || payerName);
        } else {
          subDetails.push(payerName);
        }
      } else {
        if (slip.meeting_name) subDetails.push(slip.meeting_name);
        if (meetingDateStr) subDetails.push(meetingDateStr);
        if (meetingLocationStr) subDetails.push(meetingLocationStr);
        if (payerType === 'company') {
          subDetails.push(companyName || payerName);
        } else {
          subDetails.push(payerName);
        }
      }

      const itemTitle = isMembership
        ? (payerType === 'company' ? 'ค่าสมัครสมาชิกแบบกลุ่ม' : (settingsMap['receipt_tpl2_title'] || DEFAULT_SYSTEM_SETTINGS.receipt_tpl2_title))
        : (payerType === 'company' ? 'ค่าลงทะเบียนประชุมแบบกลุ่ม' : (settingsMap['receipt_tpl1_title'] || DEFAULT_SYSTEM_SETTINGS.receipt_tpl1_title));

      const purposeText = isMembership
        ? (settingsMap['receipt_tpl2_purpose'] || DEFAULT_SYSTEM_SETTINGS.receipt_tpl2_purpose)
        : (settingsMap['receipt_tpl1_purpose'] || DEFAULT_SYSTEM_SETTINGS.receipt_tpl1_purpose);

      if (existingSlipIds.has(slip.slip_id)) {
        const existingRow = existingReceipts.find((r) => r.slip_id === slip.slip_id && !isGroupAttendeeRow(r));
        if (existingRow) {
          let curItems: ReceiptItemLine[] = [];
          if (Array.isArray(existingRow.items)) curItems = existingRow.items;
          else if (typeof existingRow.items === 'string') {
            try { curItems = JSON.parse(existingRow.items); } catch { curItems = []; }
          }
          
          if (curItems.length === 0) {
            // Re-generate item if empty
            const generatedItems = [
              {
                id: `item-${existingRow.id}-1`,
                itemNumber: 1,
                title: itemTitle,
                subDetails: subDetails.filter(Boolean),
                amount: Number(slip.amount) || Number(existingRow.total_amount) || 0,
              },
            ];
            wrote = true;
            await prisma.$executeRawUnsafe(
              `UPDATE receipts SET items = $1::jsonb, payer_name = $2, purpose_text = $3, updated_at = NOW() WHERE id = $4`,
              JSON.stringify(generatedItems),
              billPayerName,
              purposeText,
              existingRow.id
            );
          } else {
            let hasChanges = false;
            const updatedItems = curItems.map((item) => {
              const cleanedSubDetails = (item.subDetails || []).filter((line) => {
                const trimmed = (line || '').trim();
                if (!trimmed) return false;
                if (/^รหัสสมาชิก/i.test(trimmed) || /^Member No/i.test(trimmed)) {
                  hasChanges = true;
                  return false;
                }
                if (payerType === 'company' || isGroup) {
                  if (/^\d+(\.|\))\s*/.test(trimmed) || /^\d+\.?$/.test(trimmed)) {
                    hasChanges = true;
                    return false;
                  }
                }
                return true;
              });
              if ((payerType === 'company' || isGroup) && !cleanedSubDetails.includes(companyName) && !cleanedSubDetails.includes(payerName)) {
                cleanedSubDetails.push(companyName || payerName);
                hasChanges = true;
              }
              return { 
                ...item, 
                title: (payerType === 'company' || isGroup) ? (itemTitle || item.title) : item.title,
                subDetails: cleanedSubDetails.filter(Boolean) 
              };
            });

            // เขียนเฉพาะเมื่อเนื้อหาต่างจากเดิมจริง (เดิมเขียนทับใบเสร็จบริษัท/กลุ่มทุกใบทุกครั้งที่เปิดดู)
            const differs =
              JSON.stringify(updatedItems) !== JSON.stringify(curItems) ||
              existingRow.payer_name !== billPayerName ||
              existingRow.purpose_text !== purposeText;
            if ((hasChanges || payerType === 'company' || isGroup) && differs) {
              wrote = true;
              await prisma.$executeRawUnsafe(
                `UPDATE receipts SET items = $1::jsonb, payer_name = $2, purpose_text = $3, updated_at = NOW() WHERE id = $4`,
                JSON.stringify(updatedItems),
                billPayerName,
                purposeText,
                existingRow.id
              );
            }
          }
        }
      }

      const receiptDate = slip.transfer_date || new Date(slip.created_at || Date.now()).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
      const baseReceipt = {
        receiptDate,
        purposeText,
        payerAddressLine2: '',
        payerSignerRole: 'ผู้จ่ายเงิน',
        authorizedSignerName: settingsMap['receipt_authorized_signer'] || DEFAULT_SYSTEM_SETTINGS.receipt_authorized_signer,
        authorizedSignerRole: settingsMap['receipt_authorized_role'] || DEFAULT_SYSTEM_SETTINGS.receipt_authorized_role,
        preparedByName: settingsMap['receipt_prepared_by'] || DEFAULT_SYSTEM_SETTINGS.receipt_prepared_by,
        preparedByRole: settingsMap['receipt_prepared_role'] || DEFAULT_SYSTEM_SETTINGS.receipt_prepared_role,
        associationNameTh: settingsMap['association_name_th'],
        associationNameEn: settingsMap['association_name_en'],
        associationAddress: settingsMap['association_address'],
        associationContact: settingsMap['association_contact'],
        associationTaxId: settingsMap['association_tax_id'],
        meetingId: slip.meeting_id || undefined,
        slipId: slip.slip_id,
        createdAt: slip.created_at ? new Date(slip.created_at).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
        status: 'issued' as const,
      };

      // บิลฟรีหรือสปอนเซอร์ (ยอด 0) ไม่ออกใบเสร็จของบิล เพื่อไม่ให้เสียเลขที่ใบเสร็จ
      if (!existingSlipIds.has(slip.slip_id) && (Number(slip.amount) || 0) > 0) {
        maxSeq += 1;
        maxId += 1;
        wrote = true;
        const saved = await saveReceipt({
          ...baseReceipt,
          id: String(maxId),
          receiptNo: generateReceiptNo(receiptDate, maxSeq),
          payerType,
          payerName: billPayerName,
          payerAddressLine1: otherPayer ? otherPayer.address : payerAddressLine1,
          payerPhone: (otherPayer ? otherPayer.phone : slip.guest_phone) || undefined,
          payerTaxId: payerTaxId || undefined,
          items: [
            {
              id: `item-${maxId}-1`,
              itemNumber: 1,
              title: itemTitle,
              subDetails: subDetails.filter(Boolean),
              amount: Number(slip.amount) || 0,
            },
          ],
          totalAmount: Number(slip.amount) || 0,
        }, { insertOnly: true });
        if (saved.success) {
          existingSlipIds.add(slip.slip_id);
        } else {
          // ไม่ให้เลขที่ใบเสร็จข้ามเมื่อบันทึกไม่สำเร็จ (เช่น มีการออกใบเสร็จพร้อมกันจากอีกคำขอ)
          maxSeq -= 1;
          maxId -= 1;
          console.error(`Failed to issue receipt for slip ${slip.slip_id}:`, saved.error);
        }
      }

      // บิลกลุ่ม: นอกจากใบเสร็จของบริษัท ออกใบเสร็จรายคนในนามผู้ลงทะเบียนด้วย
      if (!isGroup) continue;
      const people = groupPeopleOf(parsedAct);
      const evenShare = people.length > 0 ? Math.round((Number(slip.amount) || 0) / people.length) : 0;
      const activeKeys = new Set<string>();
      for (const [index, person] of people.entries()) {
        const key = groupAttendeeReceiptKey(slip.slip_id, person, index);
        // ผู้สมัครสมาชิกแบบกลุ่มไม่มีราคารายคน จึงเฉลี่ยจากยอดบิล
        const amount = person?.price != null ? Number(person.price) || 0 : evenShare;
        if (amount <= 0 || activeKeys.has(key)) continue;
        activeKeys.add(key);

        const member = person?.memberNo ? groupMembers.get(String(person.memberNo)) : undefined;
        const personName = member?.full_name_th || person?.nameTh || person?.fullNameTh || person?.fullName || 'ผู้ลงทะเบียน';
        const personDetails = isMembership
          ? [settingsMap['association_name_th'] || DEFAULT_SYSTEM_SETTINGS.association_name_th, personName]
          : [slip.meeting_name, meetingDateStr, meetingLocationStr, personName];
        const title = isMembership
          ? (settingsMap['receipt_tpl2_title'] || DEFAULT_SYSTEM_SETTINGS.receipt_tpl2_title)
          : (settingsMap['receipt_tpl1_title'] || DEFAULT_SYSTEM_SETTINGS.receipt_tpl1_title);
        const address = member?.address || member?.workplace || person?.workplace || '';
        const phone = person?.phone || null;

        const existing = existingAttendeeRows.get(key);
        if (existing) {
          // อัปเดตตามข้อมูลล่าสุดในบิลอัตโนมัติ เลขที่และวันที่ใบเสร็จคงเดิม
          const curItems: any[] = Array.isArray(existing.items) ? existing.items : [];
          const itemId = curItems[0]?.id || `item-${existing.id}-1`;
          const items = [{ id: itemId, itemNumber: 1, title, subDetails: personDetails.filter(Boolean), amount }];
          const unchanged =
            existing.status === 'issued' &&
            existing.payer_name === personName &&
            (existing.payer_address_line1 || '') === address &&
            (existing.payer_phone || null) === phone &&
            existing.purpose_text === purposeText &&
            Number(existing.total_amount) === amount &&
            curItems.length === 1 &&
            curItems[0]?.title === title &&
            Number(curItems[0]?.amount) === amount &&
            (curItems[0]?.subDetails || []).join('\n') === items[0].subDetails.join('\n');
          if (!unchanged) {
            wrote = true;
            await prisma.$executeRawUnsafe(
              `UPDATE receipts SET payer_name = $1, payer_address_line1 = $2, payer_phone = $3, purpose_text = $4, items = $5::jsonb, total_amount = $6, status = 'issued', updated_at = NOW() WHERE id = $7`,
              personName,
              address || null,
              phone,
              purposeText,
              JSON.stringify(items),
              amount,
              existing.id
            );
          }
          continue;
        }

        maxSeq += 1;
        maxId += 1;
        wrote = true;
        const saved = await saveReceipt({
          ...baseReceipt,
          id: String(maxId),
          receiptNo: generateReceiptNo(receiptDate, maxSeq),
          payerType: 'individual',
          payerName: personName,
          payerAddressLine1: address,
          payerPhone: phone || undefined,
          items: [{ id: `item-${maxId}-1`, itemNumber: 1, title, subDetails: personDetails.filter(Boolean), amount }],
          totalAmount: amount,
          attendeeId: key,
        }, { insertOnly: true });
        if (!saved.success) {
          // ไม่ให้เลขที่ใบเสร็จข้ามเมื่อบันทึกไม่สำเร็จ
          maxSeq -= 1;
          maxId -= 1;
          console.error(`Failed to issue group attendee receipt ${key}:`, saved.error);
        }
      }

      // ผู้ที่ถูกนำออกจากบิลหรือยอดกลายเป็น 0 ยกเลิกใบเสร็จรายคน (เก็บเลขที่ไว้ ไม่ลบ)
      for (const [key, row] of existingAttendeeRows) {
        if (row.slip_id !== slip.slip_id || activeKeys.has(key) || row.status === 'cancelled') continue;
        wrote = true;
        await prisma.$executeRawUnsafe(`UPDATE receipts SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, row.id);
      }
    }
    return wrote ? null : existingReceipts;
  } catch (syncErr) {
    console.error('Error syncing approved slips to receipts:', syncErr);
    return null;
  }
}

/**
 * Create or sync receipt for a specific approved slip immediately.
 */
export async function createReceiptForApprovedSlip(slipId: string): Promise<ReceiptData | null> {
  try {
    await syncApprovedSlipsToReceipts();
    const rows = await prisma.$queryRawUnsafe<DbReceiptRow[]>(
      `SELECT * FROM receipts WHERE slip_id = $1 AND (attendee_id IS NULL OR attendee_id NOT LIKE '${GROUP_ATTENDEE_RECEIPT_PREFIX}%') LIMIT 1`,
      slipId
    );
    if (Array.isArray(rows) && rows.length > 0) {
      return mapRowToReceiptData(rows[0]);
    }
    return null;
  } catch (error) {
    console.error(`Error in createReceiptForApprovedSlip (${slipId}):`, error);
    return null;
  }
}

/**
 * Get all receipts from the database, ordered by created_at DESC
 */
export async function getAllReceipts(): Promise<ReceiptData[]> {
  try {
    // Ensure all approved slips have a corresponding receipt
    const unchangedRows = await syncApprovedSlipsToReceipts();

    const rows = (unchangedRows || (await getReceiptSnapshot())).sort(byReceiptCreatedDesc);
    if (!Array.isArray(rows)) return [];
    return withPaymentState(rows.map(mapRowToReceiptData));
  } catch (error) {
    console.error('Error in getAllReceipts:', error);
    return [];
  }
}

/** เติมสถานะการชำระเงินจากบิลที่ผูกไว้ ใช้เกณฑ์ชำระภายหลังเดียวกับหน้าตรวจสอบการชำระเงิน */
async function withPaymentState(receipts: ReceiptData[]): Promise<ReceiptData[]> {
  const slipIds = [...new Set(receipts.map((r) => r.slipId).filter((v): v is string => Boolean(v)))];
  const slipIdSet = new Set(slipIds);
  const slips = slipIds.length ? (await getPaymentSlipSnapshot()).filter((s) => slipIdSet.has(s.slip_id)) : [];
  const bySlipId = new Map(slips.map((s) => [s.slip_id, s]));
  return receipts.map((r) => {
    const s = r.slipId ? bySlipId.get(r.slipId) : undefined;
    if (!s) return { ...r, paymentState: 'none' };
    let paymentState: ReceiptPaymentState = 'rejected';
    if (s.status === 'approved' || s.status === 'pending') {
      paymentState = isUnpaidPayLater(s) ? 'payLater' : s.status === 'approved' ? 'received' : 'review';
    }
    // คำขอใบเสร็จที่ผู้ลงทะเบียนแจ้งไว้ในบิล (ใบเสร็จรายคนในบิลกลุ่มไม่นับ เพราะคำขอเป็นของทั้งบิล)
    const request = r.isGroupAttendee ? null : sanitizeReceiptRequest(parseSlipPayload(s.selected_activities)?.receiptRequest);
    // ใบเสร็จรายคนเป็นส่วนหนึ่งของบิลกลุ่ม ยอดจึงไม่ต้องตรงกับยอดบิล
    return { ...r, paymentState, slipAmount: r.isGroupAttendee ? undefined : s.amount, receiptRequest: request };
  });
}

/**
 * Get a single receipt by ID or Receipt Number
 */
export async function getReceiptById(id: string): Promise<ReceiptData | null> {
  try {
    const rows = await prisma.$queryRawUnsafe<DbReceiptRow[]>(
      `SELECT * FROM receipts WHERE id = $1 OR receipt_no = $1 LIMIT 1`,
      id
    );
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return mapRowToReceiptData(rows[0]);
  } catch (error) {
    console.error(`Error in getReceiptById (${id}):`, error);
    return null;
  }
}

export async function getNextReceiptId(): Promise<string> {
  try {
    const rows = await prisma.$queryRawUnsafe<any[]>(`SELECT id FROM receipts`);
    let maxId = 0;
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const num = parseInt(r.id, 10);
        if (!isNaN(num) && num > maxId) {
          maxId = num;
        }
      }
    }
    return String(maxId + 1);
  } catch {
    return '1';
  }
}

/**
 * Save or update a receipt in the database
 */
export async function saveReceipt(
  receipt: ReceiptData,
  options: { insertOnly?: boolean } = {}
): Promise<{ success: boolean; data?: ReceiptData; error?: string }> {
  try {
    let id = receipt.id;
    if (!id || id.startsWith('REC-')) {
      id = await getNextReceiptId();
    }
    const itemsJson = JSON.stringify(receipt.items || []);
    const totalAmount = Number(receipt.totalAmount) || 0;

    // insertOnly: ใบเสร็จใหม่ (ออกอัตโนมัติ/คัดลอก) ห้ามเขียนทับใบเสร็จเดิมที่บังเอิญได้ id เดียวกันจากคำขอที่ทำพร้อมกัน
    const onConflict = options.insertOnly
      ? 'ON CONFLICT (id) DO NOTHING'
      : 'ON CONFLICT (id) DO UPDATE SET';
    const written = await prisma.$executeRawUnsafe(
      `INSERT INTO receipts (
        id, receipt_no, receipt_date, purpose_text, payer_type, payer_name,
        branch_name, payer_address_line1, payer_address_line2, payer_phone, payer_tax_id,
        items, total_amount, thai_baht_text_override, payer_signer_name, payer_signer_role,
        payer_signed_date, authorized_signer_name, authorized_signer_role, authorized_signed_date,
        prepared_by_name, prepared_by_role, prepared_by_signed_date,
        association_name_th, association_name_en, association_address, association_contact,
        association_tax_id, meeting_id, attendee_id, slip_id, status, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12::jsonb, $13, $14, $15, $16,
        $17, $18, $19, $20,
        $21, $22, $23,
        $24, $25, $26, $27,
        $28, $29, $30, $31, $32, NOW()
      )
      ${onConflict}${options.insertOnly ? '' : `
        receipt_no = EXCLUDED.receipt_no,
        receipt_date = EXCLUDED.receipt_date,
        purpose_text = EXCLUDED.purpose_text,
        payer_type = EXCLUDED.payer_type,
        payer_name = EXCLUDED.payer_name,
        branch_name = EXCLUDED.branch_name,
        payer_address_line1 = EXCLUDED.payer_address_line1,
        payer_address_line2 = EXCLUDED.payer_address_line2,
        payer_phone = EXCLUDED.payer_phone,
        payer_tax_id = EXCLUDED.payer_tax_id,
        items = EXCLUDED.items,
        total_amount = EXCLUDED.total_amount,
        thai_baht_text_override = EXCLUDED.thai_baht_text_override,
        payer_signer_name = EXCLUDED.payer_signer_name,
        payer_signer_role = EXCLUDED.payer_signer_role,
        payer_signed_date = EXCLUDED.payer_signed_date,
        authorized_signer_name = EXCLUDED.authorized_signer_name,
        authorized_signer_role = EXCLUDED.authorized_signer_role,
        authorized_signed_date = EXCLUDED.authorized_signed_date,
        prepared_by_name = EXCLUDED.prepared_by_name,
        prepared_by_role = EXCLUDED.prepared_by_role,
        prepared_by_signed_date = EXCLUDED.prepared_by_signed_date,
        association_name_th = EXCLUDED.association_name_th,
        association_name_en = EXCLUDED.association_name_en,
        association_address = EXCLUDED.association_address,
        association_contact = EXCLUDED.association_contact,
        association_tax_id = EXCLUDED.association_tax_id,
        meeting_id = EXCLUDED.meeting_id,
        attendee_id = EXCLUDED.attendee_id,
        slip_id = EXCLUDED.slip_id,
        status = EXCLUDED.status,
        updated_at = NOW()`}`,
      id,
      receipt.receiptNo,
      receipt.receiptDate,
      receipt.purposeText,
      receipt.payerType || 'individual',
      receipt.payerName,
      receipt.branchName || null,
      receipt.payerAddressLine1 || null,
      receipt.payerAddressLine2 || null,
      receipt.payerPhone || null,
      receipt.payerTaxId || null,
      itemsJson,
      totalAmount,
      receipt.thaiBahtTextOverride || null,
      receipt.payerSignerName || null,
      receipt.payerSignerRole || 'ผู้จ่ายเงิน',
      receipt.payerSignedDate || null,
      receipt.authorizedSignerName,
      receipt.authorizedSignerRole || null,
      receipt.authorizedSignedDate || null,
      receipt.preparedByName,
      receipt.preparedByRole || DEFAULT_SYSTEM_SETTINGS.receipt_prepared_role,
      receipt.preparedBySignedDate || null,
      receipt.associationNameTh || null,
      receipt.associationNameEn || null,
      receipt.associationAddress || null,
      receipt.associationContact || null,
      receipt.associationTaxId || null,
      receipt.meetingId || null,
      receipt.attendeeId || null,
      receipt.slipId || null,
      receipt.status || 'issued'
    );
    if (options.insertOnly && written === 0) {
      return { success: false, error: `มีใบเสร็จรหัส ${id} อยู่แล้ว` };
    }

    const saved = await getReceiptById(id);
    return { success: true, data: saved || receipt };
  } catch (error: any) {
    console.error('Error saving receipt:', error);
    return { success: false, error: error?.message || 'Failed to save receipt' };
  }
}

/**
 * Delete a receipt by ID
 */
export async function deleteReceipt(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    await prisma.$executeRawUnsafe(`DELETE FROM receipts WHERE id = $1`, id);
    return { success: true };
  } catch (error: any) {
    console.error(`Error deleting receipt (${id}):`, error);
    return { success: false, error: error?.message || 'Failed to delete receipt' };
  }
}
