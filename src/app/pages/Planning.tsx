import { useLocation, useSearchParams } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';
import { UnitDistribution } from './UnitDistribution';
import { Appointments } from './Appointments';

/**
 * «التوزيع والتعيينات»: one tab, two halves of the same question.
 *
 * The bar offered «التوزيع» (who sits in which unit) and «التعيينات» (who holds which post, where, for how long) as two
 * destinations. They answer one question about one roster — where each person belongs — so the owner put them in one
 * tab with a method bar (2027-01-02). The two screens are unchanged, and every old address still opens its own half.
 */
export type PlanningMethod = 'distribution' | 'appointments';

const METHODS: AreaTab[] = [
  { key: 'distribution', to: '/admin/members/distribution', labelKey: 'planning.methods.distribution', capability: 'members' },
  { key: 'appointments', to: '/admin/appointments', labelKey: 'planning.methods.appointments', capability: 'organization' },
];

/** The half an old address names: `/admin/appointments` is the posts, everything else is the distribution. */
const methodFromPath = (pathname: string): PlanningMethod =>
  pathname.endsWith('/appointments') ? 'appointments' : 'distribution';

export function Planning({ method }: { method?: PlanningMethod } = {}) {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const asked = method ?? methodFromPath(pathname);
  const chosen: PlanningMethod = asked === 'appointments' || params.get('method') === 'appointments' ? 'appointments' : 'distribution';

  return (
    <div className="aa-area">
      <AreaTabs labelKey="planning.methods.label" tabs={METHODS} active={chosen} />
      {chosen === 'appointments' ? <Appointments /> : <UnitDistribution />}
    </div>
  );
}
