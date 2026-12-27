/** Development harness for the import screen: fixed answers, so the preview and the write can be seen without a file. */
import { setImportRepository, type ImportRepository } from '../../core/import';
import { MemberImport } from './MemberImport';

const fixture: ImportRepository = {
  isConfigured: true,
  async preview(rows) {
    return {
      ok: true as const,
      data: {
        rows: rows.length,
        valid: rows.length - 2,
        invalid: 2,
        errors: [
          { row: 4, problems: [{ code: 'unit_not_in_section', params: { unit: 'B-9', section: 'north-1' } }] },
          {
            row: 7,
            problems: [
              { code: 'stage_not_found', params: { stage: 'ashbal2' } },
              { code: 'gender_not_stage', params: { stage: 'ashbal' } },
            ],
          },
        ],
        clean: [],
        statusCounts: { active: rows.length - 2, applicant: 0, suspended: 0, alumni: 0, withdrawn: 0 },
        capacity: {},
      },
    };
  },
  async commit() {
    return { ok: true as const, data: { importId: 'imp-7f3a91c2-4d0e-4b21-9c11-6a2b1f0e5d33', inserted: 22, guardians: 18 } };
  },
  async batches() {
    return {
      ok: true as const,
      data: [
        { importId: 'imp-7f3a91c2-4d0e-4b21-9c11-6a2b1f0e5d33', filename: 'roster.xlsx', rowCount: 24, insertedCount: 24, status: 'committed', createdAt: '2026-12-27T03:10:00Z' },
        { importId: 'imp-1b2c3d4e-5f60-4718-9a2b-3c4d5e6f7a8b', filename: 'applicants.csv', rowCount: 9, insertedCount: 9, status: 'undone', createdAt: '2026-12-26T19:40:00Z' },
      ],
    };
  },
  async undo() {
    return { ok: true as const, data: { removedMembers: 24, removedGuardians: 18 } };
  },
};

export function MemberImportPreview() {
  setImportRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MemberImport />
    </div>
  );
}
