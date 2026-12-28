import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { initI18n } from '../../src/app/i18n';
import { BadgeRequirements } from '../../src/app/pages/member/BadgeRequirements';
import {
  setBadgeRequirementsRepository,
  type BadgeRequirement,
  type BadgeRequirementsRepository,
} from '../../src/core/member/badgeRequirements';

/**
 * The badge requirements list.
 *
 * The one rule under test is the one that protects a scout from the product's own extraction: a badge whose text
 * nobody has read must show the under-review sentence and **not** the lines. A screen that falls back to the raw text
 * "so there is something to show" is the failure this test exists to catch.
 */
beforeAll(async () => {
  await initI18n('ar');
});

const badge = (over: Partial<BadgeRequirement> = {}): BadgeRequirement => ({
  code: 'ashbal-01',
  nameAr: 'شارة الطاقة',
  earned: false,
  reviewed: true,
  review: 'owner_approved',
  items: ['يعرف معنى الطاقة ويذكر من صورها خمسة', 'يذكر طريقة لتقطير الماء'],
  ...over,
});

const repo = (rows: BadgeRequirement[]): BadgeRequirementsRepository => ({
  isConfigured: true,
  load: async () => ({ ok: true as const, data: rows }),
});

describe('badge requirements', () => {
  it('shows the reviewed lines as they were written', async () => {
    setBadgeRequirementsRepository(repo([badge()]));
    render(<BadgeRequirements />);
    expect(await screen.findByText('شارة الطاقة')).toBeInTheDocument();
    expect(screen.getByText('يعرف معنى الطاقة ويذكر من صورها خمسة')).toBeInTheDocument();
    expect(screen.getByText('يذكر طريقة لتقطير الماء')).toBeInTheDocument();
    expect(screen.queryByText(/تحت المراجعة/)).not.toBeInTheDocument();
  });

  it('shows the under-review sentence, and no line at all, for a badge nobody has read', async () => {
    setBadgeRequirementsRepository(repo([badge({ code: 'ashbal-02', nameAr: 'شارة السباح', reviewed: false, review: null, items: [] })]));
    render(<BadgeRequirements />);
    expect(await screen.findByText('شارة السباح')).toBeInTheDocument();
    expect(screen.getByText(/تحت المراجعة/)).toBeInTheDocument();
    expect(screen.queryByText('يعرف معنى الطاقة ويذكر من صورها خمسة')).not.toBeInTheDocument();
  });

  it('marks an earned badge without turning the lines into ticks', async () => {
    setBadgeRequirementsRepository(repo([badge({ earned: true })]));
    render(<BadgeRequirements />);
    expect(await screen.findByText('حصلت عليها')).toBeInTheDocument();
    // The lines are rendered as list items to read, never as checked controls.
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('says there are no badges rather than drawing an empty list', async () => {
    setBadgeRequirementsRepository(repo([]));
    render(<BadgeRequirements />);
    expect(await screen.findByText(/لسه مفيش شارات/)).toBeInTheDocument();
  });

  it('draws nothing at all when the read fails, instead of an error over the progress screen', async () => {
    setBadgeRequirementsRepository({
      isConfigured: true,
      load: async () => ({ ok: false as const, reason: 'error' as const, messageKey: 'memberPortal.states.error' }),
    });
    const { container } = render(<BadgeRequirements />);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(container.querySelector('.mp-reqs')).toBeNull();
  });
});
