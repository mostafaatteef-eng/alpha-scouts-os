/**
 * Development harness for the empty screens: the three marks beside the state they replaced.
 *
 * The old one is drawn here exactly as the members screen drew it — a stock glyph and a title — so the comparison is
 * side by side rather than remembered.
 */
import { Users } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';

export function EmptyStatesPreview() {
  return (
    <div style={{ display: 'grid', gap: 18, padding: 16 }}>
      <section style={{ border: '1px solid var(--as-line-soft)', borderRadius: 12, background: 'var(--as-surface)' }}>
        <div className="as-state" style={{ padding: 28 }}>
          <Users aria-hidden="true" className="as-state__icon" />
          <div className="as-state__title">لا يوجد أعضاء بعد — قبل</div>
        </div>
      </section>
      <section style={{ border: '1px solid var(--as-line-soft)', borderRadius: 12, background: 'var(--as-surface)' }}>
        <EmptyState
          mark="roster"
          title="لا يوجد أعضاء بعد"
          hint="الأعضاء اللي تنضاف للفرق هتظهر هنا بالاسم والفرقة والمرحلة، وتقدر تفتح أي عضو وتشوف ملفه."
          action={{ label: 'أضف عضوًا', onClick: () => undefined }}
        />
      </section>
      <section style={{ border: '1px solid var(--as-line-soft)', borderRadius: 12, background: 'var(--as-surface)' }}>
        <EmptyState
          mark="ledger"
          title="مفيش فواتير في الشهر ده"
          hint="كل فاتورة بتتصدر هتظهر هنا بمبلغها وحالتها، والمتأخر منها بيتحسب لوحده."
        />
      </section>
      <section style={{ border: '1px solid var(--as-line-soft)', borderRadius: 12, background: 'var(--as-surface)' }}>
        <EmptyState
          mark="calendar"
          title="مفيش اجتماعات في الأسبوع ده"
          hint="الاجتماعات والأنشطة بتظهر هنا بالتاريخ، وتقدر تفتح أي واحد وتشوف أجندته."
        />
      </section>
    </div>
  );
}
