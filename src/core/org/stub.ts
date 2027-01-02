import type { OrgRepository } from './index';

/**
 * The write half of the organisation repository, as a no-op.
 *
 * The dev harnesses stub `load()` with fixture data; they do not need write behaviour, but the interface
 * must stay satisfied as it grows. Keeping the stub in one place means adding a write method does not
 * break five preview screens.
 */
export const NO_ORG_WRITES: Pick<
  OrgRepository,
  'chart' | 'stages' | 'createSection' | 'createUnit' | 'createPatrol' | 'archiveUnit' | 'restoreUnit' | 'moveUnit' | 'archiveSection'
> = {
  async chart() {
    return {
      ok: true,
      chart: { organization: null, sections: [] },
      capabilities: {
        canCreate: false, canArchive: false, canAssign: false, canUpdate: false,
        archive: () => false, assign: () => false, update: () => false,
      },
    };
  },
  async stages() {
    return { ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' };
  },
  async createSection() {
    return { ok: false, reason: 'not_configured', message: 'org.states.notConfigured' };
  },
  async createUnit() {
    return { ok: false, reason: 'not_configured', message: 'org.states.notConfigured' };
  },
  async createPatrol() {
    return { ok: false, reason: 'not_configured', message: 'org.states.notConfigured' };
  },
  async archiveUnit() {
    return { ok: false, reason: 'not_configured', message: 'org.states.notConfigured' };
  },
  async restoreUnit() {
    return { ok: false, reason: 'not_configured', message: 'org.states.notConfigured' };
  },
  async moveUnit() {
    return { ok: false, reason: 'not_configured', message: 'org.states.notConfigured' };
  },
  async archiveSection() {
    return { ok: false, reason: 'not_configured', message: 'org.states.notConfigured' };
  },
};
