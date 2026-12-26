import { useParams, Link } from 'react-router-dom';
import { DIRECTIONS, SCREENS, type DirectionId, type ScreenId } from './data';
import { SKINS } from './skins';
import { Screen } from './screens';

const LABELS: Record<ScreenId, string> = {
  dashboard: 'لوحة تنفيذية',
  members: 'دليل الأعضاء',
  member: 'ملف عضو',
  finance: 'مالية',
  attendance: 'حضور (موبايل)',
  parent: 'ولي أمر',
};

/**
 * The design review surface. It is a development page, not a product screen: it renders one
 * direction and one screen at a time so each can be inspected and captured at a real viewport.
 */
export function DesignPreview() {
  const params = useParams();
  const direction = (DIRECTIONS.includes(params.direction as DirectionId) ? params.direction : 'a') as DirectionId;
  const screen = (SCREENS.includes(params.screen as ScreenId) ? params.screen : 'dashboard') as ScreenId;
  const skin = SKINS[direction];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: 'var(--as-paper)' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
          padding: '10px 16px',
          background: 'var(--as-surface)',
          borderBlockEnd: '1px solid var(--as-line)',
          fontSize: 13,
        }}
      >
        <strong style={{ marginInlineEnd: 8 }}>مراجعة التصميم</strong>
        {DIRECTIONS.map((id) => (
          <Link
            key={id}
            to={`/design/${id}/${screen}`}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              textDecoration: 'none',
              color: id === direction ? 'var(--as-on-primary)' : 'var(--as-ink-2)',
              background: id === direction ? 'var(--as-primary)' : 'transparent',
              border: '1px solid var(--as-line)',
            }}
          >
            {SKINS[id].label}
          </Link>
        ))}
        <span style={{ width: 12 }} />
        {SCREENS.map((id) => (
          <Link
            key={id}
            to={`/design/${direction}/${id}`}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              textDecoration: 'none',
              color: id === screen ? 'var(--as-primary)' : 'var(--as-ink-3)',
              border: `1px solid ${id === screen ? 'var(--as-primary-soft-2)' : 'transparent'}`,
              background: id === screen ? 'var(--as-primary-soft)' : 'transparent',
            }}
          >
            {LABELS[id]}
          </Link>
        ))}
        <span style={{ marginInlineStart: 'auto', fontSize: 12, color: 'var(--as-ink-3)' }}>بيانات تجريبية</span>
      </div>
      <div style={{ flex: 1, padding: direction === 'b' ? '16px 20px' : '32px 28px' }}>
        <div style={{ maxWidth: direction === 'a' ? 1080 : 1180, marginInline: 'auto' }}>
          <Screen screen={screen} skin={skin} />
          <p style={{ marginBlockStart: 32, fontSize: 12, color: 'var(--as-ink-3)' }}>{skin.note}</p>
        </div>
      </div>
    </div>
  );
}
