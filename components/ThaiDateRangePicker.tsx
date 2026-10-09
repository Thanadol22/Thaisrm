'use client';

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, X } from 'lucide-react';

export interface ThaiDateRangePickerProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
}

const THAI_MONTH_FULL = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

const THAI_MONTH_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

const WEEKDAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

export function parseThaiDateRange(dateStr: string): { start: Date | null; end: Date | null } {
  if (!dateStr || typeof dateStr !== 'string') return { start: null, end: null };
  const trimmed = dateStr.replace(/^วันที่\s*/, '').trim();

  // Try ISO format (e.g. 2026-09-15)
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) return { start: d, end: null };
  }

  const parseMonthIdx = (name: string): number | undefined => {
    const fullIdx = THAI_MONTH_FULL.indexOf(name);
    if (fullIdx >= 0) return fullIdx;
    const shortIdx = THAI_MONTH_SHORT.indexOf(name);
    if (shortIdx >= 0) return shortIdx;
    const cleaned = name.replace(/\./g, '');
    const cleanShortIdx = THAI_MONTH_SHORT.map(s => s.replace(/\./g, '')).indexOf(cleaned);
    if (cleanShortIdx >= 0) return cleanShortIdx;
    return undefined;
  };

  // Cross month range: "28 กันยายน - 2 ตุลาคม 2569" or "28 ก.ย. - 2 ต.ค. 2569"
  const crossMonth = trimmed.match(/^(\d{1,2})\s+([^\d\s-]+?)(?:\s+(\d{4}))?\s*[-–—]\s*(\d{1,2})\s+([^\d\s-]+?)\s+(?:พ\.ศ\.\s*)?(\d{4})/);
  if (crossMonth) {
    const d1 = parseInt(crossMonth[1], 10);
    const m1 = crossMonth[2].trim();
    const d2 = parseInt(crossMonth[4], 10);
    const m2 = crossMonth[5].trim();
    let y = parseInt(crossMonth[6], 10);
    if (y > 2400) y -= 543;
    // ข้ามปี: "28 ธันวาคม 2569 - 2 มกราคม 2570"
    let y1 = crossMonth[3] ? parseInt(crossMonth[3], 10) : y;
    if (y1 > 2400) y1 -= 543;
    const mIdx1 = parseMonthIdx(m1);
    const mIdx2 = parseMonthIdx(m2);
    if (mIdx1 !== undefined && mIdx2 !== undefined) {
      return {
        start: new Date(y1, mIdx1, d1),
        end: new Date(y, mIdx2, d2),
      };
    }
  }

  // Same month range: "15 - 17 กันยายน 2569" or "15-17 ก.ย. 2569"
  const sameMonthRange = trimmed.match(/^(\d{1,2})\s*[-–—]\s*(\d{1,2})\s+([^\d\s]+)\s+(?:พ\.ศ\.\s*)?(\d{4})/);
  if (sameMonthRange) {
    const d1 = parseInt(sameMonthRange[1], 10);
    const d2 = parseInt(sameMonthRange[2], 10);
    const m = sameMonthRange[3].trim();
    let y = parseInt(sameMonthRange[4], 10);
    if (y > 2400) y -= 543;
    const mIdx = parseMonthIdx(m);
    if (mIdx !== undefined) {
      return {
        start: new Date(y, mIdx, d1),
        end: new Date(y, mIdx, d2),
      };
    }
  }

  // Single date: "15 กันยายน 2569" or "15 ก.ย. 2569"
  const single = trimmed.match(/^(\d{1,2})\s+([^\d\s]+)\s+(?:พ\.ศ\.\s*)?(\d{4})/);
  if (single) {
    const d = parseInt(single[1], 10);
    const m = single[2].trim();
    let y = parseInt(single[3], 10);
    if (y > 2400) y -= 543;
    const mIdx = parseMonthIdx(m);
    if (mIdx !== undefined) {
      return {
        start: new Date(y, mIdx, d),
        end: null,
      };
    }
  }

  return { start: null, end: null };
}

