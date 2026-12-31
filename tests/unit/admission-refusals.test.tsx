import { beforeAll, describe, expect, it } from 'vitest';
import { initI18n } from '../../src/app/i18n';
import { SupabaseAdmissionRepository } from '../../src/core/admission';

/**
 * The server refuses in words — `unit_required`, `unit_not_in_stage`, a duplicate serial — and the screen used to
 * answer every one of them with «تعذّر إتمام العملية». These are the words that must reach the person instead.
 */
const refusalOf = (error: { code?: string; message?: string } | null) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (SupabaseAdmissionRepository as any).refusal(error);

describe('admission refusals are read, not flattened', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('a missing unit is named as a missing unit', () => {
    const refusal = refusalOf({ code: '22023', message: 'unit_required' });
    expect(refusal.detail).toBe('unit_required');
    expect(refusal.messageKey).toBe('admission.errors.unit_required');
  });

  it('a unit outside the stage is named as that', () => {
    const refusal = refusalOf({ code: '22023', message: 'unit_not_in_stage' });
    expect(refusal.detail).toBe('unit_not_in_stage');
  });

  it('a duplicate is named as a duplicate', () => {
    const refusal = refusalOf({ code: '23505', message: 'duplicate key value violates unique constraint' });
    expect(refusal.detail).toBe('duplicate_certificate');
  });

  it('a refusal nobody named keeps the generic sentence, so the screen never invents a reason', () => {
    const refusal = refusalOf({ code: '22023', message: 'something_else_entirely' });
    expect(refusal.detail).toBeUndefined();
    expect(refusal.messageKey).toBe('admission.states.error');
  });

  it('a permission refusal is still a permission refusal', () => {
    expect(refusalOf({ code: '42501', message: 'not allowed' }).reason).toBe('forbidden');
  });
});
