'use client';

import React from 'react';
import { Check, CheckCircle2 } from 'lucide-react';

/* ─── ปุ่มเช็คอินรายรายการ (ใช้ร่วมกันทุกแถวในหน้าตรวจสอบและหน้ารายละเอียด) ───
 * แต่ละรายการมีปุ่มของตัวเอง: ยังไม่เช็คอิน = สีน้ำเงิน, เช็คอินแล้ว = สีเทา (กดซ้ำเพื่อยกเลิกของวันนี้),
 * ลงออนไลน์ = ป้ายสีม่วง ไม่ต้องเช็คอินที่หน้างาน
 */

export interface ProgramCheckInItem {
  /** ไม่มีรหัส = เช็คอินทุกรายการของวันนี้ (ผู้ลงทะเบียนที่ไม่มีข้อมูลรายการ) */
  programId?: string;
  label: string;
  /** ชื่อเต็มของรายการ (แสดงเมื่อชี้) */
  fullName: string;
  state: 'todo' | 'done' | 'online';
}

export function ProgramCheckInButtons({
  items,
  onToggle,
  dayText,
  size = 'sm',
}: {
  items: ProgramCheckInItem[];
  onToggle: (programId?: string) => void;
  /** วันที่ที่ปุ่มเช็คอิน เช่น "28 ต.ค." */
  dayText: string;
  size?: 'sm' | 'md';
}) {
  const box = size === 'md' ? 'w-full px-3.5 py-2.5 text-sm rounded-xl' : 'w-[190px] px-3 py-1.5 text-xs rounded-lg';
  return (
    <div className={`flex flex-col items-stretch gap-1 ${size === 'md' ? 'w-full' : ''}`}>
      {items.map((item) => {
        if (item.state === 'online') {
          return (
            <span
              key={item.programId || 'all'}
              className={`inline-flex items-center justify-between gap-2 font-bold border bg-violet-50 text-violet-700 border-violet-200 whitespace-nowrap ${box}`}
              title={`${item.fullName} ลงทะเบียนแบบออนไลน์ ไม่ต้องเช็คอินที่หน้างาน`}
            >
              <span className="truncate">{item.label}</span>
              <span className="shrink-0">ออนไลน์</span>
            </span>
          );
        }
        const done = item.state === 'done';
        const Icon = done ? CheckCircle2 : Check;
        return (
          <button
            key={item.programId || 'all'}
            type="button"
            onClick={() => onToggle(item.programId)}
            className={`inline-flex items-center gap-1.5 font-bold border whitespace-nowrap cursor-pointer transition active:scale-[0.97] ${box} ${
              done
                ? 'bg-slate-100 hover:bg-slate-200 text-slate-500 border-slate-200'
                : 'bg-[#0026b3] hover:bg-[#001c8c] text-white border-[#0026b3] shadow-sm shadow-[#0026b3]/20'
            }`}
            title={
              done
                ? `${item.fullName} เช็คอินแล้ว กดเพื่อยกเลิกการเช็คอินของวันนี้`
                : `เช็คอิน ${item.fullName} ของวันนี้ (${dayText})`
            }
          >
            <Icon className={`${size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5'} shrink-0`} />
            <span className="truncate text-left flex-1">{item.label}</span>
            <span className="shrink-0">{done ? 'เช็คอินแล้ว' : 'เช็คอิน'}</span>
          </button>
        );
      })}
    </div>
  );
}
