import { describe, expect, it } from 'vitest';
import { permissionLabelAr } from '../../src/core/permissions/labels';

/**
 * A permission code is `module.action`, so its Arabic sentence is composed, not typed out per code. What matters: the
 * sentence exists for the codes the catalogue holds, and the function says "I do not know" instead of guessing.
 */
describe('a permission code in Arabic', () => {
  it('writes the sentence for a code the catalogue holds', () => {
    expect(permissionLabelAr('activities.update')).toBe('تعديل الأنشطة');
    expect(permissionLabelAr('members.create')).toBe('إنشاء الأعضاء');
    expect(permissionLabelAr('attendance.view')).toBe('عرض الحضور');
    expect(permissionLabelAr('organization.assign')).toBe('إسناد الهيكل التنظيمي');
  });

  it('says nothing rather than guessing for a code it does not hold', () => {
    expect(permissionLabelAr('activities.dance')).toBeNull();
    expect(permissionLabelAr('spaceships.view')).toBeNull();
    expect(permissionLabelAr('activities')).toBeNull();
    expect(permissionLabelAr('')).toBeNull();
  });

  it('writes no Latin letter into an Arabic sentence', () => {
    const codes = ['view', 'create', 'update', 'archive', 'submit', 'review', 'approve', 'reject', 'export', 'assign', 'manage']
      .map((action) => `activities.${action}`);
    for (const code of codes) {
      expect(permissionLabelAr(code), code).not.toMatch(/[A-Za-z]/);
    }
  });
});
