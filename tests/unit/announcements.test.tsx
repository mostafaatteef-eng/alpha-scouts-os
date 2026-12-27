import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Announcements } from '../../src/app/pages/Announcements';
import { AnnouncementFeed } from '../../src/app/pages/AnnouncementFeed';
import {
  setAnnouncementRepository,
  type AnnouncementDraft,
  type AnnouncementRepository,
  type AnnouncementRow,
} from '../../src/core/announcements';

/**
 * Announcements, both sides of the same question.
 *
 * The state of an announcement (draft / scheduled / live / expired / archived) is computed once, in the database, and
 * arrives as a code. So the first thing these tests hold is that the screen shows that code and does not re-derive it:
 * a row whose dates look live but whose state says scheduled must read "مجدول". The second is the shape of a refusal —
 * a code and its parameters from the server, a sentence under the field it names.
 */
beforeAll(async () => {
  await initI18n('ar');
});

const row = (over: Partial<AnnouncementRow> = {}): AnnouncementRow => ({
  id: 'an-1',
  titleAr: 'اجتماع القادة',
  titleEn: null,
  bodyAr: 'الاجتماع الساعة العاشرة صباحًا في المقر.',
  bodyEn: null,
  audienceKind: 'all',
  audienceStageId: null,
  audienceUnitId: null,
  audienceRole: null,
  stageNameAr: null,
  unitNameAr: null,
  roleNameAr: null,
  status: 'published',
  state: 'live',
  publishOn: '2026-12-20',
  expiresOn: null,
  createdByName: 'مصطفى عاطف',
  createdAt: '2026-12-19T18:00:00Z',
  updatedAt: '2026-12-19T18:00:00Z',
  archivedAt: null,
  archiveReason: null,
  ...over,
});

const options = {
  stages: [{ id: 'stage-ashbal', code: 'ashbal', nameAr: 'الأشبال', gender: 'male' }],
  units: [
    { id: 'unit-n1-a', code: 'n1-a', nameAr: 'فرقة النيل أ', stageId: 'stage-baraem', sectionNameAr: 'شمال' },
    { id: 'unit-a1', code: 'a1', nameAr: 'فرقة الأشبال أ', stageId: 'stage-ashbal', sectionNameAr: 'شمال' },
  ],
  roles: [{ code: 'unit_leader', nameAr: 'قائد الفريق الكشفي' }],
};

function fake(over: Partial<AnnouncementRepository> = {}): AnnouncementRepository {
  return {
    isConfigured: true,
    loadAdmin: async () => ({ ok: true, data: { rows: [row()], canManage: true } }),
    loadOptions: async () => ({ ok: true, data: options }),
    save: async () => ({ ok: true, data: { id: 'an-1', status: 'draft', state: 'draft' } }),
    archive: async () => ({ ok: true, data: { id: 'an-1', status: 'archived', state: 'archived' } }),
    loadFeed: async () => ({ ok: true, data: [] }),
    ...over,
  };
}

const openAdmin = () =>
  render(
    <MemoryRouter>
      <Announcements />
    </MemoryRouter>,
  );

