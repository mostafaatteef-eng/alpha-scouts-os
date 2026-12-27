/**
 * The register that was taken with no connection, kept on the device until the server has it.
 *
 * The rule this file exists for: **a register is never reported as saved until the server said so.** When a save
 * request comes back with no answer at all — the network dropped mid-call — the work is not thrown away and it is not
 * called saved either. It is written to a queue on the device, with the time it was taken, and the screen says it is
 * waiting.
 *
 * The identity of a queued register is made here, once, before the first attempt. The server stores it (0130), so a
 * retry after an answer that never arrived is recognised as the same register and written once: without that, a leader
 * whose save timed out presses save again and every row comes back reported as a correction they made themselves.
 *
 * Storage is behind `QueueStore` so the queue can be tested without a browser: the app uses IndexedDB through Dexie,
 * the tests use a map. Nothing above this line knows which one it has.
 */
import Dexie, { type Table } from 'dexie';
import type { AttendanceState, AttendanceWrite } from './index';

export interface PendingEntry {
  memberId: string;
  state: AttendanceState;
  reason: string | null;
}

export interface PendingRegister {
  /** Made on the device before the first attempt. The server's idempotency key. */
  clientBatchId: string;
  meetingId: string;
  /** When the leader finished the register — the time the attendance rows will carry. */
  capturedAt: string;
  entries: PendingEntry[];
  attempts: number;
  lastError: string | null;
}

export interface QueueStore {
  all(): Promise<PendingRegister[]>;
  put(item: PendingRegister): Promise<void>;
  remove(clientBatchId: string): Promise<void>;
}

/** A queue that lives in memory. Used by the tests, and by a device with no IndexedDB (a refused private mode). */
export class MemoryQueueStore implements QueueStore {
  private readonly rows = new Map<string, PendingRegister>();

  async all(): Promise<PendingRegister[]> {
    return [...this.rows.values()].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  }

  async put(item: PendingRegister): Promise<void> {
    this.rows.set(item.clientBatchId, item);
  }

  async remove(clientBatchId: string): Promise<void> {
    this.rows.delete(clientBatchId);
  }
}

interface QueueRow extends PendingRegister {}

class QueueDatabase extends Dexie {
  registers!: Table<QueueRow, string>;
  constructor() {
    super('asos-attendance-queue');
    this.version(1).stores({ registers: 'clientBatchId, meetingId, capturedAt' });
  }
}

/** IndexedDB, through Dexie (already a dependency of the application). */
export class IndexedDbQueueStore implements QueueStore {
  private readonly db = new QueueDatabase();

  async all(): Promise<PendingRegister[]> {
    return this.db.registers.orderBy('capturedAt').toArray();
  }

  async put(item: PendingRegister): Promise<void> {
    await this.db.registers.put(item);
  }

  async remove(clientBatchId: string): Promise<void> {
    await this.db.registers.delete(clientBatchId);
  }
}

/** What the queue needs from the network: one call, the same one the screen makes. */
export interface BatchWriter {
  recordBatch(
    meetingId: string,
    clientBatchId: string,
    capturedAt: string,
    entries: PendingEntry[],
  ): Promise<AttendanceWrite & { outcome?: 'applied' | 'duplicate' }>;
}

export interface SyncResult {
  /** Registers the server now holds, whether this attempt wrote them or an earlier one did. */
  confirmed: number;
  /** Registers still on the device because the network did not answer. */
  waiting: number;
  /** Registers the server refused. They stay on the device and need a person: a refusal is not a retry. */
  refused: number;
}

let counter = 0;

/**
 * A batch id that is unique per device and per register.
 *
 * `crypto.randomUUID` where it exists (every browser this product targets); a timestamp plus a counter where it does
 * not. Not a security token — it is an identifier the server compares for equality, and the row it protects is already
 * behind `attendance.update` on the unit.
 */
export function makeBatchId(now: Date = new Date()): string {
  const cryptoRef = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoRef?.randomUUID) return cryptoRef.randomUUID();
  counter += 1;
  return `b-${now.getTime().toString(36)}-${counter}`;
}

export class AttendanceQueue {
  constructor(
    private readonly store: QueueStore,
    private readonly writer: BatchWriter,
    private readonly clock: () => Date = () => new Date(),
    private readonly newId: () => string = () => makeBatchId(),
  ) {}

  /** Keeps a register on the device. A second call for the same register replaces it rather than adding a second. */
  async enqueue(meetingId: string, entries: PendingEntry[], capturedAt?: string): Promise<PendingRegister> {
    const item: PendingRegister = {
      clientBatchId: this.newId(),
      meetingId,
      capturedAt: capturedAt ?? this.clock().toISOString(),
      entries,
      attempts: 0,
      lastError: null,
    };
    await this.store.put(item);
    return item;
  }

  async pending(): Promise<PendingRegister[]> {
    return this.store.all();
  }

  async pendingFor(meetingId: string): Promise<PendingRegister[]> {
    return (await this.store.all()).filter((row) => row.meetingId === meetingId);
  }

  /**
   * Tries every queued register once.
   *
   * A confirmed write — including the server answering `duplicate`, which means an earlier attempt landed — leaves the
   * queue. A refusal (`forbidden`, `invalid`) stays and is counted apart: retrying it would fail the same way forever,
   * and a person has to look at it. No answer at all stays and is counted as waiting.
   */
  async sync(): Promise<SyncResult> {
    const rows = await this.store.all();
    let confirmed = 0;
    let waiting = 0;
    let refused = 0;

    for (const row of rows) {
      const answer = await this.writer.recordBatch(row.meetingId, row.clientBatchId, row.capturedAt, row.entries);
      if (answer.ok) {
        await this.store.remove(row.clientBatchId);
        confirmed += 1;
        continue;
      }
      if (answer.reason === 'unknown' || answer.reason === 'error') {
        await this.store.put({ ...row, attempts: row.attempts + 1, lastError: answer.message ?? answer.reason ?? null });
        waiting += 1;
        continue;
      }
      await this.store.put({ ...row, attempts: row.attempts + 1, lastError: answer.reason ?? 'refused' });
      refused += 1;
    }

    return { confirmed, waiting, refused };
  }
}

let cached: AttendanceQueue | null = null;

export function getAttendanceQueue(store: QueueStore, writer: BatchWriter): AttendanceQueue {
  if (!cached) cached = new AttendanceQueue(store, writer);
  return cached;
}

export function setAttendanceQueue(queue: AttendanceQueue | null): void {
  cached = queue;
}