/** เช่น "20 ตุลาคม 2569" / "20 - 22 ตุลาคม 2569" / "30 กันยายน - 2 ตุลาคม 2569" */
export function formatThaiDateRange(start: Date, end: Date | null): string {
  if (!start) return '';
  const startThaiYear = start.getFullYear() + 543;
  const startDay = start.getDate();
  const startMonth = start.getMonth();

  if (!end || start.toDateString() === end.toDateString()) {
    return `${startDay} ${THAI_MONTH_FULL[startMonth]} ${startThaiYear}`;
  }

  const endThaiYear = end.getFullYear() + 543;
  const endDay = end.getDate();
  const endMonth = end.getMonth();

  if (startThaiYear === endThaiYear && startMonth === endMonth) {
    return `${startDay} - ${endDay} ${THAI_MONTH_FULL[startMonth]} ${startThaiYear}`;
  } else if (startThaiYear === endThaiYear) {
    return `${startDay} ${THAI_MONTH_FULL[startMonth]} - ${endDay} ${THAI_MONTH_FULL[endMonth]} ${startThaiYear}`;
  } else {
    return `${startDay} ${THAI_MONTH_FULL[startMonth]} ${startThaiYear} - ${endDay} ${THAI_MONTH_FULL[endMonth]} ${endThaiYear}`;
  }
}

