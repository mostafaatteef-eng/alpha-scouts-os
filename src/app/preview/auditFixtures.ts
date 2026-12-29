/**
 * Fixed fixtures for the audit log preview.
 *
 * Rows shaped exactly as `app.audit_page` returns them: an action from the trigger, the module the mapping gives it,
 * an actor with a name, and the fields that differ. The date filter is applied against `at`, and the module filter
 * against `module`, so a filter that does nothing shows up here rather than in the owner's hands.
 */
import type { AuditModuleCount, AuditPage, AuditRepository, AuditRead, AuditRow } from '../../core/audit';

const rows: AuditRow[] = [
  {
    id: 5252, at: '2026-12-29T06:12:00.000Z', action: 'update', entityType: 'members', entityId: '8a1f1f70-1c2e-4b0e-9a10-1f1a2b3c4d5e',
    module: 'members', actorId: 'p-1', actorName: 'منى عبد الرحمن',
    fields: ['unit_id', 'status'],
  },
  {
    id: 5251, at: '2026-12-29T05:40:00.000Z', action: 'insert', entityType: 'transactions', entityId: '3f2c9d10-77aa-4c31-9c22-55e0a1b2c3d4',
    module: 'finance', actorId: 'p-2', actorName: 'أحمد فؤاد',
    fields: ['amount_minor', 'category', 'direction'],
  },
  {
    id: 5250, at: '2026-12-28T19:05:00.000Z', action: 'update', entityType: 'user_roles', entityId: '6d5e4c3b-2a19-4f80-8e70-0a1b2c3d4e5f',
    module: 'access', actorId: 'p-1', actorName: 'منى عبد الرحمن',
    fields: ['expires_on'],
  },
  {
    id: 5249, at: '2026-12-28T17:31:00.000Z', action: 'insert', entityType: 'units', entityId: '9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    module: 'organization', actorId: 'p-3', actorName: 'خالد سعيد',
    fields: ['code', 'name_ar', 'section_id'],
  },
  {
    id: 5248, at: '2026-12-27T11:00:00.000Z', action: 'delete', entityType: 'applications', entityId: '2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
    module: 'applications', actorId: null, actorName: null,
    fields: ['status'],
  },
];

export function makeAuditRepository(): AuditRepository {
  return {
    isConfigured: true,
    async modules(): Promise<AuditRead<AuditModuleCount[]>> {
      const counts = new Map<string, number>();
      for (const row of rows) counts.set(row.module, (counts.get(row.module) ?? 0) + 1);
      return {
        ok: true,
        data: [...counts.entries()].map(([module, count]) => ({ module, rows: count }))
          .sort((a, b) => b.rows - a.rows || a.module.localeCompare(b.module)),
      };
    },
    async page(filter): Promise<AuditRead<AuditPage>> {
      const from = filter.from ? Date.parse(`${filter.from}T00:00:00+02:00`) : null;
      const to = filter.to ? Date.parse(`${filter.to}T23:59:59.999+02:00`) : null;
      const matched = rows.filter((row) => {
        const at = Date.parse(row.at);
        if (filter.module && row.module !== filter.module) return false;
        if (from !== null && at < from) return false;
        if (to !== null && at > to) return false;
        return true;
      });
      const offset = filter.offset ?? 0;
      const limit = filter.limit ?? 100;
      return { ok: true, data: { total: matched.length, rows: matched.slice(offset, offset + limit) } };
    },
  };
}