describe('the announcements list', () => {
  it('shows the state the server computed, and never works it out from the dates', async () => {
    // Published, dated today — and the server says scheduled. A screen that compared dates would print "ظاهر".
    setAnnouncementRepository(
      fake({
        loadAdmin: async () => ({
          ok: true,
          data: { rows: [row({ id: 'an-s', state: 'scheduled', titleAr: 'بكرة' })], canManage: true },
        }),
      }),
    );
    openAdmin();
    const item = (await screen.findByText('بكرة')).closest('li') as HTMLElement;
    expect(within(item).getByText('مجدول')).toBeInTheDocument();
    expect(within(item).queryByText('ظاهر')).not.toBeInTheDocument();
  });

  it('keeps an archived announcement with its reason and offers no action on it', async () => {
    setAnnouncementRepository(
      fake({
        loadAdmin: async () => ({
          ok: true,
          data: {
            rows: [row({ id: 'an-a', state: 'archived', status: 'archived', titleAr: 'قديم', archiveReason: 'صدر تعميم جديد' })],
            canManage: true,
          },
        }),
      }),
    );
    openAdmin();
    const item = (await screen.findByText('قديم')).closest('li') as HTMLElement;
    expect(within(item).getByText('سبب الأرشفة: صدر تعميم جديد')).toBeInTheDocument();
    expect(within(item).queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();
    expect(within(item).queryByRole('button', { name: /أرشفة/ })).not.toBeInTheDocument();
  });

  it('names the kind of audience and the name it points at', async () => {
    setAnnouncementRepository(
      fake({
        loadAdmin: async () => ({
          ok: true,
          data: {
            rows: [row({ audienceKind: 'unit', audienceUnitId: 'unit-n1-a', unitNameAr: 'فرقة النيل أ' })],
            canManage: true,
          },
        }),
      }),
    );
    openAdmin();
    const item = (await screen.findByText('اجتماع القادة')).closest('li') as HTMLElement;
    expect(within(item).getByText('فرقة')).toBeInTheDocument();
    expect(within(item).getByText('فرقة النيل أ')).toBeInTheDocument();
  });

  it('gives a reader without the manage permission no way in to write', async () => {
    setAnnouncementRepository(
      fake({ loadAdmin: async () => ({ ok: true, data: { rows: [row()], canManage: false } }) }),
    );
    openAdmin();
    await screen.findByText('اجتماع القادة');
    expect(screen.queryByRole('button', { name: /إعلان جديد/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();
  });
});

describe('writing an announcement', () => {
  it('sends what the person typed, with the status they chose', async () => {
    const save = vi.fn(async () => ({ ok: true as const, data: { id: 'an-9', status: 'published', state: 'live' as const } }));
    setAnnouncementRepository(fake({ save }));
    openAdmin();

    await userEvent.click(await screen.findByRole('button', { name: /إعلان جديد/ }));
    await userEvent.type(screen.getByLabelText('العنوان'), 'تعميم');
    await userEvent.type(screen.getByLabelText('النص'), 'نص التعميم');
    await userEvent.selectOptions(screen.getByLabelText('الحالة'), 'published');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ' }));

    expect(save).toHaveBeenCalledTimes(1);
    const [draft, id] = save.mock.calls[0] as unknown as [AnnouncementDraft, string | null];
    expect(id).toBeNull();
    expect(draft.titleAr).toBe('تعميم');
    expect(draft.bodyAr).toBe('نص التعميم');
    expect(draft.status).toBe('published');
    expect(draft.publishOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('drops the target of a kind that is no longer chosen', async () => {
    const save = vi.fn(async () => ({ ok: true as const, data: { id: 'an-9', status: 'draft', state: 'draft' as const } }));
    setAnnouncementRepository(fake({ save }));
    openAdmin();

    await userEvent.click(await screen.findByRole('button', { name: /إعلان جديد/ }));
    await userEvent.type(screen.getByLabelText('العنوان'), 'تعميم');
    await userEvent.type(screen.getByLabelText('النص'), 'نص');
    await userEvent.selectOptions(screen.getByLabelText('الجمهور'), 'stage');
    await userEvent.selectOptions(await screen.findByLabelText('المرحلة'), 'stage-ashbal');
    await userEvent.selectOptions(screen.getByLabelText('الجمهور'), 'role');
    await userEvent.selectOptions(await screen.findByLabelText('الدور'), 'unit_leader');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ' }));

    const [draft] = save.mock.calls[0] as unknown as [AnnouncementDraft, string | null];
    expect(draft.audienceKind).toBe('role');
    expect(draft.audienceRole).toBe('unit_leader');
    // A row cannot carry two audiences: the stage left with the kind that chose it.
    expect(draft.audienceStageId).toBe('');
  });

  it('writes a refusal under the field the server named', async () => {
    setAnnouncementRepository(
      fake({ save: async () => ({ ok: false, problem: { code: 'title_required', params: {} } }) }),
    );
    openAdmin();

    await userEvent.click(await screen.findByRole('button', { name: /إعلان جديد/ }));
    await userEvent.type(screen.getByLabelText('النص'), 'نص بلا عنوان');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ' }));

    expect(await screen.findByText('العنوان مطلوب.')).toBeInTheDocument();
  });

  it('shows a refusal that belongs to no field above the form, and fills in its parameters', async () => {
    setAnnouncementRepository(
      fake({ save: async () => ({ ok: false, problem: { code: 'role_not_found', params: { role: 'chief' } } }) }),
    );
    openAdmin();

    await userEvent.click(await screen.findByRole('button', { name: /إعلان جديد/ }));
    await userEvent.type(screen.getByLabelText('العنوان'), 'تعميم');
    await userEvent.type(screen.getByLabelText('النص'), 'نص');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ' }));

    // The sentence is the locale's, and the value inside it is the one the database sent back.
    expect(await screen.findByText('الدور «chief» مش موجود.')).toBeInTheDocument();
  });
});

describe('the reader’s feed', () => {
  it('shows what the server returned and nothing else', async () => {
    setAnnouncementRepository(
      fake({
        loadFeed: async () => ({
          ok: true,
          data: [
            {
              id: 'an-1',
              titleAr: 'رحلة الفيوم',
              titleEn: null,
              bodyAr: 'التجمع السابعة صباحًا.',
              bodyEn: null,
              audienceKind: 'unit' as const,
              publishOn: '2026-12-26',
              expiresOn: '2027-01-09',
            },
          ],
        }),
      }),
    );
    render(
      <MemoryRouter>
        <AnnouncementFeed />
      </MemoryRouter>,
    );
    expect(await screen.findByText('رحلة الفيوم')).toBeInTheDocument();
    expect(screen.getByText('التجمع السابعة صباحًا.')).toBeInTheDocument();
    expect(screen.queryByText('مفيش إعلانات ظاهرة دلوقتي.')).not.toBeInTheDocument();
  });

  it('says the feed is empty instead of showing an empty page', async () => {
    setAnnouncementRepository(fake());
    render(
      <MemoryRouter>
        <AnnouncementFeed />
      </MemoryRouter>,
    );
    expect(await screen.findByText('مفيش إعلانات ظاهرة دلوقتي.')).toBeInTheDocument();
  });

  it('reports a refusal to load rather than an empty list', async () => {
    setAnnouncementRepository(
      fake({
        loadFeed: async () => ({ ok: false, reason: 'forbidden', messageKey: 'announcements.states.forbidden' }),
      }),
    );
    render(
      <MemoryRouter>
        <AnnouncementFeed />
      </MemoryRouter>,
    );
    expect(await screen.findByText('مالكش صلاحية تشوف قائمة الإعلانات.')).toBeInTheDocument();
  });
});
