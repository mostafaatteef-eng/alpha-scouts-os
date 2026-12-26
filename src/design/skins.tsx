import type { ReactElement, ReactNode } from 'react';
import { formatMoneyMinor, formatNumber } from '../core/format';

/** The primitives a direction must provide. Screens compose these and stay skin-agnostic. */
export interface Skin {
  id: 'a' | 'b' | 'c';
  label: string;
  note: string;
  Page: (props: { title: string; subtitle?: string; children: ReactNode }) => ReactElement;
  Stats: (props: { items: { label: string; value: string; hint?: string }[] }) => ReactElement;
  Panel: (props: { title?: string; action?: string; children: ReactNode }) => ReactElement;
  Table: (props: { headers: string[]; rows: (string | ReactNode)[][]; numeric?: number[] }) => ReactElement;
  Badge: (props: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' }) => ReactElement;
  Meter: (props: { value: number; label?: string }) => ReactElement;
}

const money = (minor: number) => formatMoneyMinor(minor).replace('EGP', 'ج.م');
const pct = (value: number) => `${formatNumber(Math.round(value * 100))}%`;

const tones = {
  neutral: { bg: 'var(--as-surface-3)', fg: 'var(--as-ink-2)' },
  good: { bg: 'var(--as-success-soft)', fg: 'var(--as-success)' },
  warn: { bg: 'var(--as-warning-soft)', fg: 'var(--as-warning)' },
  bad: { bg: 'var(--as-danger-soft)', fg: 'var(--as-danger)' },
};

/* ---------------------------------------------------------------- A: editorial */
export const skinA: Skin = {
  id: 'a',
  label: 'A — تحريري',
  note: 'مساحات واسعة، نوع كبير، حدود قليلة، لمسة ذهبية واحدة في الشاشة.',
  Page: ({ title, subtitle, children }) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h1 style={{ margin: 0, fontSize: 34, lineHeight: 1.25, fontWeight: 600, letterSpacing: '-0.01em' }}>{title}</h1>
        {subtitle ? <p style={{ margin: 0, fontSize: 16, color: 'var(--as-ink-2)' }}>{subtitle}</p> : null}
      </header>
      {children}
    </div>
  ),
  Stats: ({ items }) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 28 }}>
      {items.map((item) => (
        <div key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 13, color: 'var(--as-ink-3)' }}>{item.label}</span>
          <span style={{ fontSize: 40, fontWeight: 600, lineHeight: 1.1 }}>{item.value}</span>
          {item.hint ? <span style={{ fontSize: 13, color: 'var(--as-ink-2)' }}>{item.hint}</span> : null}
        </div>
      ))}
    </div>
  ),
  Panel: ({ title, action, children }) => (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {title ? (
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>{title}</h2>
          {action ? <span style={{ fontSize: 14, color: 'var(--as-primary)' }}>{action}</span> : null}
        </div>
      ) : null}
      {children}
    </section>
  ),
  Table: ({ headers, rows, numeric = [] }) => (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${headers.length}, minmax(0,1fr))`, gap: 16, paddingBlock: 10 }}>
        {headers.map((header, index) => (
          <span key={header} style={{ fontSize: 12, color: 'var(--as-ink-3)', textAlign: numeric.includes(index) ? 'end' : 'start' }}>
            {header}
          </span>
        ))}
      </div>
      {rows.map((row, rowIndex) => (
        <div
          key={rowIndex}
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${headers.length}, minmax(0,1fr))`,
            gap: 16,
            paddingBlock: 18,
            borderBlockStart: '1px solid var(--as-line-soft)',
            fontSize: 15,
            alignItems: 'center',
          }}
        >
          {row.map((cell, cellIndex) => (
            <span
              key={cellIndex}
              style={{
                textAlign: numeric.includes(cellIndex) ? 'end' : 'start',
                fontVariantNumeric: numeric.includes(cellIndex) ? 'tabular-nums' : undefined,
                color: cellIndex === 0 ? 'var(--as-ink)' : 'var(--as-ink-2)',
              }}
            >
              {cell}
            </span>
          ))}
        </div>
      ))}
    </div>
  ),
  Badge: ({ children, tone = 'neutral' }) => (
    <span style={{ fontSize: 12, color: tones[tone].fg, background: tones[tone].bg, borderRadius: 999, paddingInline: 10, paddingBlock: 3 }}>
      {children}
    </span>
  ),
  Meter: ({ value, label }) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {label ? <span style={{ fontSize: 13, color: 'var(--as-ink-3)' }}>{label}</span> : null}
      <div style={{ height: 6, borderRadius: 999, background: 'var(--as-surface-3)' }}>
        <div style={{ width: pct(value), height: '100%', borderRadius: 999, background: 'var(--as-gold)' }} />
      </div>
    </div>
  ),
};

