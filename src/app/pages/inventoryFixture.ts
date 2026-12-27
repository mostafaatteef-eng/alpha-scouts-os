/**
 * The fixed store the three preview screens are reviewed over.
 *
 * It is one fixture for all three, because they are one module: an item created on the item screen must appear on the
 * movement screen and in the low-stock list, or the preview would show three screens that disagree with each other.
 * Nothing here reaches a production bundle: the registry is registered only in a development build, and the bundle
 * check fails if it is.
 */
import type { InventoryWrite } from '../../core/inventory';
import type {
  Capabilities,
  DestinationKind,
  DestinationRow,
  InventoryRepository,
  ItemDetail,
  ItemRow,
  ItemInput,
  MovementRow,
  MoveInput,
} from '../../core/inventory';

const MEMBERS: DestinationRow[] = [
  { id: 'mb-01', label: 'أحمد علي', detail: 'AS-0001' },
  { id: 'mb-02', label: 'محمود سيد', detail: 'AS-0002' },
  { id: 'mb-03', label: 'يوسف حسن', detail: 'AS-0003' },
];

const UNITS: DestinationRow[] = [
  { id: 'u-1', label: 'وحدة الكشافة', detail: 'U-01' },
  { id: 'u-2', label: 'وحدة الجوالة', detail: 'U-02' },
];

const MEETINGS: DestinationRow[] = [
  { id: 'm-1', label: 'اجتماع الوحدة الأسبوعي', detail: '2027-03-05' },
  { id: 'm-2', label: 'اجتماع التحضير للمعسكر', detail: '2027-02-26' },
];

const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

interface FixtureItem {
  item: ItemRow;
  movements: MovementRow[];
}

const SEED: FixtureItem[] = [
  {
    item: {
      itemId: 'it-1', code: 'UNI-001', nameAr: 'قميص كشافة', nameEn: 'Scout shirt', kind: 'uniform',
      unit: 'piece', reorderLevel: 20, archived: false, balance: 12, movementCount: 3, lastMovementAt: daysAgo(2), isLow: true,
    },
    movements: [
      { movementId: 'mv-3', kind: 'issue', reason: 'issue', delta: -8, destinationKind: 'member', destinationId: 'mb-01', destinationLabel: 'أحمد علي', note: 'صرف لمخيم الوحدة', actorName: 'مصطفى عاطف', at: daysAgo(2) },
      { movementId: 'mv-2', kind: 'supply', reason: 'donation', delta: 10, destinationKind: null, destinationId: null, destinationLabel: null, note: 'تبرع من مجلس الآباء', actorName: 'مصطفى عاطف', at: daysAgo(9) },
      { movementId: 'mv-1', kind: 'opening', reason: 'opening', delta: 10, destinationKind: null, destinationId: null, destinationLabel: null, note: null, actorName: 'مصطفى عاطف', at: daysAgo(30) },
    ],
  },
  {
    item: {
      itemId: 'it-2', code: 'UNI-002', nameAr: 'باندانا', nameEn: 'Neckerchief', kind: 'uniform',
      unit: 'piece', reorderLevel: 15, archived: false, balance: 24, movementCount: 1, lastMovementAt: daysAgo(30), isLow: false,
    },
    movements: [
      { movementId: 'mv-4', kind: 'opening', reason: 'opening', delta: 24, destinationKind: null, destinationId: null, destinationLabel: null, note: null, actorName: 'مصطفى عاطف', at: daysAgo(30) },
    ],
  },
  {
    item: {
      itemId: 'it-3', code: 'TLS-010', nameAr: 'حبل إنقاذ', nameEn: 'Rescue rope', kind: 'tools',
      unit: 'metre', reorderLevel: 50, archived: false, balance: 35, movementCount: 2, lastMovementAt: daysAgo(4), isLow: true,
    },
    movements: [
      { movementId: 'mv-5', kind: 'issue', reason: 'issue', delta: -15, destinationKind: 'meeting', destinationId: 'm-2', destinationLabel: 'اجتماع التحضير للمعسكر', note: null, actorName: 'مصطفى عاطف', at: daysAgo(4) },
      { movementId: 'mv-6', kind: 'opening', reason: 'opening', delta: 50, destinationKind: null, destinationId: null, destinationLabel: null, note: null, actorName: 'مصطفى عاطف', at: daysAgo(30) },
    ],
  },
  {
    item: {
      itemId: 'it-4', code: 'SUP-020', nameAr: 'أقلام تلوين', nameEn: 'Colouring pens', kind: 'supplies',
      unit: 'box', reorderLevel: 6, archived: false, balance: 9, movementCount: 1, lastMovementAt: daysAgo(30), isLow: false,
    },
    movements: [
      { movementId: 'mv-7', kind: 'opening', reason: 'opening', delta: 9, destinationKind: null, destinationId: null, destinationLabel: null, note: null, actorName: 'مصطفى عاطف', at: daysAgo(30) },
    ],
  },
  {
    item: {
      itemId: 'it-5', code: 'UNI-003', nameAr: 'حزام كشافة (موديل قديم)', nameEn: 'Belt (old model)', kind: 'uniform',
      unit: 'piece', reorderLevel: 5, archived: true, balance: 3, movementCount: 1, lastMovementAt: daysAgo(60), isLow: false,
    },
    movements: [
      { movementId: 'mv-8', kind: 'opening', reason: 'opening', delta: 3, destinationKind: null, destinationId: null, destinationLabel: null, note: null, actorName: 'مصطفى عاطف', at: daysAgo(60) },
    ],
  },
];

