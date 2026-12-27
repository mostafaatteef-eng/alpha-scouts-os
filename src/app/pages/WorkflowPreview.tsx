/** Development harness for the workflow screen: the real component over a fixed repository. */
import { setWorkflowRepository, type Workflow, type WorkflowRepository, type WorkflowVersion } from '../../core/workflow';
import { WorkflowSettings } from './WorkflowSettings';

const workflow: Workflow = {
  edges: [
    { from: 'draft', to: 'approved', permission: 'configuration.publish', labelAr: 'اعتماد' },
    { from: 'approved', to: 'open', permission: 'activities.create', labelAr: 'فتح التسجيل' },
    { from: 'open', to: 'closed', permission: 'activities.create', labelAr: 'إغلاق' },
    { from: 'open', to: 'cancelled', permission: 'configuration.publish', labelAr: 'إلغاء' },
  ],
  selfApprovalAllowed: false,
  autoClose: { enabled: true, daysAfterEnd: 2 },
};

// One revision, one version: the database holds `unique (definition_id, revision)`, so a fixture that showed the same
// number twice would be showing a state the product cannot reach.
const versions: WorkflowVersion[] = [
  { id: 'w-3', revision: 3, status: 'published', changeReason: 'منع الاعتماد الذاتي', createdAt: '2026-12-27T00:10:00Z', isActive: true, workflow },
  { id: 'w-2', revision: 2, status: 'superseded', changeReason: 'قبل منع الاعتماد الذاتي', createdAt: '2026-12-26T21:00:00Z', isActive: false, workflow },
  { id: 'w-1', revision: 1, status: 'superseded', changeReason: 'أول وركفلو', createdAt: '2026-12-26T20:00:00Z', isActive: false, workflow },
];

const fixture: WorkflowRepository = {
  isConfigured: true,
  async read() {
    return { ok: true as const, published: true, workflow, from: null, moves: [] };
  },
  async versions() {
    return { ok: true as const, versions };
  },
  async propose() {
    return { ok: true as const, id: 'w-3' };
  },
  async publish() {
    return { ok: true as const };
  },
  async move() {
    return { ok: true as const, changed: true };
  },
};

export function WorkflowPreview() {
  setWorkflowRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <WorkflowSettings />
    </div>
  );
}
