import { describe, expect, it, vi } from 'vitest';

/**
 * تراکنشِ محیطی — بی‌دیتابیس: `db` با یک جعلی جایگزین می‌شود که فقط ثبت می‌کند
 * تراکنش چند بار باز شد و `q()` درونش چه برمی‌گرداند.
 */
const fakeTx = { name: 'tx' };
const opened = { count: 0 };
vi.mock('@/db/client', () => ({
  db: {
    name: 'db',
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      opened.count += 1;
      return fn(fakeTx);
    },
  },
}));

const { inTx, q, inTransaction } = await import('../tx');

describe('inTx / q — همهٔ نوشتن‌های پول در یک تراکنش', () => {
  it('بیرونِ تراکنش q() همان db است', () => {
    expect((q() as unknown as { name: string }).name).toBe('db');
    expect(inTransaction()).toBe(false);
  });

  it('درونِ inTx q() تراکنش را برمی‌گرداند، حتی پس از await', async () => {
    const seen = await inTx(async () => {
      await Promise.resolve();
      return (q() as unknown as { name: string }).name;
    });
    expect(seen).toBe('tx');
  });

  it('inTx ِ تودرتو به بیرونی می‌پیوندد — تراکنشِ دوم باز نمی‌شود', async () => {
    opened.count = 0;
    await inTx(async () => {
      await inTx(async () => {
        expect(inTransaction()).toBe(true);
      });
    });
    expect(opened.count).toBe(1);
  });

  it('خطا از درون بیرون می‌آید (تا تراکنش برگردد)', async () => {
    await expect(inTx(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(inTransaction()).toBe(false);
  });
});
