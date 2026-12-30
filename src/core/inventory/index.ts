/**
 * The store: items, their movements, and the balance that is the sum of those movements.
 *
 * Three things this module refuses to do:
 *  * it never computes a balance of its own. Every number the screens show comes back from the server, which computes
 *    it from the movements — the one place a count is defined;
 *  * it never shows a sentence the server sent. A refusal arrives as a code and its parameters, and the screen
 *    translates `inventory.problem.<code>`, so a wording change is an edit in the locales, not in SQL;
 *  * it does not decide who may do what. The capabilities it reads are the caller's own permissions, so a control the
 *    person cannot use is not drawn — and the server asks the same question again when the button is pressed.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type InventoryKind = 'uniform' | 'tools' | 'supplies';
export type MovementKind = 'opening' | 'supply' | 'issue' | 'adjustment';
export type DestinationKind = 'member' | 'unit' | 'meeting';
export type UnitOfMeasure = 'piece' | 'set' | 'pair' | 'box' | 'metre' | 'kit';

export const INVENTORY_KINDS: InventoryKind[] = ['uniform', 'tools', 'supplies'];
export const UNITS_OF_MEASURE: UnitOfMeasure[] = ['piece', 'set', 'pair', 'box', 'metre', 'kit'];
export const DESTINATION_KINDS: DestinationKind[] = ['member', 'unit', 'meeting'];

/** The reasons each kind of movement may carry. The server enforces the same pairs; this is the list it offers. */
export const MOVEMENT_REASONS: Record<'supply' | 'issue' | 'adjustment', string[]> = {
  supply: ['purchase', 'donation', 'return'],
  issue: ['issue'],
  adjustment: ['stocktake'],
};

export interface ItemRow {
  itemId: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  kind: InventoryKind;
  unit: UnitOfMeasure;
  reorderLevel: number;
  archived: boolean;
  /** The sum of the item's movements, as the server computed it. */
  balance: number;
  movementCount: number;
  lastMovementAt: string | null;
  /** Below its minimum and still in use. An archived item is never low. */
  isLow: boolean;
}

export interface MovementRow {
  movementId: string;
  kind: MovementKind;
  reason: string;
  delta: number;
  destinationKind: DestinationKind | null;
  destinationId: string | null;
  destinationLabel: string | null;
  note: string | null;
  actorName: string | null;
  at: string;
}

export interface ItemDetail {
  item: ItemRow;
  movements: MovementRow[];
}

export interface DestinationRow {
  id: string;
  label: string;
  detail: string | null;
}

export interface ItemInput {
  code: string;
  nameAr: string;
  nameEn: string | null;
  kind: InventoryKind;
  unit: UnitOfMeasure;
  reorderLevel: number;
  /** Only on a new item: it becomes the first movement, and it is never edited afterwards. */
  openingBalance?: number;
}

export interface MoveInput {
  kind: 'supply' | 'issue' | 'adjustment';
  /** supply/issue: how many moved. adjustment: the counted on-hand, not a difference. */
  quantity: number;
  reason: string;
  destinationKind?: DestinationKind | null;
  destinationId?: string | null;
  note?: string | null;
}

export interface Capabilities {
  view: boolean;
  create: boolean;
  update: boolean;
  archive: boolean;
  manage: boolean;
  /**
   * Whether a movement may be recorded. Named for the action, not for a permission code: the store decides it
   * (`app.inventory_capabilities`, 0067) with the same expression its own `inventory_move` uses, so the button and
   * the function cannot disagree — and a screen never has to know that `inventory.update` is what a movement asks for.
   */
  move: boolean;
}

export const NO_CAPABILITIES: Capabilities = {
  view: false, create: false, update: false, archive: false, manage: false,
  move: false,
};

export type InventoryFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export interface InventoryRead<T> {
  ok: true;
  data: T;
}
export type InventoryResult<T> = InventoryRead<T> | { ok: false; reason: InventoryFailure; messageKey: string };

/** A refusal that names the code the server raised and the parameters its sentence needs. */
export interface InventoryRefusal {
  code: string;
  params: Record<string, string>;
}

export interface InventoryWrite {
  ok: boolean;
  reason?: 'forbidden' | 'invalid' | 'unknown' | 'error';
  /** The server's code, for a refusal. The screen translates it; nothing here writes a sentence. */
  refusal?: InventoryRefusal;
  balanceAfter?: number;
  created?: boolean;
  itemId?: string;
  code?: string;
}

