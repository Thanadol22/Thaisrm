'use client';

import React from 'react';
import { BrandPagination } from '@/components/ui/brand';

export interface PaginationControlsProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  className?: string;
}

/**
 * ตัวแบ่งหน้าของหน้าที่ยังเก็บเลขหน้าเอง (หน้าแอดมินเดิม) ส่งต่อให้ BrandPagination ในชุดดีไซน์กลาง
 * หน้าใหม่ให้ใช้ usePagedList + BrandPagination ตรง ๆ
 */
export function PaginationControls({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions,
  itemLabel,
  className,
}: PaginationControlsProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  // เลขหน้าที่เก็บไว้อาจเกินจำนวนหน้าหลังกรองรายการ ให้แสดงตามหน้าที่มีจริง
  const page = Math.min(Math.max(1, currentPage), totalPages);

  return (
    <BrandPagination
      page={page}
      pageSize={pageSize}
      total={totalItems}
      setPage={(p) => onPageChange(Math.min(Math.max(1, p), totalPages))}
      setPageSize={
        onPageSizeChange &&
        ((size) => {
          onPageSizeChange(size);
          onPageChange(1);
        })
      }
      pageSizeOptions={pageSizeOptions}
      itemLabel={itemLabel}
      className={className}
    />
  );
}
