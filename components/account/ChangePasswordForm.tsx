'use client';

import React, { useState } from 'react';
import { KeyRound, RotateCw } from 'lucide-react';
import { PASSWORD_MIN_LENGTH } from '@/lib/accountIdle';
import { Alert, Card, errorMessage, inputClass, primaryButtonClass, useAccount, useAccountRequest } from '@/components/account/accountUi';

/** เปลี่ยนรหัสผ่าน (ต้องกรอกรหัสผ่านปัจจุบัน) */
export function ChangePasswordForm() {
  const request = useAccountRequest();
  const { notify } = useAccount();
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) return setError('กรุณากรอกรหัสผ่านปัจจุบัน');
    if (password.length < PASSWORD_MIN_LENGTH) return setError(`รหัสผ่านใหม่ต้องมีอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`);
    if (password !== confirmPassword) return setError('รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน');
    setSaving(true);
    setError('');
    try {
      const data = await request('/api/account/change-password', { body: { currentPassword, password, confirmPassword } });
      setCurrentPassword('');
      setPassword('');
      setConfirmPassword('');
      notify(data.message || 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว');
    } catch (err) {
      setError(errorMessage(err, 'เปลี่ยนรหัสผ่านไม่สำเร็จ'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="เปลี่ยนรหัสผ่าน" icon={KeyRound} className="max-w-lg">
      <form onSubmit={submit} noValidate className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-slate-700">รหัสผ่านปัจจุบัน</span>
          <input type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={inputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-slate-700">รหัสผ่านใหม่</span>
          <input type="password" autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          <span className="block text-xs text-slate-500">อย่างน้อย {PASSWORD_MIN_LENGTH} ตัวอักษร</span>
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-slate-700">ยืนยันรหัสผ่านใหม่</span>
          <input type="password" autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={inputClass} />
          {confirmPassword && confirmPassword !== password && <span className="block text-xs font-semibold text-rose-600">รหัสผ่านไม่ตรงกัน</span>}
        </label>
        <p className="text-xs text-slate-500">เมื่อเปลี่ยนรหัสผ่านแล้ว อุปกรณ์อื่นที่เข้าสู่ระบบไว้จะต้องเข้าสู่ระบบใหม่</p>
        <button type="submit" disabled={saving} className={`${primaryButtonClass} w-full`}>
          {saving ? <RotateCw className="w-5 h-5 animate-spin" /> : <KeyRound className="w-5 h-5" />}
          บันทึกรหัสผ่านใหม่
        </button>
      </form>
    </Card>
  );
}