export interface InventoryRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<InventoryResult<Capabilities>>;
  items(options?: { includeArchived?: boolean; onlyLow?: boolean }): Promise<InventoryResult<ItemRow[]>>;
  detail(itemId: string): Promise<InventoryResult<ItemDetail>>;
  destinations(kind: DestinationKind, query?: string): Promise<InventoryResult<DestinationRow[]>>;
  saveItem(input: ItemInput, itemId?: string | null): Promise<InventoryWrite>;
  archiveItem(itemId: string, archived: boolean): Promise<InventoryWrite>;
  move(itemId: string, input: MoveInput): Promise<InventoryWrite>;
}

function failure<T>(reason: InventoryFailure): InventoryResult<T> {
  return { ok: false, reason, messageKey: `inventory.states.${reason}` };
}

/** The refusal a Postgres error carries: `message` is the code, `detail` is its parameters as JSON. */
export function refusalFrom(message: string | null, detail: string | null): InventoryRefusal {
  let params: Record<string, string> = {};
  if (detail) {
    try {
      const parsed = JSON.parse(detail) as Record<string, unknown>;
      params = Object.fromEntries(
        Object.entries(parsed).map(([key, value]) => [key, value == null ? '' : String(value)]),
      );
    } catch {
      // A detail that is not JSON is not a parameter set; the code alone still names the refusal.
      params = {};
    }
  }
  return { code: (message ?? 'error').trim() || 'error', params };
}

export class UnconfiguredInventoryRepository implements InventoryRepository {
  readonly isConfigured = false;
  async capabilities() {
    return failure<Capabilities>('not_configured');
  }
  async items() {
    return failure<ItemRow[]>('not_configured');
  }
  async detail() {
    return failure<ItemDetail>('not_configured');
  }
  async destinations() {
    return failure<DestinationRow[]>('not_configured');
  }
  async saveItem(): Promise<InventoryWrite> {
    return { ok: false, reason: 'error' };
  }
  async archiveItem(): Promise<InventoryWrite> {
    return { ok: false, reason: 'error' };
  }
  async move(): Promise<InventoryWrite> {
    return { ok: false, reason: 'error' };
  }
}

interface ItemRowWire {
  item_id: string;
  code: string;
  name_ar: string;
  name_en: string | null;
  kind: string;
  unit_of_measure: string;
  reorder_level: string | number;
  is_archived: boolean;
  balance: string | number;
  movement_count: number;
  last_movement_at: string | null;
  is_low: boolean;
}

