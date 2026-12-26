import { formatNumber } from '../core/format';
import { DATA } from './data';
import { money, pct, type Skin } from './skins';

/** The six screens, written once against the skin primitives so all three directions carry
 *  the same content and the same functional requirements. */
export function Screen({ screen, skin }: { screen: string; skin: Skin }) {
  const { Page, Stats, Panel, Table, Badge, Meter } = skin;

  if (screen === 'dashboard') {
    return (
      <Page title="لوحة المتابعة" subtitle={`${DATA.org.nameAr} · موسم ${DATA.org.season}`}>
        <Stats
          items={[
            { label: 'الأعضاء النشطون', value: formatNumber(DATA.kpis.members) },
            { label: 'الفرق', value: formatNumber(DATA.kpis.units) },
            { label: 'حضور الشهر', value: pct(DATA.kpis.attendanceRate) },
            { label: 'محصّل هذا الموسم', value: money(DATA.kpis.collectedMinor) },
          ]}
        />
        <Panel title="الفرق الأقل حضورًا" action="عرض الكل">
          <Table
            headers={['الفرقة', 'المرحلة', 'الأعضاء', 'الحضور']}
            numeric={[2, 3]}
            rows={[
              ['كشافة أ 2', 'الكشافة', '28', <Meter key="1" value={0.42} />],
              ['مرشدات ب 1', 'المرشدات', '31', <Meter key="2" value={0.71} />],
              ['أشبال أ 1', 'الأشبال', '32', <Meter key="3" value={0.88} />],
            ]}
          />
        </Panel>
        <Panel title="متأخرات" action="كشف الحساب">
          <Table
            headers={['البيان', 'المبلغ', 'الحالة']}
            numeric={[1]}
            rows={[
              ['اشتراكات متبقية — ديسمبر', money(DATA.kpis.outstandingMinor), <Badge key="a" tone="warn">متابعة</Badge>],
              ['مستحقات رحلة نصف اليوم', money(480000), <Badge key="b" tone="good">مسدد</Badge>],
            ]}
          />
        </Panel>
      </Page>
    );
  }

  if (screen === 'members') {
    return (
      <Page title="سجل الأعضاء" subtitle="ما يظهر لك محدود بصلاحيتك">
        <Stats items={[{ label: 'إجمالي', value: formatNumber(DATA.kpis.members) }, { label: 'نشط', value: '962' }, { label: 'طلبات', value: '14' }]} />
        <Panel title="الأعضاء" action="تصفية">
          <Table
            headers={['الاسم', 'رقم العضوية', 'المرحلة', 'الفرقة', 'الحالة', 'الحضور']}
            numeric={[1, 5]}
            rows={DATA.members.map((member) => [
              member.name,
              member.code,
              member.stage,
              member.unit,
              <Badge key={member.code} tone={member.status === 'نشط' ? 'good' : member.status === 'موقوف' ? 'bad' : 'neutral'}>
                {member.status}
              </Badge>,
              pct(member.attendance),
            ])}
          />
        </Panel>
      </Page>
    );
  }

  if (screen === 'member') {
    const p = DATA.profile;
    return (
      <Page title={p.name} subtitle={`${p.stage} · ${p.unit} · ${p.code}`}>
        <Stats
          items={[
            { label: 'الحضور', value: pct(p.attendance) },
            { label: 'الشارات', value: formatNumber(p.badges) },
            { label: 'الاشتراك', value: p.duesPaid ? 'مسدد' : 'متأخر' },
            { label: 'تاريخ الانضمام', value: p.joined },
          ]}
        />
        <Panel title="بيانات ولي الأمر">
          <Table
            headers={['الاسم', 'الهاتف', 'الصفة']}
            rows={[[p.guardian, p.phone, 'الأب']]}
          />
        </Panel>
        <Panel title="آخر الأنشطة">
          <Table
            headers={['النشاط', 'التاريخ', 'الحالة']}
            rows={[
              ['اجتماع أسبوعي', '2026-12-19', <Badge key="1" tone="good">حاضر</Badge>],
              ['رحلة نصف اليوم', '2026-12-12', <Badge key="2" tone="good">حاضر</Badge>],
              ['ورشة إسعافات', '2026-12-05', <Badge key="3" tone="warn">بعذر</Badge>],
            ]}
          />
        </Panel>
      </Page>
    );
  }

  if (screen === 'finance') {
    const f = DATA.finance;
    return (
      <Page title="المالية" subtitle="أرصدة وحركة الشهر">
        <Stats
          items={[
            ...f.accounts.map((account) => ({ label: account.name, value: money(account.balanceMinor) })),
            { label: 'إيراد الشهر', value: money(f.month.incomeMinor) },
            { label: 'مصروف الشهر', value: money(f.month.expenseMinor) },
          ]}
        />
        <Panel title="حركة الشهر" action="تصدير">
          <Table
            headers={['التاريخ', 'البيان', 'المبلغ', 'الاتجاه']}
            numeric={[2]}
            rows={f.transactions.map((entry) => [
              entry.date,
              entry.label,
              money(entry.amountMinor),
              <Badge key={entry.label} tone={entry.direction === 'in' ? 'good' : 'neutral'}>
                {entry.direction === 'in' ? 'وارد' : 'صادر'}
              </Badge>,
            ])}
          />
        </Panel>
      </Page>
    );
  }

  if (screen === 'attendance') {
    const a = DATA.attendance;
    return (
      <Page title="تحضير الاجتماع" subtitle={`${a.unit} · ${a.when}`}>
        <Stats items={[{ label: 'الحاضرون', value: '5' }, { label: 'متأخر', value: '1' }, { label: 'بعذر', value: '1' }, { label: 'غائب', value: '1' }]} />
        <Panel title={a.title} action="حفظ">
          <Table
            headers={['العضو', 'الحالة']}
            rows={a.members.map((member) => [
              member.name,
              <Badge key={member.name} tone={member.state === 'حاضر' ? 'good' : member.state === 'غائب' ? 'bad' : 'warn'}>
                {member.state}
              </Badge>,
            ])}
          />
        </Panel>
      </Page>
    );
  }

  const parent = DATA.parent;
  return (
    <Page title="أبنائي" subtitle={parent.guardian}>
      <Panel title="الأبناء">
        <Table
          headers={['الاسم', 'رقم العضوية', 'المرحلة', 'الحضور', 'الاشتراك']}
          numeric={[1, 3]}
          rows={parent.children.map((child) => [
            child.name,
            child.code,
            child.stage,
            pct(child.attendance),
            <Badge key={child.code} tone={child.dues === 'مسدد' ? 'good' : 'warn'}>
              {child.dues}
            </Badge>,
          ])}
        />
      </Panel>
      <Panel title="القادم">
        <Table
          headers={['النشاط', 'الموعد', 'المطلوب']}
          rows={[[parent.nextEvent.title, parent.nextEvent.when, parent.nextEvent.needsConsent ? 'موافقة مطلوبة' : 'لا شيء']]}
        />
      </Panel>
    </Page>
  );
}
