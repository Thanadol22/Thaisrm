import { NextResponse } from 'next/server';
import { getSystemSettings } from '@/lib/services/settingsService';

export const dynamic = 'force-dynamic';
export const revalidate = 60;

/**
 * GET /api/settings/public
 * Returns public association and payment transfer details for checkout/payment screens.
 * Sensitive admin signature information is deliberately excluded.
 */
export async function GET() {
  try {
    const settings = await getSystemSettings();
    return NextResponse.json({
      success: true,
      data: {
        bank_name: settings.bank_name,
        bank_account_no: settings.bank_account_no,
        bank_account_name: settings.bank_account_name,
        annual_membership_fee: settings.annual_membership_fee,
        block_membership_renewal: settings.block_membership_renewal,
        association_name_th: settings.association_name_th,
        association_name_en: settings.association_name_en,
        association_address: settings.association_address,
        association_contact: settings.association_contact,
        membership_contact_email: settings.membership_contact_email,
        association_tax_id: settings.association_tax_id,
        receipt_pickup_note: settings.receipt_pickup_note,
        receipt_pickup_note_en: settings.receipt_pickup_note_en,
      },
    });
  } catch (error: any) {
    console.error('Error fetching public settings:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch public settings' },
      { status: 500 }
    );
  }
}
