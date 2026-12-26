import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { initI18n } from '../../src/app/i18n';
import { VersionRow, versionState } from '../../src/app/components/VersionRow';
import { toPayload, toWorkflow } from '../../src/core/workflow';

/**
 * The version row is one component on both configuration screens, and the label comes from which version is live.
 *
 * The defect this guards against, twice over: the fields screen printed the server's status word (`superseded`) in
 * English inside an Arabic page; and once the row was shared, the label still came from the stored status — so two
 * rows read «منشور» at the same time, and a reader was told there were two live versions when there was one.
 */
const ROWS = [
  { revision: 4, status: 'validated', isActive: false, reason: 'مسودة جديدة' },
  { revision: 3, status: 'published', isActive: true, reason: 'الشغّال' },
  { revision: 2, status: 'superseded', isActive: false, reason: 'اتجاوَز' },
  { revision: 1, status: 'published', isActive: false, reason: 'منشور قديم' },
];

const anyLive = ROWS.some((row) => row.isActive);

const list = () =>
  render(
    <ul>
      {ROWS.map((row) => (
        <VersionRow
          key={row.revision}
          revision={row.revision}
          status={row.status}
          isActive={row.isActive}
          anyLive={anyLive}
          reason={row.reason}
          meta="3 حواف"
        >
          {versionState(row, anyLive) === 'superseded' && <button type="button">ارجع للإصدار ده</button>}
        </VersionRow>
      ))}
    </ul>,
  );

describe('the version row', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('names one row as published, and the replaced ones as superseded', () => {
    list();
    // The whole point: exactly one row says «منشور», because exactly one version is live.
    expect(screen.getAllByText('منشور')).toHaveLength(1);
    // Two replaced rows — one the store already calls `superseded`, one it still calls `published`.
    expect(screen.getAllByText('متجاوَز')).toHaveLength(2);
    expect(screen.getByText('مسودة متحققة')).toBeInTheDocument();
  });

  it('offers "go back to this version" on the replaced rows only', () => {
    list();
    expect(screen.getAllByRole('button', { name: 'ارجع للإصدار ده' })).toHaveLength(2);
    const superseded = document.querySelectorAll('.vr[data-state="superseded"]');
    for (const row of superseded) {
      expect(row.querySelector('button')?.textContent).toBe('ارجع للإصدار ده');
    }
    expect(document.querySelector('.vr[data-state="live"] button')).toBeNull();
  });

  it('never prints the stored status word', () => {
    list();
    for (const word of ['superseded', 'published', 'validated', 'draft']) {
      expect(screen.queryByText(word)).toBeNull();
    }
  });

  it('says a status it does not know instead of the machine value', () => {
    render(
      <ul>
        <VersionRow revision={9} status="archived_by_a_future_migration" isActive={false} anyLive={false} reason={null} meta="—" />
      </ul>,
    );
    expect(screen.getByText('حالة غير معروفة')).toBeInTheDocument();
    expect(screen.queryByText('archived_by_a_future_migration')).toBeNull();
  });
});

describe('what a version is', () => {
  it('is live when it is the active one, whatever the stored status says', () => {
    expect(versionState({ status: 'published', isActive: true }, true)).toBe('live');
    expect(versionState({ status: 'validated', isActive: true }, true)).toBe('live');
  });

  it('is superseded when something else is live', () => {
    expect(versionState({ status: 'published', isActive: false }, true)).toBe('superseded');
    expect(versionState({ status: 'superseded', isActive: false }, true)).toBe('superseded');
    expect(versionState({ status: 'rolled_back', isActive: false }, true)).toBe('superseded');
  });

  it('is published when it is not live and nothing else is either', () => {
    expect(versionState({ status: 'published', isActive: false }, false)).toBe('published');
  });

  it('is a draft while it is one', () => {
    expect(versionState({ status: 'validated', isActive: false }, true)).toBe('draft');
    expect(versionState({ status: 'draft', isActive: false }, true)).toBe('draft');
  });
});

describe('the payload a configuration screen sends', () => {
  it('survives a round trip, so going back to an old version sends a body the server accepts', () => {
    // The shape the store holds for a workflow whose automatic close is off and has no number of days.
    const stored = {
      edges: [{ from: 'draft', to: 'approved', permission: 'activities.approve' }],
      self_approval_allowed: true,
      auto_close: { enabled: false },
    };
    const rebuilt = toPayload(toWorkflow(stored)!);
    expect(rebuilt).toEqual(stored);
    // A JSON null for a number is what the server refuses (`22023`), so the key is left out instead.
    expect(JSON.stringify(rebuilt)).not.toContain('days_after_end');
  });

  it('keeps the days when there are days', () => {
    const stored = { edges: [], self_approval_allowed: false, auto_close: { enabled: true, days_after_end: 7 } };
    expect(toPayload(toWorkflow(stored)!)).toEqual(stored);
  });
});
