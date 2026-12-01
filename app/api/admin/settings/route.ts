import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { getSystemSettings, updateSystemSettings, SystemSettings } from '@/lib/services/settingsService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/admin/settings
 * Read current system settings
 */
export async function GET(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const settings = await getSystemSettings();
    return NextResponse.json({
      success: true,
      data: settings,
    });
  } catch (error: any) {
    console.error('Error fetching settings:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch system settings' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/settings
 * Update system settings (Admin only)
 */
async function handlePOST(req: NextRequest) {
  try {
    const session = getAdminSessionFromRequest(req);
    if (!session) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: เข้าถึงได้เฉพาะผู้ดูแลระบบ' },
        { status: 401 }
      );
    }

    const body = await req.json();
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid settings payload' },
        { status: 400 }
      );
    }

    const payload: Partial<SystemSettings> = {};

    if (typeof body.bank_name === 'string') payload.bank_name = body.bank_name;
    if (typeof body.bank_account_no === 'string') payload.bank_account_no = body.bank_account_no;
    if (typeof body.bank_account_name === 'string') payload.bank_account_name = body.bank_account_name;
    if (body.annual_membership_fee !== undefined) {
      // ช่องว่างห้ามกลายเป็น 0 (Number('') === 0) และค่าผิดต้องแจ้ง ไม่ใช่ข้ามเงียบแล้วตอบว่าบันทึกแล้ว
      const raw = body.annual_membership_fee;
      const fee = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
      if (!Number.isFinite(fee) || fee < 0) {
        return NextResponse.json(
          { success: false, error: 'ค่าสมัครสมาชิกต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป' },
          { status: 400 }
        );
      }
      payload.annual_membership_fee = fee;
    }
    if (typeof body.block_membership_renewal === 'boolean') payload.block_membership_renewal = body.block_membership_renewal;
    if (typeof body.slip_rejection_reason === 'string') payload.slip_rejection_reason = body.slip_rejection_reason;
    if (typeof body.receipt_pickup_note === 'string') payload.receipt_pickup_note = body.receipt_pickup_note;
    if (typeof body.receipt_pickup_note_en === 'string') payload.receipt_pickup_note_en = body.receipt_pickup_note_en;
    if (typeof body.association_name_th === 'string') payload.association_name_th = body.association_name_th;
    if (typeof body.association_name_en === 'string') payload.association_name_en = body.association_name_en;
    if (typeof body.association_address === 'string') payload.association_address = body.association_address;
    if (typeof body.association_contact === 'string') payload.association_contact = body.association_contact;
    if (typeof body.membership_contact_email === 'string') payload.membership_contact_email = body.membership_contact_email;
    if (typeof body.association_tax_id === 'string') payload.association_tax_id = body.association_tax_id;

    const res = await updateSystemSettings(payload);

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || 'Failed to update system settings' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'บันทึกการตั้งค่าระบบเรียบร้อยแล้ว',
      data: res.settings,
    });
  } catch (error: any) {
    console.error('Error saving settings:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to save system settings' },
      { status: 500 }
    );
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'settings', action: 'update' });
