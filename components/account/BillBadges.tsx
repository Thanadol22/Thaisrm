'use client';

import React from 'react';
import { BrandBadge } from '@/components/ui/brand';
import type { BillReceiptStatus } from '@/lib/statusLabels';

/**
 * ป้ายสถานะของบิลในพอร์ทัลบริษัท — แท็บบิล แนบสลิป และขอใบเสร็จ ใช้ชุดเดียวกัน
 * ชำระแล้ว/ไม่มีค่าใช้จ่าย = เขียว, รอตรวจหรือรอชำระ = เหลือง, ถูกส่งกลับ = แดง, อื่น ๆ = เทา
 */
const BILL_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  paid: 'success',
  free: 'success',
  quota: 'success',
  review: 'warning',
  awaiting: 'warning',
  pending: 'warning',
  rejected: 'danger',
};

export function BillStatusBadge({ status, label }: { status: string; label: string }) {
  if (!label) return null;
  return <BrandBadge tone={BILL_TONE[status] || 'neutral'}>{label}</BrandBadge>;
}

/** ใบเสร็จ: ออกแล้ว = เขียว, ขอแล้วรอดำเนินการ = ชมพู, ยังไม่ได้ขอ = เทา (บิลไม่มีค่าใช้จ่ายไม่แสดง) */
const RECEIPT_TONE: Record<BillReceiptStatus, 'success' | 'brand' | 'neutral'> = {
  issued: 'success',
  pending: 'brand',
  requested_at_registration: 'brand',
  not_requested: 'neutral',
  not_applicable: 'neutral',
};

export function BillReceiptBadge({ status, label }: { status: BillReceiptStatus; label: string }) {
  if (status === 'not_applicable' || !label) return null;
  return <BrandBadge tone={RECEIPT_TONE[status]}>{label}</BrandBadge>;
}
