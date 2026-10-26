import prisma from '@/lib/prisma';

/**
 * แคชทั้งตารางในหน่วยความจำของ server สำหรับตารางเล็กที่ถูกอ่านบ่อยแต่แก้ไม่บ่อย
 *
 * ทุกครั้งที่ขอข้อมูลจะตรวจลายเซ็นของทุกแถว (id + updated_at) ซึ่งได้กลับมาไม่ถึง 100 ไบต์
 * แล้วดึงทั้งตารางใหม่เฉพาะเมื่อลายเซ็นเปลี่ยน แทนการดึงข้อมูลหลายร้อย KB จาก Neon ทุกคำขอ
 *
 * - การแก้ไขทุกทางต้องอัปเดต updated_at (Prisma ทำให้อัตโนมัติ, SQL ที่เขียนเองต้องใส่ updated_at = NOW())
 * - ดึงใหม่อย่างน้อยทุก SNAPSHOT_MAX_AGE_MS เผื่อมีการแก้ข้อมูลตรงในฐานข้อมูลโดยไม่อัปเดต updated_at
 * - ห้ามใช้ภายใน transaction ที่ต้องล็อกหรือเห็นข้อมูลที่ยังไม่ commit (เช่น การตัดที่นั่ง) ให้ query ตรงแทน
 */

const SNAPSHOT_MAX_AGE_MS = 5 * 60 * 1000;

type Snapshot<T> = { signature: string; loadedAt: number; rows: T[] };
type SnapshotState<T> = { current?: Snapshot<T>; loading?: { signature: string; promise: Promise<Snapshot<T>> } };

const store = globalThis as unknown as { tableSnapshots?: Map<string, SnapshotState<unknown>> };

/** table ต้องเป็นชื่อตารางคงที่ในโค้ด (ใช้ประกอบ SQL โดยตรง) */
export function createTableSnapshot<T>(table: string, load: () => Promise<T[]>): () => Promise<T[]> {
  const signatureSql = `
    SELECT COUNT(*)::int AS n,
           md5(string_agg(id::text || ':' || (EXTRACT(EPOCH FROM updated_at) * 1000000)::bigint::text, ',' ORDER BY id)) AS sig
    FROM ${table}`;

  const state = (): SnapshotState<T> => {
    store.tableSnapshots ||= new Map();
    if (!store.tableSnapshots.has(table)) store.tableSnapshots.set(table, {});
    return store.tableSnapshots.get(table) as SnapshotState<T>;
  };

  /** สำเนาของทุกแถว (ผู้เรียกแก้ไขได้โดยไม่กระทบแคช) */
  return async function getSnapshot(): Promise<T[]> {
    const [row] = await prisma.$queryRawUnsafe<Array<{ n: number; sig: string | null }>>(signatureSql);
    const signature = `${row?.n ?? 0}:${row?.sig ?? ''}`;
    const s = state();

    let snapshot: Snapshot<T>;
    if (s.current && s.current.signature === signature && Date.now() - s.current.loadedAt < SNAPSHOT_MAX_AGE_MS) {
      snapshot = s.current;
    } else if (s.loading && s.loading.signature === signature) {
      // คำขอพร้อมกันที่เห็นข้อมูลชุดเดียวกัน (ลายเซ็นตรงกัน) ใช้การดึงครั้งเดียวกัน
      snapshot = await s.loading.promise;
    } else {
      const promise = load().then((rows) => ({ signature, loadedAt: Date.now(), rows }));
      s.loading = { signature, promise };
      try {
        snapshot = await promise;
      } finally {
        if (s.loading?.promise === promise) s.loading = undefined;
      }
      s.current = snapshot;
    }
    return structuredClone(snapshot.rows);
  };
}
