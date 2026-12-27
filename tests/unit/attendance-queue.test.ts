import { describe, expect, it, vi } from 'vitest';
import { AttendanceQueue, MemoryQueueStore, type BatchWriter, type PendingEntry } from '../../src/core/attendance/queue';

/**
 * The queue that holds a register taken with no connection.
 *
 * What is proven here is what would otherwise be discovered by a leader at a camp: that the register keeps the time it
 * was taken, that a retry carries the same identity so the server writes it once, and that a register the server
 * refused is not retried forever in silence.
 */

const entries: PendingEntry[] = [
  { memberId: 'mb-1', state: 'present', reason: null },
  { memberId: 'mb-2', state: 'absent', reason: 'مرض' },
];

type Answer = Awaited<ReturnType<BatchWriter['recordBatch']>>;

const writer = (answer: Answer | (() => Promise<Answer>)): BatchWriter & { calls: unknown[][] } => {
  const calls: unknown[][] = [];
  return {
    calls,
    async recordBatch(...args: Parameters<BatchWriter['recordBatch']>) {
      calls.push(args);
      return typeof answer === 'function' ? answer() : answer;
    },
  };
};

describe('the offline register queue', () => {
  it('keeps the time the register was taken, and one row per register', async () => {
    const store = new MemoryQueueStore();
    const queue = new AttendanceQueue(store, writer({ ok: true }), () => new Date('2026-12-27T18:00:00Z'), () => 'batch-1');
    const first = await queue.enqueue('mt-1', entries, '2026-12-27T15:30:00Z');
    expect(first.capturedAt).toBe('2026-12-27T15:30:00Z');
    // The same identifier again is the same register, not a second one.
    await queue.enqueue('mt-1', entries, '2026-12-27T15:30:00Z');
    expect(await queue.pending()).toHaveLength(1);
  });

  it('sends the stored identity and the stored time, and drops the register once the server has it', async () => {
    const store = new MemoryQueueStore();
    const fake = writer({ ok: true, outcome: 'applied', written: 2 });
    const queue = new AttendanceQueue(store, fake, () => new Date('2026-12-27T18:00:00Z'), () => 'batch-7');
    await queue.enqueue('mt-1', entries, '2026-12-27T15:30:00Z');

    const result = await queue.sync();
    expect(result).toEqual({ confirmed: 1, waiting: 0, refused: 0 });
    expect(fake.calls[0]).toEqual(['mt-1', 'batch-7', '2026-12-27T15:30:00Z', entries]);
    expect(await queue.pending()).toEqual([]);
  });

  it('treats the server’s duplicate answer as confirmation, not as a second write', async () => {
    const queue = new AttendanceQueue(new MemoryQueueStore(), writer({ ok: true, outcome: 'duplicate' }), () => new Date(), () => 'batch-9');
    await queue.enqueue('mt-1', entries);
    const result = await queue.sync();
    expect(result.confirmed).toBe(1);
    expect(await queue.pending()).toEqual([]);
  });

  it('keeps a register the network did not answer for, and keeps its identity for the next attempt', async () => {
    const store = new MemoryQueueStore();
    const queue = new AttendanceQueue(store, writer({ ok: false, reason: 'unknown', message: 'network' }), () => new Date(), () => 'batch-3');
    await queue.enqueue('mt-1', entries);

    const result = await queue.sync();
    expect(result).toEqual({ confirmed: 0, waiting: 1, refused: 0 });
    const still = await queue.pending();
    expect(still).toHaveLength(1);
    expect(still[0].clientBatchId).toBe('batch-3');
    expect(still[0].attempts).toBe(1);
  });

  it('does not retry a refusal forever: it stays, counted apart, for a person to look at', async () => {
    const store = new MemoryQueueStore();
    const queue = new AttendanceQueue(store, writer({ ok: false, reason: 'forbidden', message: 'not allowed' }), () => new Date(), () => 'batch-4');
    await queue.enqueue('mt-1', entries);
    const result = await queue.sync();
    expect(result).toEqual({ confirmed: 0, waiting: 0, refused: 1 });
    const still = await queue.pending();
    expect(still[0].lastError).toBe('forbidden');
  });

  it('counts a mixed queue item by item', async () => {
    const store = new MemoryQueueStore();
    let call = 0;
    const answers = [
      { ok: true as const, outcome: 'applied' as const },
      { ok: false as const, reason: 'unknown' as const },
      { ok: false as const, reason: 'invalid' as const },
    ];
    const fake: BatchWriter = {
      async recordBatch() {
        const answer = answers[call];
        call += 1;
        return answer;
      },
    };
    const ids = ['a', 'b', 'c'];
    const queue = new AttendanceQueue(store, fake, () => new Date(), () => ids.shift() as string);
    await queue.enqueue('mt-1', entries);
    await queue.enqueue('mt-1', entries);
    await queue.enqueue('mt-1', entries);

    const result = await queue.sync();
    expect(result).toEqual({ confirmed: 1, waiting: 1, refused: 1 });
    expect(await queue.pending()).toHaveLength(2);
  });

  it('a register for one meeting does not appear under another', async () => {
    const queue = new AttendanceQueue(new MemoryQueueStore(), writer({ ok: true }), () => new Date(), (() => {
      let n = 0;
      return () => `id-${(n += 1)}`;
    })());
    await queue.enqueue('mt-1', entries);
    await queue.enqueue('mt-2', entries);
    expect(await queue.pendingFor('mt-1')).toHaveLength(1);
    expect(await queue.pendingFor('mt-2')).toHaveLength(1);
    expect(await queue.pendingFor('mt-3')).toHaveLength(0);
  });
});

describe('the batch identifier', () => {
  it('is made on the device and is not reused', async () => {
    const { makeBatchId } = await import('../../src/core/attendance/queue');
    const first = makeBatchId();
    const second = makeBatchId();
    expect(first).not.toBe(second);
    expect(first.length).toBeGreaterThan(6);
  });
});

describe('the queue does not invent a success', () => {
  it('never removes a register whose answer was an error the server did not give', async () => {
    const store = new MemoryQueueStore();
    const queue = new AttendanceQueue(store, writer({ ok: false, reason: 'error', message: 'unreachable' }), () => new Date(), () => 'batch-5');
    await queue.enqueue('mt-1', entries);
    const result = await queue.sync();
    expect(result.confirmed).toBe(0);
    expect(await queue.pending()).toHaveLength(1);
    expect(vi.isMockFunction(queue.sync)).toBe(false);
  });
});
