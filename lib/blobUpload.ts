import { upload } from '@vercel/blob/client';
import { compressImage } from './imageCompressor';

export interface UploadImageResult {
  url: string;
  fileName: string;
  originalSize?: number;
  compressedSize?: number;
  isBlob: boolean;
}

const UPLOAD_FAILED_MESSAGE = 'อัปโหลดไฟล์ไม่สำเร็จ กรุณาตรวจสอบว่าเป็นไฟล์ JPG, PNG หรือ PDF ขนาดไม่เกิน 10 MB แล้วลองใหม่อีกครั้ง';

class UploadError extends Error {}

/**
 * Upload an image file to Vercel Blob with automatic client-side compression
 * @param file The image File to upload
 * @param folder Target folder prefix (e.g. 'slips' or 'avatars')
 * @returns UploadImageResult containing the CDN URL
 */
export async function uploadImageToStorage(
  file: File,
  folder: 'slips' | 'avatars' | 'documents' | 'programs' = 'slips'
): Promise<UploadImageResult> {
  const originalSize = file.size;

  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImage = file.type.startsWith('image/') || (!isPdf && /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(file.name));

  // 1. Only compress image files to max 1280px and ~200-500 KB; keep PDFs and other documents intact
  // รูปตารางกิจกรรมมีตัวอักษรเล็ก จึงเก็บความละเอียดสูงกว่าเพื่อให้ซูมอ่านได้
  const maxDimension = folder === 'programs' ? 2400 : 1280;
  const fileToUpload = isImage
    ? await compressImage(file, {
        maxWidth: maxDimension,
        maxHeight: maxDimension,
        quality: folder === 'programs' ? 0.88 : 0.82,
        mimeType: 'image/jpeg',
      })
    : file;

  const compressedSize = fileToUpload.size;
  const timestamp = Date.now();
  const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
  const blobPath = `${folder}/${timestamp}_${sanitizedName}`;

  try {
    // 2. Attempt direct upload to Vercel Blob
    const blob = await upload(blobPath, fileToUpload, {
      access: 'public',
      handleUploadUrl: '/api/upload',
    });

    return {
      url: blob.url,
      fileName: file.name,
      originalSize,
      compressedSize,
      isBlob: true,
    };
  } catch (error: any) {
    console.warn('Vercel Blob upload failed or token not set. Uploading to local storage (/api/upload-local):', error?.message || error);

    // Fallback to local server upload (/api/upload-local) for development
    try {
      const formData = new FormData();
      formData.append('file', fileToUpload, sanitizedName);
      formData.append('folder', folder);

      const res = await fetch('/api/upload-local', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.url) {
        throw new UploadError(data.error || UPLOAD_FAILED_MESSAGE);
      }

      return {
        url: data.url,
        fileName: file.name,
        originalSize,
        compressedSize,
        isBlob: false,
      };
    } catch (localErr: any) {
      console.error('Local fallback upload failed:', localErr);
      // หน้าเว็บแสดงข้อความนี้กับผู้ใช้โดยตรง จึงไม่ส่งรายละเอียดทางเทคนิคออกไป
      throw localErr instanceof UploadError ? localErr : new UploadError(UPLOAD_FAILED_MESSAGE);
    }
  }
}
