import { useTranslation } from 'react-i18next';
import { useLocation, useSearchParams } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';
import { AdmissionForm } from './AdmissionForm';
import { MemberImport } from './MemberImport';
import { BulkEntry } from './BulkEntry';
import { MemberForm } from './MemberForm';

/**
 * «إضافة أعضاء»: one way in, three ways to do it.
 *
 * The bar offered «عضو جديد», «استيراد» and «الإدخال الجماعي» as three destinations. They are one act — a person
 * enters the registry — done by hand, by file, or by pasted rows, and the owner read them as three things to learn
 * (2027-01-02). They are one tab with three methods; the screens behind them are the same screens, unchanged, and
 * every old address still lands on the method it named.
 */
export type AddMethod = 'single' | 'direct' | 'import' | 'bulk';

const METHODS: AreaTab[] = [
  { key: 'single', to: '/admin/members/add?method=single', labelKey: 'memberAdd.methods.single', capability: null },
  // The administrator's own door: a person added here and now, either a scout or a leader with his post. It sits beside
  // the admissions counter rather than replacing it — an applicant from outside still comes through an application, and
  // a member this screen creates has no application behind him, which the screen says out loud (2027-01-02).
  { key: 'direct', to: '/admin/members/add?method=direct', labelKey: 'memberAdd.methods.direct', capability: null },
  { key: 'import', to: '/admin/members/add?method=import', labelKey: 'memberAdd.methods.import', capability: null },
  { key: 'bulk', to: '/admin/members/add?method=bulk', labelKey: 'memberAdd.methods.bulk', capability: null },
];

/** The method an old address names, so a bookmark to `/members/import` still opens the file import. */
const methodFromPath = (pathname: string): AddMethod | null =>
  pathname.endsWith('/members/import') ? 'import' : pathname.endsWith('/members/bulk') ? 'bulk' : null;

export function AddMethodTabs({ active }: { active: AddMethod }) {
  return <AreaTabs labelKey="memberAdd.methods.label" tabs={METHODS} active={active} />;
}

export function MemberAdd({ method }: { method?: AddMethod } = {}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const asked = method ?? methodFromPath(pathname) ?? params.get('method');
  const chosen: AddMethod = asked === 'import' || asked === 'bulk' || asked === 'direct' ? asked : 'single';

  return (
    <div className="aa-area">
      <AddMethodTabs active={chosen} />
      {chosen === 'import' ? (
        <MemberImport />
      ) : chosen === 'bulk' ? (
        <BulkEntry />
      ) : chosen === 'direct' ? (
        <>
          {/* Said before the form, not after: this member will exist without an application behind him, and a record
              that pretends otherwise is a record the office cannot reconcile with the admissions queue. */}
          <p className="mf-hint">{t('memberAdd.directNotice')}</p>
          <MemberForm />
        </>
      ) : (
        <AdmissionForm />
      )}
    </div>
  );
}
