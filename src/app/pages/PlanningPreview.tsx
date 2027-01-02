/**
 * Development harness for «التوزيع والتعيينات»: the members bar, the method bar, and the two screens behind it, each
 * with the fixtures its own preview already carries. Fixed rows, not a live read.
 */
import { MembersTabs } from './MembersTabs';
import { AreaTabs } from './AreaTabs';
import { UnitDistributionPreview } from './UnitDistributionPreview';
import { AppointmentsPreview } from './AppointmentsPreview';
import type { PlanningMethod } from './Planning';

const METHODS = [
  { key: 'distribution', to: '/admin/members/distribution', labelKey: 'planning.methods.distribution', capability: null },
  { key: 'appointments', to: '/admin/appointments', labelKey: 'planning.methods.appointments', capability: null },
];

const asked = (): PlanningMethod => {
  const query = window.location.hash.split('?')[1] ?? '';
  return new URLSearchParams(query).get('method') === 'appointments' ? 'appointments' : 'distribution';
};

export function PlanningPreview() {
  const method = asked();
  return (
    <>
      <MembersTabs at="/admin/members/distribution" />
      <div className="aa-area">
        <AreaTabs labelKey="planning.methods.label" tabs={METHODS} active={method} />
        {method === 'appointments' ? <AppointmentsPreview /> : <UnitDistributionPreview />}
      </div>
    </>
  );
}
