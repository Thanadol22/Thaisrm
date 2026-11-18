import { AsyncLocalStorage } from 'node:async_hooks';

// บอก lib/email ว่าอีเมลฉบับนี้ถูกส่งจากการส่งเป็นชุด (sendInParallel)
// ใช้ตัดสินว่าฉบับที่โดนจำกัดการส่งควรเก็บเนื้อหาให้กดส่งซ้ำจากประวัติหรือไม่
const bulkSendStorage = new AsyncLocalStorage<true>();

export function runAsBulkSend<T>(fn: () => Promise<T>): Promise<T> {
  return bulkSendStorage.run(true, fn);
}

export function isInBulkSend(): boolean {
  return bulkSendStorage.getStore() === true;
}

export const BULK_DEFERRED_LOG_NOTE = 'ถูกจำกัดการส่ง ยังไม่ได้ส่ง ระบบจะส่งให้เมื่อกดส่งชุดเดิมอีกครั้ง';
