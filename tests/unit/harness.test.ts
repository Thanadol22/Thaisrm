// ตรวจตัวกันของชุดทดสอบเอง ไม่ได้ทดสอบระบบงาน
import { describe, expect, it } from 'vitest';
import { assertSafeEnv, findSafetyProblems, isLocalDatabaseUrl, prepareTestProcessEnv } from '../setup/safety.mjs';
import { decodeHeader } from '../helpers/mailbox';

const LOCAL_URL = 'postgresql://user:pass@localhost:5432/thaisrm';

describe('isLocalDatabaseUrl', () => {
  it.each([
    LOCAL_URL,
    'postgresql://user:pass@127.0.0.1:5432/thaisrm',
    'postgresql://user:pass@[::1]:5432/thaisrm',
  ])('accepts %s', (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(true);
  });

  it.each([
    'postgresql://user:pass@ep-example.aws.neon.tech/thaisrm?sslmode=require',
    'postgresql://user:pass@localhost.evil.example/thaisrm',
    'postgresql://user:pass@localhost:5432/thaisrm?host=ep-example.aws.neon.tech',
    'not a url',
    '',
    undefined,
  ])('rejects %s', (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(false);
  });
});

describe('findSafetyProblems', () => {
  it('passes a safe environment', () => {
    expect(findSafetyProblems({ DATABASE_URL: LOCAL_URL, SMTP_HOST: '127.0.0.1' })).toEqual([]);
  });

  it.each([
    [{ DATABASE_URL: LOCAL_URL, NODE_ENV: 'production' }, 'NODE_ENV'],
    [{ DATABASE_URL: LOCAL_URL, ALLOW_REAL_SMTP_IN_DEV: 'true' }, 'ALLOW_REAL_SMTP_IN_DEV'],
    [{ DATABASE_URL: LOCAL_URL, SMTP_HOST: 'smtp.gmail.com' }, 'SMTP_HOST'],
    [{ DATABASE_URL: 'postgresql://u:p@ep-example.neon.tech/db' }, 'DATABASE_URL'],
  ])('reports %j', (env, keyword) => {
    expect(findSafetyProblems(env).join(' ')).toContain(keyword);
  });

  it('assertSafeEnv throws when unsafe', () => {
    expect(() => assertSafeEnv({ DATABASE_URL: 'postgresql://u:p@ep-example.neon.tech/db' })).toThrow('refused');
  });
});

describe('prepareTestProcessEnv', () => {
  it('removes production credentials and points mail at the sink', () => {
    const env: Record<string, string | undefined> = {
      DATABASE_URL: LOCAL_URL,
      NEON_URL: 'postgresql://u:p@ep-example.neon.tech/db',
      NEON_URL_OLD: 'postgresql://u:p@ep-old.neon.tech/db',
      BLOB_READ_WRITE_TOKEN: 'token',
      ALLOW_REAL_BLOB_IN_DEV: 'true',
      SMTP_HOST: 'smtp.gmail.com',
    };
    prepareTestProcessEnv(env);
    expect(env.SMTP_HOST).toBe('127.0.0.1');
    for (const key of ['NEON_URL', 'NEON_URL_OLD', 'BLOB_READ_WRITE_TOKEN', 'ALLOW_REAL_BLOB_IN_DEV']) {
      expect(env[key]).toBeUndefined();
    }
  });

  it('refuses a remote database', () => {
    expect(() => prepareTestProcessEnv({ DATABASE_URL: 'postgresql://u:p@ep-example.neon.tech/db' })).toThrow('refused');
  });
});

describe('decodeHeader', () => {
  it('decodes base64 and quoted-printable Thai subjects', () => {
    const base64 = `=?UTF-8?B?${Buffer.from('รหัสยืนยัน').toString('base64')}?=`;
    const quoted = '=?UTF-8?Q?=E0=B8=A3=E0=B8=AB=E0=B8=B1=E0=B8=AA_123456?=';
    expect(decodeHeader(base64)).toBe('รหัสยืนยัน');
    expect(decodeHeader(quoted)).toBe('รหัส 123456');
  });
});