const CAPABILITIES: Capabilities = { view: true, create: true, update: true, archive: true, manage: true, move: true };

export function createInventoryFixture(options: { capabilities?: Partial<Capabilities> } = {}): InventoryRepository {
  const store: FixtureItem[] = SEED.map((entry) => ({
    item: { ...entry.item },
    movements: entry.movements.map((movement) => ({ ...movement })),
  }));
  const capabilities: Capabilities = { ...CAPABILITIES, ...options.capabilities };
  let counter = 100;

  const low = (item: ItemRow) => !item.archived && item.balance < item.reorderLevel;

  return {
    isConfigured: true,
    async capabilities() {
      return { ok: true, data: capabilities };
    },
    async items(query = {}) {
      const rows = store
        .map((entry) => ({ ...entry.item, isLow: low(entry.item), movementCount: entry.movements.length }))
        .filter((row) => (query.includeArchived ? true : !row.archived))
        .filter((row) => (query.onlyLow ? row.isLow : true));
      return { ok: true, data: rows };
    },
    async detail(itemId: string) {
      const found = store.find((entry) => entry.item.itemId === itemId);
      if (!found) return { ok: false as const, reason: 'error' as const, messageKey: 'inventory.states.error' };
      const detail: ItemDetail = {
        item: { ...found.item, isLow: low(found.item), movementCount: found.movements.length },
        movements: found.movements.map((movement) => ({ ...movement })),
      };
      return { ok: true as const, data: detail };
    },
    async destinations(kind: DestinationKind, query?: string) {
      const source = kind === 'member' ? MEMBERS : kind === 'unit' ? UNITS : MEETINGS;
      const term = (query ?? '').trim();
      const rows = term === '' ? source : source.filter((row) => row.label.includes(term));
      return { ok: true as const, data: rows };
    },
    async saveItem(input: ItemInput, itemId?: string | null) {
      const existing = itemId ? store.find((entry) => entry.item.itemId === itemId) : undefined;
      if (existing) {
        existing.item = { ...existing.item, ...input, nameEn: input.nameEn, itemId: existing.item.itemId };
        existing.item.balance = existing.movements.reduce((sum, movement) => sum + movement.delta, 0);
        return { ok: true as const, created: false, itemId: existing.item.itemId, code: input.code };
      }
      const created: FixtureItem = {
        item: {
          itemId: `it-${++counter}`, code: input.code, nameAr: input.nameAr, nameEn: input.nameEn,
          kind: input.kind, unit: input.unit, reorderLevel: input.reorderLevel, archived: false,
          balance: input.openingBalance ?? 0, movementCount: 0, lastMovementAt: null, isLow: false,
        },
        movements: [],
      };
      if ((input.openingBalance ?? 0) > 0) {
        created.movements.push({
          movementId: `mv-${++counter}`, kind: 'opening', reason: 'opening', delta: input.openingBalance ?? 0,
          destinationKind: null, destinationId: null, destinationLabel: null, note: null,
          actorName: 'مصطفى عاطف', at: new Date().toISOString(),
        });
      }
      store.push(created);
      return { ok: true as const, created: true, itemId: created.item.itemId, code: input.code };
    },
    async archiveItem(itemId: string, archived: boolean) {
      const found = store.find((entry) => entry.item.itemId === itemId);
      if (!found) return { ok: false as const, reason: 'invalid' as const, refusal: { code: 'item_not_found', params: {} } };
      found.item = { ...found.item, archived };
      return { ok: true as const };
    },
    async move(itemId: string, input: MoveInput): Promise<InventoryWrite> {
      const found = store.find((entry) => entry.item.itemId === itemId);
      if (!found) return { ok: false as const, reason: 'invalid' as const, refusal: { code: 'item_not_found', params: {} } };
      const balance = found.movements.reduce((sum, movement) => sum + movement.delta, 0);
      const delta = input.kind === 'supply' ? input.quantity : input.kind === 'issue' ? -input.quantity : input.quantity - balance;
      // The one refusal the preview must be able to show: an issue larger than the shelf.
      if (delta < 0 && balance + delta < 0) {
        return {
          ok: false as const,
          reason: 'invalid' as const,
          refusal: {
            code: 'insufficient_stock',
            params: {
              item: found.item.code,
              available: String(balance),
              requested: String(-delta),
              unit_of_measure: found.item.unit,
            },
          },
        };
      }
      if (input.kind === 'issue' && (!input.destinationKind || !input.destinationId)) {
        return { ok: false as const, reason: 'invalid' as const, refusal: { code: 'destination_required', params: {} } };
      }
      const label =
        input.destinationKind === 'member'
          ? MEMBERS.find((row) => row.id === input.destinationId)?.label ?? null
          : input.destinationKind === 'unit'
            ? UNITS.find((row) => row.id === input.destinationId)?.label ?? null
            : input.destinationKind === 'meeting'
              ? MEETINGS.find((row) => row.id === input.destinationId)?.label ?? null
              : null;
      found.movements = [
        {
          movementId: `mv-${++counter}`, kind: input.kind, reason: input.reason, delta,
          destinationKind: input.destinationKind ?? null, destinationId: input.destinationId ?? null,
          destinationLabel: label, note: input.note ?? null, actorName: 'مصطفى عاطف', at: new Date().toISOString(),
        },
        ...found.movements,
      ];
      found.item = { ...found.item, balance: balance + delta };
      return { ok: true as const, balanceAfter: balance + delta };
    },
  };
}
