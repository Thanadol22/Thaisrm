'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, GripVertical, ImagePlus, Images, Pencil, Plus, Save, Trash2, Upload, X } from 'lucide-react';
import { Btn, Field, inputCls } from '@/components/admin/ui';
import { ThaiDateRangePicker, formatThaiDateRange, parseThaiDateRange } from '@/components/ThaiDateRangePicker';
import { uploadImageToStorage } from '@/lib/blobUpload';
import { formatProgramDateRange, programKindLabel, programTopicSuffix, type ProgramImage } from '@/lib/programSchedule';
import type { ProgramImageKind } from '@/lib/services/programImageService';

interface MeetingOption {
  meeting_id: string;
  meeting_name: string;
  start_date?: string | null;
  meeting_date?: string | null;
  status?: string | null;
}

interface FormState {
  id: string | null;
  programDate: string;
  programEndDate: string;
  kind: ProgramImageKind;
  workshopNo: string;
  topic: string;
  imageUrl: string;
}

const KIND_OPTIONS: { value: ProgramImageKind; label: string }[] = [
  { value: 'main', label: 'โปรแกรมหลัก' },
  { value: 'workshop', label: 'เวิร์กช็อป' },
  { value: 'announcement', label: 'ประชาสัมพันธ์' },
  { value: 'custom', label: 'กำหนดเอง' },
];

const toIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIsoDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const EMPTY_FORM: FormState = {
  id: null,
  programDate: '',
  programEndDate: '',
  kind: 'main',
  workshopNo: '',
  topic: '',
  imageUrl: '',
};

interface ProgramImagesManagerProps {
  onShowToast?: (message: string) => void;
}

/**
 * จัดการรูปตารางกิจกรรมของแต่ละการประชุม (แสดงเมื่อผู้ใช้กด "โปรแกรมการประชุม" ในหน้าลงทะเบียน)
 * บันทึกทันทีทุกครั้งที่เพิ่ม/แก้ไข/ลบ แยกจากปุ่มบันทึกการตั้งค่าระบบ
 */