/** Postgres returns numeric as a string; a quantity is a number here, and the screen formats it. */
export const asNumber = (value: string | number | null | undefined): number => {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const asItem = (row: ItemRowWire): ItemRow => ({
  itemId: row.item_id,
  code: row.code,
  nameAr: row.name_ar,
  nameEn: row.name_en ?? null,
  kind: row.kind as InventoryKind,
  unit: row.unit_of_measure as UnitOfMeasure,
  reorderLevel: asNumber(row.reorder_level),
  archived: row.is_archived === true,
  balance: asNumber(row.balance),
  movementCount: Number(row.movement_count ?? 0),
  lastMovementAt: row.last_movement_at ?? null,
  isLow: row.is_low === true,
});

export class SupabaseInventoryRepository implements InventoryRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, session: data.session };
  }

  private async organization() {
    const { db, session } = await this.client();
    if (!session) return { ok: false as const, reason: 'no_session' as const };
    const { data: org, error } = await getOrganizationInFlight(db, session.user.id);
    if (error || !org) return { ok: false as const, reason: 'error' as const };
    return { ok: true as const, db, organizationId: org.id };
  }

  async capabilities(): Promise<InventoryResult<Capabilities>> {
    const context = await this.organization();
    if (!context.ok) return failure<Capabilities>(context.reason);
    // The store answers for itself (0067): one call, the same expressions its write functions use.
    const { data, error } = await context.db.rpc('inventory_capabilities');
    if (error) return failure<Capabilities>(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        view: body.view === true,
        create: body.create === true,
        update: body.update === true,
        archive: body.archive === true,
        manage: body.manage === true,
        move: body.move === true,
      },
    };
  }

  async items(options: { includeArchived?: boolean; onlyLow?: boolean } = {}): Promise<InventoryResult<ItemRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<ItemRow[]>(context.reason);
    const { data, error } = await context.db.rpc('inventory_items_list', {
      p_organization: context.organizationId,
      p_include_archived: options.includeArchived === true,
      p_only_low: options.onlyLow === true,
    });
    if (error) return failure<ItemRow[]>(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: ((data ?? []) as ItemRowWire[]).map(asItem) };
  }

  async detail(itemId: string): Promise<InventoryResult<ItemDetail>> {
    const context = await this.organization();
    if (!context.ok) return failure<ItemDetail>(context.reason);
    const { data, error } = await context.db.rpc('inventory_item_detail', { p_item: itemId });
    if (error) {
      if (error.code === '42501') return failure<ItemDetail>('forbidden');
      // `item_not_found` (0063) is a 22023, and it is not a failed read: the store answered, and the answer is that
      // there is no such item. Telling the person "the read failed" sends them looking in the wrong place.
      if (error.code === '22023') {
        return { ok: false, reason: 'error', messageKey: 'inventory.problem.item_not_found' };
      }
      return failure<ItemDetail>('error');
    }
    const body = (data ?? {}) as { item?: ItemRowWire; movements?: Record<string, unknown>[] };
    if (!body.item) return { ok: false, reason: 'error', messageKey: 'inventory.problem.item_not_found' };
    return {
      ok: true,
      data: {
        item: asItem(body.item),
        movements: (body.movements ?? []).map((row) => ({
          movementId: String(row.movement_id),
          kind: row.kind as MovementKind,
          reason: String(row.reason),
          delta: asNumber(row.delta as string | number),
          destinationKind: (row.destination_kind as DestinationKind | null) ?? null,
          destinationId: (row.destination_id as string | null) ?? null,
          destinationLabel: (row.destination_label as string | null) ?? null,
          note: (row.note as string | null) ?? null,
          actorName: (row.actor_name as string | null) ?? null,
          at: String(row.at),
        })),
      },
    };
  }

  async destinations(kind: DestinationKind, query?: string): Promise<InventoryResult<DestinationRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<DestinationRow[]>(context.reason);
    const { data, error } = await context.db.rpc('inventory_destinations', {
      p_organization: context.organizationId,
      p_kind: kind,
      p_query: query?.trim() ? query.trim() : null,
      p_limit: 20,
    });
    if (error) return failure<DestinationRow[]>(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as { destination_id: string; label: string; detail: string | null }[]).map((row) => ({
        id: row.destination_id,
        label: row.label,
        detail: row.detail ?? null,
      })),
    };
  }

  /** One place that turns a Postgres error into either a refusal with its code or a failure. */
  private write(error: { code?: string; message?: string; details?: string | null } | null, body?: unknown): InventoryWrite {
    if (!error) {
      const result = (body ?? {}) as Record<string, unknown>;
      return {
        ok: true,
        balanceAfter: result.balance_after == null ? undefined : asNumber(result.balance_after as string | number),
        created: result.created === true ? true : undefined,
        itemId: typeof result.item_id === 'string' ? result.item_id : undefined,
        code: typeof result.code === 'string' ? result.code : undefined,
      };
    }
    if (error.code === '42501') return { ok: false, reason: 'forbidden', refusal: refusalFrom(error.message ?? null, null) };
    if (error.code === '22023') return { ok: false, reason: 'invalid', refusal: refusalFrom(error.message ?? null, error.details ?? null) };
    // No SQLSTATE means the request never reached the database: a dropped network, not a refusal.
    if (!error.code) return { ok: false, reason: 'unknown' };
    return { ok: false, reason: 'error' };
  }

  async saveItem(input: ItemInput, itemId?: string | null): Promise<InventoryWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('inventory_item_save', {
      p_organization: context.organizationId,
      p_item: {
        code: input.code,
        name_ar: input.nameAr,
        name_en: input.nameEn,
        kind: input.kind,
        unit_of_measure: input.unit,
        reorder_level: String(input.reorderLevel),
        opening_balance: input.openingBalance == null ? null : String(input.openingBalance),
      },
      p_item_id: itemId ?? null,
    });
    return this.write(error, data);
  }

  async archiveItem(itemId: string, archived: boolean): Promise<InventoryWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('inventory_item_archive', { p_item: itemId, p_archived: archived });
    return this.write(error, data);
  }

  async move(itemId: string, input: MoveInput): Promise<InventoryWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('inventory_move', {
      p_item: itemId,
      p_kind: input.kind,
      p_quantity: String(input.quantity),
      p_reason: input.reason,
      p_destination_kind: input.kind === 'issue' ? (input.destinationKind ?? null) : null,
      p_destination_id: input.kind === 'issue' ? (input.destinationId ?? null) : null,
      p_note: input.note?.trim() ? input.note.trim() : null,
    });
    return this.write(error, data);
  }
}

let cached: InventoryRepository | null = null;

export function getInventoryRepository(): InventoryRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseInventoryRepository(env) : new UnconfiguredInventoryRepository();
  return cached;
}

export function setInventoryRepository(repository: InventoryRepository | null): void {
  cached = repository;
}