/* ---------------------------------------------------------------- B: dense */
export const skinB: Skin = {
  id: 'b',
  label: 'B — كثيف',
  note: 'كثافة عالية، أسطر رفيعة، أرقام أحادية العرض، اختصار لوحة مفاتيح ظاهر.',
  Page: ({ title, subtitle, children }) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
      <header style={{ display: 'flex', alignItems: 'baseline', gap: 10, borderBlockEnd: '1px solid var(--as-line)', paddingBlockEnd: 10 }}>
        <h1 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h1>
        {subtitle ? <span style={{ fontSize: 12, color: 'var(--as-ink-3)' }}>{subtitle}</span> : null}
        <span style={{ marginInlineStart: 'auto', fontSize: 11, color: 'var(--as-ink-3)' }}>⌘K</span>
      </header>
      {children}
    </div>
  ),
  Stats: ({ items }) => (
    <div style={{ display: 'flex', gap: 0, border: '1px solid var(--as-line)', borderRadius: 6, overflow: 'hidden' }}>
      {items.map((item, index) => (
        <div key={item.label} style={{ flex: 1, padding: '8px 12px', borderInlineStart: index === 0 ? 'none' : '1px solid var(--as-line)' }}>
          <div style={{ fontSize: 11, color: 'var(--as-ink-3)' }}>{item.label}</div>
          <div style={{ fontSize: 16, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{item.value}</div>
        </div>
      ))}
    </div>
  ),
  Panel: ({ title, action, children }) => (
    <section style={{ border: '1px solid var(--as-line)', borderRadius: 6, overflow: 'hidden' }}>
      {title ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: 'var(--as-surface-2)', borderBlockEnd: '1px solid var(--as-line)' }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>{title}</span>
          {action ? <span style={{ marginInlineStart: 'auto', fontSize: 11, color: 'var(--as-primary)' }}>{action}</span> : null}
        </div>
      ) : null}
      <div style={{ padding: 0 }}>{children}</div>
    </section>
  ),
  Table: ({ headers, rows, numeric = [] }) => (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
      <thead>
        <tr>
          {headers.map((header, index) => (
            <th
              key={header}
              style={{
                textAlign: numeric.includes(index) ? 'end' : 'start',
                fontWeight: 500,
                color: 'var(--as-ink-3)',
                padding: '6px 10px',
                borderBlockEnd: '1px solid var(--as-line)',
              }}
            >
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => (
          <tr key={rowIndex} style={{ borderBlockEnd: '1px solid var(--as-line-soft)' }}>
            {row.map((cell, cellIndex) => (
              <td
                key={cellIndex}
                style={{
                  padding: '5px 10px',
                  textAlign: numeric.includes(cellIndex) ? 'end' : 'start',
                  fontVariantNumeric: 'tabular-nums',
                  color: cellIndex === 0 ? 'var(--as-ink)' : 'var(--as-ink-2)',
                }}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ),
  Badge: ({ children, tone = 'neutral' }) => (
    <span style={{ fontSize: 11, color: tones[tone].fg, background: tones[tone].bg, borderRadius: 3, paddingInline: 6, paddingBlock: 1 }}>
      {children}
    </span>
  ),
  Meter: ({ value }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ width: 64, height: 4, background: 'var(--as-surface-3)', borderRadius: 2 }}>
        <div style={{ width: pct(value), height: '100%', background: 'var(--as-primary)', borderRadius: 2 }} />
      </div>
      <span style={{ fontSize: 11, fontVariantNumeric: 'tabular-nums', color: 'var(--as-ink-2)' }}>{pct(value)}</span>
    </div>
  ),
};

/* ---------------------------------------------------------------- C: informational */
export const skinC: Skin = {
  id: 'c',
  label: 'C — معلوماتي',
  note: 'أرقام واضحة، تسميات صريحة، جداول مالية، ألوان للحالة فقط.',
  Page: ({ title, subtitle, children }) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 650 }}>{title}</h1>
        {subtitle ? <p style={{ margin: 0, fontSize: 13, color: 'var(--as-ink-2)' }}>{subtitle}</p> : null}
      </header>
      {children}
    </div>
  ),
  Stats: ({ items }) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
      {items.map((item) => (
        <div key={item.label} style={{ background: 'var(--as-surface)', border: '1px solid var(--as-line)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--as-ink-2)' }}>{item.label}</div>
          <div style={{ fontSize: 24, fontWeight: 650, fontVariantNumeric: 'tabular-nums', marginBlockStart: 4 }}>{item.value}</div>
          {item.hint ? <div style={{ fontSize: 12, color: 'var(--as-ink-3)', marginBlockStart: 2 }}>{item.hint}</div> : null}
        </div>
      ))}
    </div>
  ),
  Panel: ({ title, action, children }) => (
    <section style={{ background: 'var(--as-surface)', border: '1px solid var(--as-line)', borderRadius: 8 }}>
      {title ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBlockEnd: '1px solid var(--as-line)' }}>
          <h2 style={{ margin: 0, fontSize: 14, fontWeight: 650 }}>{title}</h2>
          {action ? <span style={{ marginInlineStart: 'auto', fontSize: 12, color: 'var(--as-primary)' }}>{action}</span> : null}
        </div>
      ) : null}
      <div style={{ padding: 14 }}>{children}</div>
    </section>
  ),
  Table: ({ headers, rows, numeric = [] }) => (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
      <thead>
        <tr>
          {headers.map((header, index) => (
            <th
              key={header}
              style={{
                textAlign: numeric.includes(index) ? 'end' : 'start',
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--as-ink-2)',
                padding: '8px 10px',
                background: 'var(--as-surface-2)',
                borderBlockEnd: '1px solid var(--as-line)',
              }}
            >
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => (
          <tr key={rowIndex} style={{ borderBlockEnd: '1px solid var(--as-line-soft)' }}>
            {row.map((cell, cellIndex) => (
              <td
                key={cellIndex}
                style={{
                  padding: '8px 10px',
                  textAlign: numeric.includes(cellIndex) ? 'end' : 'start',
                  fontVariantNumeric: 'tabular-nums',
                  color: 'var(--as-ink)',
                }}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ),
  Badge: ({ children, tone = 'neutral' }) => (
    <span
      style={{
        fontSize: 12,
        color: tones[tone].fg,
        background: tones[tone].bg,
        border: `1px solid ${tones[tone].fg}`,
        borderRadius: 4,
        paddingInline: 7,
        paddingBlock: 1,
      }}
    >
      {children}
    </span>
  ),
  Meter: ({ value, label }) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--as-ink-2)' }}>
        <span>{label ?? ''}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{pct(value)}</span>
      </div>
      <div style={{ height: 8, borderRadius: 4, background: 'var(--as-surface-3)' }}>
        <div style={{ width: pct(value), height: '100%', borderRadius: 4, background: 'var(--as-success)' }} />
      </div>
    </div>
  ),
};

export const SKINS = { a: skinA, b: skinB, c: skinC };
export { money, pct };