export function ThaiDateRangePicker({
  value,
  onChange,
  placeholder = 'เลือกช่วงวันที่ (เริ่มต้น - สิ้นสุด)',
  className = '',
  required = false,
}: ThaiDateRangePickerProps) {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [popupPos, setPopupPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [viewDate, setViewDate] = useState<Date>(() => new Date());
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [endDate, setEndDate] = useState<Date | null>(null);
  const [hoverDate, setHoverDate] = useState<Date | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Sync internal start/end date when incoming value changes
  useEffect(() => {
    if (!value) {
      setStartDate(null);
      setEndDate(null);
      return;
    }
    const { start, end } = parseThaiDateRange(value);
    if (start) {
      setStartDate(start);
      setViewDate(new Date(start.getFullYear(), start.getMonth(), 1));
    }
    setEndDate(end);
  }, [value]);

  // Update fixed portal position
  useEffect(() => {
    if (!isOpen || !containerRef.current) return;

    const updatePosition = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const popoverWidth = 340;
      const popoverHeight = 380;

      let top = rect.bottom + 8;
      if (top + popoverHeight > window.innerHeight && rect.top - popoverHeight > 10) {
        top = Math.max(10, rect.top - popoverHeight - 8);
      }

      let left = rect.left;
      if (left + popoverWidth > window.innerWidth - 12) {
        left = window.innerWidth - popoverWidth - 12;
      }
      if (left < 12) left = 12;

      setPopupPos({ top, left });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen]);

  // Close when clicking outside both trigger and popover
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handlePrevMonth = () => {
    setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1));
  };

  const handleDateClick = (dayDate: Date) => {
    if (!startDate || (startDate && endDate)) {
      // First click: select start date
      setStartDate(dayDate);
      setEndDate(null);
      const str = formatThaiDateRange(dayDate, null);
      onChange(str);
    } else if (startDate && !endDate) {
      // Second click: select end date
      if (dayDate < startDate) {
        setStartDate(dayDate);
        setEndDate(null);
        const str = formatThaiDateRange(dayDate, null);
        onChange(str);
      } else {
        setEndDate(dayDate);
        const str = formatThaiDateRange(startDate, dayDate);
        onChange(str);
        setIsOpen(false);
      }
    }
  };

  // Generate calendar days
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const thaiYear = year + 543;
  const monthName = THAI_MONTH_FULL[month];

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  const calendarCells: { date: Date; isCurrentMonth: boolean; dayNum: number }[] = [];

  // Previous month trailing days
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    calendarCells.push({
      date: new Date(year, month - 1, d),
      isCurrentMonth: false,
      dayNum: d,
    });
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    calendarCells.push({
      date: new Date(year, month, d),
      isCurrentMonth: true,
      dayNum: d,
    });
  }

  // Next month leading days to complete 35 or 42 cells
  const remaining = (7 - (calendarCells.length % 7)) % 7;
  for (let d = 1; d <= remaining; d++) {
    calendarCells.push({
      date: new Date(year, month + 1, d),
      isCurrentMonth: false,
      dayNum: d,
    });
  }

  const isSameDay = (d1: Date | null, d2: Date) => {
    if (!d1) return false;
    return d1.getFullYear() === d2.getFullYear() &&
      d1.getMonth() === d2.getMonth() &&
      d1.getDate() === d2.getDate();
  };

  const isInRange = (d: Date) => {
    if (startDate && endDate) {
      return d > startDate && d < endDate;
    }
    if (startDate && !endDate && hoverDate && hoverDate > startDate) {
      return d > startDate && d < hoverDate;
    }
    return false;
  };

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      {/* Input Trigger Field */}
      <div
        onClick={() => setIsOpen(!isOpen)}
        className={`flex items-center justify-between w-full bg-white border rounded-xl px-3.5 py-2.5 sm:py-3 text-xs sm:text-sm text-slate-900 cursor-pointer shadow-2xs transition select-none ${
          isOpen
            ? 'border-slate-900 ring-2 ring-slate-900/10'
            : value
            ? 'border-slate-300 hover:border-slate-400'
            : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <CalendarIcon className="w-4 h-4 text-slate-500 shrink-0" />
          <span className={value ? 'font-semibold text-slate-900 truncate' : 'text-slate-400 truncate'}>
            {value || placeholder}
          </span>
        </div>
        {value && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setStartDate(null);
              setEndDate(null);
              onChange('');
            }}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-md hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Hidden input for HTML form validation */}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          required={required}
          value={value}
          onChange={() => {}}
          className="sr-only"
        />
      )}

      {/* Calendar Range Dropdown Popover (Mounted to document.body via Portal) */}
      {isOpen &&
        mounted &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              top: `${popupPos.top}px`,
              left: `${popupPos.left}px`,
            }}
            className="fixed z-[99999] bg-white border border-slate-200/90 rounded-3xl shadow-2xl p-4 w-[calc(100vw-2rem)] max-w-[340px] sm:w-[340px] animate-scale-up select-none"
          >
            {/* Header Month / Year Navigation */}
            <div className="flex items-center justify-between mb-3 px-1">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-600 transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-sm font-black text-slate-900 tracking-tight">
                {monthName} {thaiYear}
              </div>
              <button
                type="button"
                onClick={handleNextMonth}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-600 transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Weekday Row */}
            <div className="grid grid-cols-7 mb-2 text-center text-xs font-bold text-slate-400">
              {WEEKDAYS.map((wd) => (
                <div key={wd} className="py-1">
                  {wd}
                </div>
              ))}
            </div>

            {/* Day Cells Grid */}
            <div className="grid grid-cols-7 gap-y-1">
              {calendarCells.map((cell, idx) => {
                const isStart = isSameDay(startDate, cell.date);
                const isEnd = isSameDay(endDate, cell.date) || (!endDate && isSameDay(hoverDate, cell.date) && hoverDate && startDate && hoverDate > startDate);
                const inRange = isInRange(cell.date);
                const isSingleSelected = isStart && (isEnd || (!endDate && !hoverDate));

                return (
                  <div
                    key={idx}
                    onClick={() => handleDateClick(cell.date)}
                    onMouseEnter={() => {
                      if (startDate && !endDate) {
                        setHoverDate(cell.date);
                      }
                    }}
                    className={`relative flex items-center justify-center h-9 text-xs sm:text-sm font-medium cursor-pointer select-none transition-colors ${
                      !cell.isCurrentMonth
                        ? 'text-slate-300'
                        : 'text-slate-800'
                    } ${
                      inRange ? 'bg-slate-100' : ''
                    } ${
                      isStart && !isSingleSelected ? 'bg-slate-100 rounded-l-xl' : ''
                    } ${
                      isEnd && !isSingleSelected ? 'bg-slate-100 rounded-r-xl' : ''
                    }`}
                  >
                    <div
                      className={`w-8 h-8 flex items-center justify-center rounded-xl transition font-bold ${
                        isStart || isEnd
                          ? 'bg-slate-900 text-white shadow-xs'
                          : isSameDay(new Date(), cell.date)
                          ? 'border border-slate-400 font-bold'
                          : 'hover:bg-slate-100 text-slate-800'
                      }`}
                    >
                      {cell.dayNum}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium text-[11px] truncate max-w-[170px]">
                {startDate && endDate
                  ? `${formatThaiDateRange(startDate, endDate)}`
                  : startDate
                  ? 'เลือกวันสิ้นสุด'
                  : 'คลิกเลือกวันเริ่มต้น'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate(null);
                      setEndDate(null);
                      onChange('');
                    }}
                    className="px-2 py-1 rounded-md text-[11px] font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    ล้างค่า
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-900 text-white hover:bg-slate-800 cursor-pointer shadow-2xs transition"
                >
                  ตกลง
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export default ThaiDateRangePicker;