export function ProgramImagesManager({ onShowToast }: ProgramImagesManagerProps) {
  const [meetings, setMeetings] = useState<MeetingOption[]>([]);
  const [meetingId, setMeetingId] = useState('');
  const [images, setImages] = useState<ProgramImage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<FormState | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadImages = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/program-images?meetingId=${encodeURIComponent(id)}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      setImages(json.data);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'ไม่สามารถโหลดรูปตารางกิจกรรมได้');
      setImages([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const changeMeeting = (id: string) => {
    setMeetingId(id);
    setForm(null);
    if (id) loadImages(id);
  };

  // รายชื่อการประชุม: เลือกงานที่ยังไม่จัด/กำลังจัดเป็นค่าเริ่มต้น
  useEffect(() => {
    fetch('/api/meetings?limit=100&sort_by=meeting_date&order=desc')
      .then((res) => res.json())
      .then((json) => {
        if (!json.success || !Array.isArray(json.data)) return;
        const list: MeetingOption[] = json.data;
        setMeetings(list);
        const preferred = list.find((m) => m.status === 'upcoming' || m.status === 'active') ?? list[0];
        if (preferred) {
          setMeetingId(preferred.meeting_id);
          loadImages(preferred.meeting_id);
        }
      })
      .catch(() => setError('ไม่สามารถโหลดรายชื่อการประชุมได้'));
  }, [loadImages]);

  // ตัวอย่างรูปที่เลือกก่อนอัปโหลด (คืนหน่วยความจำเมื่อเปลี่ยนไฟล์)
  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const selectedMeeting = meetings.find((m) => m.meeting_id === meetingId);

  const openCreate = () => {
    const defaultDate = (selectedMeeting?.start_date || selectedMeeting?.meeting_date || '').slice(0, 10);
    setForm({ ...EMPTY_FORM, programDate: defaultDate });
    setFile(null);
  };

  const openEdit = (img: ProgramImage) => {
    setForm({
      id: img.id,
      programDate: img.date,
      programEndDate: img.endDate ?? '',
      kind: img.kind,
      workshopNo: img.workshopNo ? String(img.workshopNo) : '',
      topic: img.topic,
      imageUrl: img.src,
    });
    setFile(null);
  };

  const closeForm = () => {
    setForm(null);
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSave = async () => {
    if (!form || !meetingId) return;
    if (!form.programDate) {
      onShowToast?.('กรุณาเลือกวันที่ของโปรแกรม');
      return;
    }
    if (form.kind === 'custom' && !form.topic.trim()) {
      onShowToast?.('กรุณาระบุชื่อที่จะแสดงสำหรับประเภทกำหนดเอง');
      return;
    }
    if (!file && !form.imageUrl) {
      onShowToast?.('กรุณาเลือกรูปตารางกิจกรรม');
      return;
    }
    setSaving(true);
    try {
      let imageUrl = form.imageUrl;
      if (file) {
        const uploaded = await uploadImageToStorage(file, 'programs');
        imageUrl = uploaded.url;
      }
      const payload = {
        meetingId,
        programDate: form.programDate,
        programEndDate: form.programEndDate || null,
        kind: form.kind,
        workshopNo: form.kind === 'workshop' ? Number(form.workshopNo) : null,
        topic: form.topic,
        imageUrl,
      };
      const res = await fetch(form.id ? `/api/admin/program-images/${form.id}` : '/api/admin/program-images', {
        method: form.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      onShowToast?.(form.id ? 'แก้ไขรูปตารางกิจกรรมเรียบร้อยแล้ว' : 'เพิ่มรูปตารางกิจกรรมเรียบร้อยแล้ว');
      closeForm();
      await loadImages(meetingId);
    } catch (err) {
      onShowToast?.(err instanceof Error && err.message ? err.message : 'บันทึกรูปตารางกิจกรรมไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (img: ProgramImage) => {
    const label = `${formatProgramDateRange(img, 'th')} ${programKindLabel(img, 'th')}`;
    if (!window.confirm(`ลบรูปตารางกิจกรรม "${label}" ใช่หรือไม่`)) return;
    setDeletingId(img.id);
    try {
      const res = await fetch(`/api/admin/program-images/${img.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      onShowToast?.('ลบรูปตารางกิจกรรมเรียบร้อยแล้ว');
      if (form?.id === img.id) closeForm();
      setImages((list) => list.filter((i) => i.id !== img.id));
    } catch (err) {
      onShowToast?.(err instanceof Error && err.message ? err.message : 'ลบรูปไม่สำเร็จ');
    } finally {
      setDeletingId(null);
    }
  };

  // ลากการ์ดไปวางบนการ์ดอื่นเพื่อย้ายไปตำแหน่งนั้น แล้วบันทึกลำดับทันที
  const handleDrop = async (targetId: string) => {
    const sourceId = dragId;
    setDragId(null);
    setDragOverId(null);
    if (!sourceId || sourceId === targetId || !meetingId) return;
    const from = images.findIndex((i) => i.id === sourceId);
    const to = images.findIndex((i) => i.id === targetId);
    if (from < 0 || to < 0) return;
    const prev = images;
    const next = [...images];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setImages(next);
    setReordering(true);
    try {
      const res = await fetch('/api/admin/program-images/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, ids: next.map((i) => i.id) }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      setImages(json.data);
      onShowToast?.('บันทึกลำดับรูปตารางกิจกรรมเรียบร้อยแล้ว');
    } catch (err) {
      setImages(prev);
      onShowToast?.(err instanceof Error && err.message ? err.message : 'บันทึกลำดับรูปไม่สำเร็จ');
    } finally {
      setReordering(false);
    }
  };

  const formPreview = previewUrl || form?.imageUrl || null;

  return (
    // ส่วนนี้อยู่ในฟอร์มตั้งค่าระบบ: กัน Enter ไม่ให้ไปกดบันทึกการตั้งค่าโดยไม่ตั้งใจ
    <div
      className="space-y-5"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault();
      }}
    >
      {/* คำอธิบายอยู่ใต้แถว ให้ปุ่มตรงแนวกับช่องเลือก */}
      <div className="space-y-1.5">
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
          <Field label="การประชุม">
            <select value={meetingId} onChange={(e) => changeMeeting(e.target.value)} className={inputCls}>
              {meetings.length === 0 && <option value="">กำลังโหลด...</option>}
              {meetings.map((m) => (
                <option key={m.meeting_id} value={m.meeting_id}>
                  {m.meeting_name} · {m.meeting_id}
                </option>
              ))}
            </select>
          </Field>
          <Btn variant="primary" icon={Plus} onClick={openCreate} disabled={!meetingId || saving}>
            เพิ่มรูปตารางกิจกรรม
          </Btn>
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed text-pretty">
          รูปที่เพิ่มจะแสดงในหน้าลงทะเบียนของการประชุมนี้ ลากการ์ดด้านล่างเพื่อเปลี่ยนลำดับ
        </p>
      </div>

      {/* ฟอร์มเพิ่ม/แก้ไข */}
      {form && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 sm:p-5 space-y-4 animate-fade-in">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <ImagePlus className="w-4 h-4 text-brand-600" />
              {form.id ? 'แก้ไขรูปตารางกิจกรรม' : 'เพิ่มรูปตารางกิจกรรม'}
            </p>
            <Btn variant="ghost" size="sm" icon={X} onClick={closeForm} disabled={saving}>
              ยกเลิก
            </Btn>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[180px_minmax(0,1fr)] gap-5">
            {/* รูป */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="relative w-full aspect-[1240/1754] rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-brand-600 overflow-hidden flex flex-col items-center justify-center gap-2 text-slate-500 cursor-pointer transition"
              >
                {formPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={formPreview} alt="ตัวอย่างรูปตารางกิจกรรม" className="absolute inset-0 w-full h-full object-cover object-top" />
                ) : (
                  <>
                    <Upload className="w-6 h-6" />
                    <span className="text-xs font-bold">เลือกรูป</span>
                  </>
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {formPreview ? 'กดที่รูปเพื่อเปลี่ยน' : 'รองรับ JPG, PNG, WEBP'} · ระบบปรับขนาดไม่เกิน 2400px ให้อัตโนมัติ
              </p>
            </div>

            {/* ข้อมูล */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 content-start">
              <Field label="วันที่ของโปรแกรม" required hint="กดวันเดียว หรือกดวันเริ่มต้นแล้ววันสิ้นสุดเพื่อเลือกเป็นช่วง">
                <ThaiDateRangePicker
                  value={
                    form.programDate
                      ? formatThaiDateRange(fromIsoDate(form.programDate), form.programEndDate ? fromIsoDate(form.programEndDate) : null)
                      : ''
                  }
                  onChange={(val) => {
                    const { start, end } = parseThaiDateRange(val);
                    setForm((f) =>
                      f ? { ...f, programDate: start ? toIsoDate(start) : '', programEndDate: start && end ? toIsoDate(end) : '' } : f
                    );
                  }}
                  placeholder="เลือกวันที่หรือช่วงวันที่"
                />
              </Field>

              <Field label="ประเภท" required>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                  {KIND_OPTIONS.map(({ value, label }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setForm((f) => (f ? { ...f, kind: value } : f))}
                      className={`py-2 rounded-lg text-sm font-bold transition cursor-pointer ${
                        form.kind === value ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </Field>

              {form.kind === 'workshop' && (
                <Field label="หมายเลขเวิร์กช็อป" required hint="เช่น 1 จะแสดงเป็น เวิร์กช็อป 1">
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={form.workshopNo}
                    onChange={(e) => setForm((f) => (f ? { ...f, workshopNo: e.target.value } : f))}
                    className={inputCls}
                    placeholder="1"
                  />
                </Field>
              )}

              <Field
                label={form.kind === 'custom' ? 'ชื่อที่แสดง' : 'หัวข้อ'}
                required={form.kind === 'custom'}
                hint={form.kind === 'custom' ? 'แสดงแทนชื่อประเภทบนปุ่มเลือกวันและใต้รูป เช่น พิธีเปิด' : 'แสดงใต้รูป เช่น ART Nurse'}
                className={form.kind === 'workshop' ? '' : 'sm:col-span-2'}
              >
                <input
                  type="text"
                  maxLength={255}
                  value={form.topic}
                  onChange={(e) => setForm((f) => (f ? { ...f, topic: e.target.value } : f))}
                  className={inputCls}
                  placeholder={form.kind === 'custom' ? 'ชื่อที่ต้องการแสดง' : 'ชื่อโปรแกรมหรือหัวข้อเวิร์กช็อป'}
                />
              </Field>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
                <Btn onClick={closeForm} disabled={saving}>
                  ยกเลิก
                </Btn>
                <Btn variant="primary" icon={Save} loading={saving} onClick={handleSave}>
                  {saving ? 'กำลังบันทึก...' : form.id ? 'บันทึกการแก้ไข' : 'เพิ่มรูป'}
                </Btn>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p className="text-sm font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">{error}</p>
      )}

      {/* รายการรูป */}
      {loading ? (
        <div className="flex items-center gap-2 text-sm font-bold text-slate-500 py-6 justify-center">
          <span className="w-4 h-4 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
          กำลังโหลดรูปตารางกิจกรรม...
        </div>
      ) : images.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center space-y-1">
          <Images className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-700">ยังไม่มีรูปตารางกิจกรรมของการประชุมนี้</p>
          <p className="text-xs text-slate-500">
            เมื่อยังไม่มีรูป ปุ่ม &quot;โปรแกรมการประชุม&quot; ในหน้าลงทะเบียนจะพาไปที่รายการกิจกรรมในแบบฟอร์มแทน
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {images.length > 1 && (
            <p className="text-xs font-bold text-slate-500 flex items-center gap-1">
              <GripVertical className="w-3.5 h-3.5 shrink-0" />
              {reordering ? 'กำลังบันทึกลำดับ...' : 'ลากการ์ดไปวางที่ตำแหน่งที่ต้องการเพื่อเปลี่ยนลำดับการแสดงผล'}
            </p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {images.map((img, idx) => (
              <div
                key={img.id}
                draggable={!reordering && images.length > 1}
                onDragStart={(e) => {
                  setDragId(img.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', img.id);
                }}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverId !== img.id) setDragOverId(img.id);
                }}
                onDragLeave={() => setDragOverId((id) => (id === img.id ? null : id))}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDrop(img.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDragOverId(null);
                }}
                className={`rounded-2xl border bg-white overflow-hidden shadow-2xs flex flex-col transition ${
                  images.length > 1 && !reordering ? 'cursor-grab active:cursor-grabbing' : ''
                } ${dragId === img.id ? 'opacity-40' : ''} ${
                  dragOverId === img.id && dragId !== img.id
                    ? 'border-brand-600 ring-2 ring-brand-600/40 border-dashed'
                    : form?.id === img.id
                      ? 'border-brand-600 ring-2 ring-brand-600/20'
                      : 'border-slate-200'
                }`}
              >
                <div className="relative aspect-[1240/1754] bg-slate-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.src} draggable={false} alt={img.topic || programKindLabel(img, 'th')} className="absolute inset-0 w-full h-full object-cover object-top" />
                  <span className="absolute top-2 left-2 w-7 h-7 rounded-full bg-brand-600 text-white text-xs font-black flex items-center justify-center shadow">
                    {idx + 1}
                  </span>
                  {images.length > 1 && (
                    <span className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-white/90 text-slate-500 flex items-center justify-center shadow">
                      <GripVertical className="w-4 h-4" />
                    </span>
                  )}
                </div>
                <div className="p-3 space-y-1 flex-1">
                  <p className="text-xs font-bold text-slate-500 flex items-center gap-1">
                    <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                    {formatProgramDateRange(img, 'th')}
                  </p>
                  <p className="text-sm font-extrabold text-brand-600">{programKindLabel(img, 'th')}</p>
                  {programTopicSuffix(img) && <p className="text-xs text-slate-700 line-clamp-2">{img.topic}</p>}
                </div>
                <div className="grid grid-cols-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openEdit(img)}
                    className="flex items-center justify-center gap-1 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" /> แก้ไข
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(img)}
                    disabled={deletingId === img.id}
                    className="flex items-center justify-center gap-1 py-2.5 text-xs font-bold text-rose-600 hover:bg-rose-50 border-l border-slate-100 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> {deletingId === img.id ? 'กำลังลบ...' : 'ลบ'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
