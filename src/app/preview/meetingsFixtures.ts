/**
 * Fixed data for the meetings area, in the development preview only.
 *
 * The fixtures answer like the functions do — the timeline of a preparation is derived from the meeting's start and the
 * lengths before each part, a save replaces the sheet, naming a leader places him in the patrol — so the screens are
 * reviewed against the behaviour they will meet, not against a shape that only looks right.
 *
 * Every name here is synthetic. Nothing in this file reaches a production bundle: the registry that imports it is
 * loaded only from a route registered under `import.meta.env.DEV`.
 */
import type {
  MeetingDossierData,
  MeetingListItem,
  MeetingPeople,
  MeetingSubunit,
  MeetingReportData,
  MeetingReportInput,
  MeetingReportSave,
  MeetingUnit,
  MeetingsRepository,
  MeetingsResult,
  PreparationInput,
  PreparationSave,
} from '../../core/meetings';
import type {
  PatrolCandidate,
  PatrolDetailData,
  PatrolListItem,
  PatrolMeeting,
  PatrolUnit,
  PatrolsRepository,
  PatrolWrite,
  RollCallEntry,
} from '../../core/patrols';
import type { PlanRecord, PlanRow, PlanUnit, PlansRepository, PlanWrite } from '../../core/plans';

const at = (days: number, hour: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};

const UNITS: MeetingUnit[] = [
  { id: 'u-1', nameAr: 'فرقة النور', scope: 'unit' },
  { id: 'u-2', nameAr: 'فرقة الفجر', scope: 'section' },
];

const SUBUNITS: MeetingSubunit[] = [
  { id: 's-1', nameAr: 'طليعة النور', unitId: 'u-1', unitNameAr: 'فرقة النور' },
  { id: 's-2', nameAr: 'طليعة الفجر', unitId: 'u-1', unitNameAr: 'فرقة النور' },
];

const LEADERS: MeetingPeople['leaders'] = [
  { id: 'p-1', nameAr: 'أ. سامي عبد الله', kind: 'leader' },
  { id: 'p-2', nameAr: 'أ. هالة منير', kind: 'leader' },
];

const SCOUTS: MeetingPeople['scouts'] = [
  { id: 'mb-01', nameAr: 'يوسف سامي', kind: 'scout', code: 'AS-0001' },
  { id: 'mb-02', nameAr: 'كريم فؤاد', kind: 'scout', code: 'AS-0002' },
  { id: 'mb-03', nameAr: 'أحمد علي', kind: 'scout', code: 'AS-0003' },
  { id: 'mb-04', nameAr: 'مروان صبري', kind: 'scout', code: 'AS-0004' },
];

interface MeetingSeed {
  id: string;
  titleAr: string;
  startsAt: string;
  endsAt: string;
  place: string | null;
  subunitId: string | null;
  members: number;
  recorded: number;
  present: number;
  absent: number;
  excused: number;
  late: number;
  canPrepare: boolean;
  canRecord: boolean;
  preparedByName: string | null;
  preparedAt: string | null;
}

const MEETINGS: MeetingSeed[] = [
  {
    id: 'm-1',
    titleAr: 'اجتماع التحضير للمعسكر',
    startsAt: at(-2, 17),
    endsAt: at(-2, 19),
    place: 'مقر المجموعة',
    subunitId: 's-1',
    members: 12,
    recorded: 10,
    present: 7,
    absent: 1,
    excused: 1,
    late: 1,
    canPrepare: true,
    canRecord: true,
    preparedByName: 'أ. سامي عبد الله',
    preparedAt: at(-3, 20),
  },
  {
    id: 'm-2',
    titleAr: 'اجتماع الأسبوع القادم',
    startsAt: at(5, 17),
    endsAt: at(5, 19),
    place: 'مقر المجموعة',
    subunitId: null,
    members: 12,
    recorded: 0,
    present: 0,
    absent: 0,
    excused: 0,
    late: 0,
    canPrepare: true,
    canRecord: false,
    preparedByName: null,
    preparedAt: null,
  },
  {
    id: 'm-3',
    titleAr: 'اجتماع طليعة الفجر',
    startsAt: at(-9, 16),
    endsAt: at(-9, 17),
    place: 'قاعة النشاط',
    subunitId: 's-2',
    members: 4,
    recorded: 4,
    present: 3,
    absent: 0,
    excused: 1,
    late: 0,
    canPrepare: true,
    canRecord: true,
    preparedByName: 'أ. هالة منير',
    preparedAt: at(-10, 18),
  },
];

type Sheet = Pick<PreparationInput, 'notes' | 'items'>;

const SEED_SHEETS: Record<string, Sheet> = {
  'm-1': {
    notes: 'الهدف: تجهيز الطليعة لمعسكر الشتاء، ومراجعة الأدوات الناقصة.',
    items: [
      { topicAr: 'طابور الافتتاح', durationMinutes: 15, toolsAr: 'علم الطليعة', responsibleProfileId: 'p-1', responsibleMemberId: null },
      { topicAr: 'تدريب العقد والربطات', durationMinutes: 45, toolsAr: 'حبال', responsibleProfileId: null, responsibleMemberId: 'mb-01' },
      { topicAr: 'توزيع أدوار المعسكر', durationMinutes: 30, toolsAr: 'قوائم الأدوار', responsibleProfileId: 'p-2', responsibleMemberId: null },
      { topicAr: 'تقييم الأسبوع', durationMinutes: 15, toolsAr: null, responsibleProfileId: null, responsibleMemberId: null },
    ],
  },
  'm-3': {
    notes: null as unknown as string,
    items: [
      { topicAr: 'مراجعة الوعد', durationMinutes: 20, toolsAr: null, responsibleProfileId: null, responsibleMemberId: 'mb-03' },
      { topicAr: 'لعبة جماعية', durationMinutes: 25, toolsAr: 'كرة', responsibleProfileId: 'p-2', responsibleMemberId: null },
    ],
  },
};

const minutesOf = (items: Sheet['items']): number => items.reduce((total, item) => total + item.durationMinutes, 0);

export function meetingsFixture(): MeetingsRepository {
  const sheets: Record<string, Sheet> = JSON.parse(JSON.stringify(SEED_SHEETS)) as Record<string, Sheet>;
  // What was reported about each meeting, in memory for the length of the preview session.
  const reports: Record<string, MeetingReportInput> = {};

  const dossier = (meetingId: string): MeetingDossierData => {
    const seed = MEETINGS.find((meeting) => meeting.id === meetingId) ?? MEETINGS[0];
    const sheet = sheets[seed.id] ?? { notes: '', items: [] };
    const start = new Date(seed.startsAt).getTime();
    let offset = 0;
    const agenda = sheet.items.map((item, position) => {
      const begins = new Date(start + offset * 60000).toISOString();
      offset += item.durationMinutes;
      const ends = new Date(start + offset * 60000).toISOString();
      const leader = LEADERS.find((person) => person.id === item.responsibleProfileId);
      const scout = SCOUTS.find((person) => person.id === item.responsibleMemberId);
      return {
        id: `${seed.id}-part-${position}`,
        position,
        durationMinutes: item.durationMinutes,
        startsAt: begins,
        endsAt: ends,
        topicAr: item.topicAr,
        toolsAr: item.toolsAr,
        responsibleName: leader?.nameAr ?? scout?.nameAr ?? null,
        responsibleKind: leader ? ('leader' as const) : scout ? ('scout' as const) : null,
        responsibleProfileId: leader?.id ?? null,
        responsibleMemberId: scout?.id ?? null,
      };
    });

    return {
      meeting: {
        id: seed.id,
        titleAr: seed.titleAr,
        titleEn: null,
        startsAt: seed.startsAt,
        endsAt: seed.endsAt,
        place: seed.place,
        unitId: 'u-1',
        unitNameAr: 'فرقة النور',
        subunitId: seed.subunitId,
        subunitNameAr: SUBUNITS.find((subunit) => subunit.id === seed.subunitId)?.nameAr ?? null,
        preparationNotes: sheet.notes === '' ? null : sheet.notes,
        preparedByName: seed.preparedByName,
        preparedAt: seed.preparedAt,
        cancelledAt: null,
        cancelReason: null,
      },
      agenda,
      agendaMinutes: minutesOf(sheet.items),
      attendance: {
        members: seed.members,
        recorded: seed.recorded,
        present: seed.present,
        absent: seed.absent,
        excused: seed.excused,
        late: seed.late,
        open: new Date(seed.startsAt).getTime() <= Date.now(),
      },
      canPrepare: seed.canPrepare,
      canRecord: seed.canRecord,
    };
  };

  const list = (unitId: string): MeetingListItem[] =>
    MEETINGS.filter(() => unitId === 'u-1').map((seed) => {
      const sheet = sheets[seed.id];
      return {
        meetingId: seed.id,
        titleAr: seed.titleAr,
        startsAt: seed.startsAt,
        endsAt: seed.endsAt,
        place: seed.place,
        subunitId: seed.subunitId,
        subunitNameAr: SUBUNITS.find((subunit) => subunit.id === seed.subunitId)?.nameAr ?? null,
        agendaCount: sheet?.items.length ?? 0,
        preparationMinutes: sheet ? minutesOf(sheet.items) : 0,
        hasPreparation: Boolean(sheet && (sheet.items.length > 0 || (sheet.notes ?? '') !== '')),
        memberCount: seed.members,
        recordedCount: seed.recorded,
        canPrepare: seed.canPrepare,
        canRecord: seed.canRecord,
        openNow: new Date(seed.startsAt).getTime() <= Date.now(),
        // The fixture list is of meetings that were held; a cancelled one is drawn by the dossier harness.
        cancelledAt: null,
        cancelReason: null,
      };
    });

  return {
    isConfigured: true,
    // The harness keeps the two writes local: a cancelled meeting is drawn by the same screen the app draws.
    async updateMeeting() { return { ok: true as const, data: true as const }; },
    async cancelMeeting() { return { ok: true as const, data: true as const }; },
    async units() {
      return { ok: true as const, data: UNITS };
    },
    async subunits() {
      return { ok: true as const, data: SUBUNITS };
    },
    async meetings(unitId: string) {
      return { ok: true as const, data: list(unitId) };
    },
    async dossier(meetingId: string) {
      return { ok: true as const, data: dossier(meetingId) };
    },
    async people() {
      return { ok: true as const, data: { leaders: LEADERS, scouts: SCOUTS } };
    },
    async readReport(meetingId: string): Promise<MeetingsResult<MeetingReportData>> {
      const seed = MEETINGS.find((meeting) => meeting.id === meetingId);
      if (!seed) return { ok: false as const, reason: 'error' as const, messageKey: 'meetings.states.error' };
      const sheet = sheets[seed.id] ?? { notes: '', items: [] };
      const saved = reports[seed.id];
      const parts = sheet.items.map((item, position) => {
        const id = `${seed.id}-part-${position}`;
        const outcome = saved?.parts.find((part) => part.agendaItemId === id);
        const leader = LEADERS.find((person) => person.id === item.responsibleProfileId);
        const scout = SCOUTS.find((person) => person.id === item.responsibleMemberId);
        return {
          id,
          position: position + 1,
          durationMinutes: item.durationMinutes,
          topicAr: item.topicAr,
          toolsAr: item.toolsAr,
          responsible: leader?.nameAr ?? scout?.nameAr ?? null,
          executed: outcome ? outcome.executed : null,
          reason: outcome && !outcome.executed ? outcome.reason : null,
        };
      });
      return {
        ok: true as const,
        data: {
          meeting: {
            id: seed.id,
            title_ar: seed.titleAr,
            starts_at: seed.startsAt,
            ends_at: seed.endsAt,
            place: seed.place,
          },
          parts,
          planned: parts.length,
          executed: parts.filter((part) => part.executed === true).length,
          attendance: { recorded: seed.recorded, present: seed.present },
          report: saved
            ? {
                held: saved.held,
                reasons_ar: saved.reasons === '' ? null : saved.reasons,
                obstacles_ar: saved.obstacles === '' ? null : saved.obstacles,
                support_ar: saved.support === '' ? null : saved.support,
                notes_ar: saved.notes === '' ? null : saved.notes,
                recorded_at: new Date().toISOString(),
              }
            : null,
        },
      };
    },
    async saveReport(meetingId: string, input: MeetingReportInput): Promise<MeetingReportSave> {
      const unexplained = input.parts.find((part) => !part.executed && part.reason.trim() === '');
      if (unexplained) {
        return { ok: false as const, reason: 'unknown' as const, messageKey: 'meetings.report.errors.missingReason' };
      }
      reports[meetingId] = input;
      return { ok: true as const };
    },
    async savePreparation(meetingId: string, input: PreparationInput): Promise<PreparationSave> {
      const missingTopic = input.items.findIndex((item) => item.topicAr.trim() === '');
      if (missingTopic >= 0) {
        return { ok: false, problem: { code: 'preparation_topic_required', params: { position: String(missingTopic + 1) } } };
      }
      sheets[meetingId] = { notes: input.notes, items: input.items };
      return { ok: true, parts: input.items.length };
    },
  };
}

// ---------------------------------------------------------------- the patrols

const PATROLS: PatrolListItem[] = [
  {
    subunitId: 's-1',
    code: 'PT-1',
    nameAr: 'طليعة النور',
    capacity: 8,
    isActive: true,
    leaderMemberId: 'mb-01',
    leaderName: 'يوسف سامي',
    memberCount: 4,
    stageId: 'stage-ashbal',
    stageNameAr: 'الأشبال',
  },
  {
    subunitId: 's-2',
    code: 'PT-2',
    nameAr: 'طليعة الفجر',
    capacity: 8,
    isActive: true,
    leaderMemberId: null,
    leaderName: null,
    memberCount: 2,
    stageId: 'stage-ashbal',
    stageNameAr: 'الأشبال',
  },
  {
    subunitId: 's-3',
    code: 'PT-3',
    nameAr: 'طليعة الأمل',
    capacity: 8,
    isActive: false,
    leaderMemberId: 'mb-04',
    leaderName: 'مروان صبري',
    memberCount: 1,
    stageId: 'stage-ashbal',
    stageNameAr: 'الأشبال',
  },
];

const CANDIDATES: PatrolCandidate[] = [
  { memberId: 'mb-01', scoutCode: 'AS-0001', nameAr: 'يوسف سامي', stageNameAr: 'الأشبال', subunitId: 's-1', subunitNameAr: 'طليعة النور' },
  { memberId: 'mb-02', scoutCode: 'AS-0002', nameAr: 'كريم فؤاد', stageNameAr: 'الأشبال', subunitId: 's-1', subunitNameAr: 'طليعة النور' },
  { memberId: 'mb-03', scoutCode: 'AS-0003', nameAr: 'أحمد علي', stageNameAr: 'الأشبال', subunitId: 's-1', subunitNameAr: 'طليعة النور' },
  { memberId: 'mb-04', scoutCode: 'AS-0004', nameAr: 'مروان صبري', stageNameAr: 'الأشبال', subunitId: 's-3', subunitNameAr: 'طليعة الأمل' },
  { memberId: 'mb-05', scoutCode: 'AS-0005', nameAr: 'عمر خالد', stageNameAr: 'الأشبال', subunitId: 's-2', subunitNameAr: 'طليعة الفجر' },
  { memberId: 'mb-06', scoutCode: 'AS-0006', nameAr: 'زياد طارق', stageNameAr: 'الأشبال', subunitId: null, subunitNameAr: null },
];

/**
 * The meetings a patrol leader can take a roll call at. `my_patrol_meetings` returns the unit's meetings whatever
 * their start, and the screen is what drops the ones that have not begun — so the third row here is in the future on
 * purpose, and the screen must not draw it.
 */
const ROLL_MEETINGS: PatrolMeeting[] = [
  {
    meetingId: 'm-1',
    titleAr: 'اجتماع التحضير للمعسكر',
    startsAt: at(-2, 17),
    endsAt: at(-2, 19),
    place: 'مقر المجموعة',
    myRecorded: 1,
    myMembers: 3,
    agendaCount: 4,
    hasPreparation: true,
  },
  {
    meetingId: 'm-4',
    titleAr: 'اجتماع الطلائع الشهري',
    startsAt: at(-9, 18),
    endsAt: at(-9, 20),
    place: 'مقر المجموعة',
    myRecorded: 3,
    myMembers: 3,
    agendaCount: 2,
    hasPreparation: false,
  },
  {
    meetingId: 'm-2',
    titleAr: 'اجتماع الأسبوع القادم',
    startsAt: at(5, 17),
    endsAt: at(5, 19),
    place: 'مقر المجموعة',
    myRecorded: 0,
    myMembers: 3,
    agendaCount: 3,
    hasPreparation: false,
  },
];

/**
 * `leads: false` draws the scout who does not lead a patrol: `my_led_patrol` answers null and the home draws no card.
 * A state nobody can look at is a state nobody has checked.
 */
export function patrolsFixture(options: { leads?: boolean } = {}): PatrolsRepository {
  const leads = options.leads !== false;
  const patrols = PATROLS.map((patrol) => ({ ...patrol }));
  const candidates = CANDIDATES.map((candidate) => ({ ...candidate }));
  /** What the roll call has written, keyed by meeting and member — a second save corrects instead of writing again. */
  const attendance = new Map<string, RollCallEntry & { meetingId: string }>();

  const recount = () => {
    for (const patrol of patrols) {
      patrol.memberCount = candidates.filter((candidate) => candidate.subunitId === patrol.subunitId).length;
      const leader = candidates.find((candidate) => candidate.memberId === patrol.leaderMemberId);
      patrol.leaderName = leader?.nameAr ?? null;
    }
  };

  const detail = (subunitId: string): PatrolDetailData => {
    const patrol = patrols.find((row) => row.subunitId === subunitId) ?? patrols[0];
    const members = candidates
      .filter((candidate) => candidate.subunitId === patrol.subunitId)
      .map((candidate) => ({
        memberId: candidate.memberId,
        scoutCode: candidate.scoutCode,
        nameAr: candidate.nameAr,
        stageNameAr: candidate.stageNameAr,
        isLeader: candidate.memberId === patrol.leaderMemberId,
      }));
    return {
      patrol: {
        id: patrol.subunitId,
        code: patrol.code,
        nameAr: patrol.nameAr,
        unitId: 'u-1',
        unitNameAr: 'فرقة النور',
        stageNameAr: patrol.stageNameAr,
        capacity: patrol.capacity,
        isActive: patrol.isActive,
        leaderMemberId: patrol.leaderMemberId,
        leaderName: patrol.leaderName,
      },
      members,
      memberCount: members.length,
      needsLeader: patrol.leaderMemberId === null,
      canManage: true,
      canLead: patrol.leaderMemberId === 'mb-01',
    };
  };

  return {
    isConfigured: true,
    async ledPatrol() {
      if (!leads) return { ok: true as const, data: null };
      const led = patrols.find((patrol) => patrol.leaderMemberId === 'mb-01');
      return { ok: true as const, data: led?.subunitId ?? null };
    },
    async myMeetings() {
      return {
        ok: true as const,
        data: ROLL_MEETINGS.map((meeting) => ({
          ...meeting,
          myRecorded: candidates.filter(
            (candidate) => candidate.subunitId === 's-1' && attendance.has(`${meeting.meetingId}:${candidate.memberId}`),
          ).length,
          myMembers: candidates.filter((candidate) => candidate.subunitId === 's-1').length,
        })),
      };
    },
    async rollCall(meetingId: string) {
      // The fixtures keep what was saved in the same map the save writes to, so a reload in the preview shows the marks
      // the way the real read does.
      const saved = candidates
        .filter((candidate) => candidate.subunitId === 's-1' && attendance.has(`${meetingId}:${candidate.memberId}`))
        .map((candidate) => {
          const row = attendance.get(`${meetingId}:${candidate.memberId}`);
          return { memberId: candidate.memberId, state: row ? row.state : null, reason: row?.reason ?? null };
        });
      return { ok: true as const, data: saved };
    },
    async saveAttendance(meetingId: string, entries: RollCallEntry[]): Promise<PatrolWrite> {
      // The three rules `patrol_attendance_save` holds, in the order it holds them.
      const meeting = ROLL_MEETINGS.find((row) => row.meetingId === meetingId);
      if (!meeting) return { ok: false, problem: { code: 'meeting_not_found', params: {} } };
      if (new Date(meeting.startsAt).getTime() > Date.now()) {
        return { ok: false, problem: { code: 'error', params: {} } };
      }
      const outside = entries.find(
        (entry) => !candidates.some((candidate) => candidate.memberId === entry.memberId && candidate.subunitId === 's-1'),
      );
      if (outside) return { ok: false, problem: { code: 'forbidden', params: {} } };
      let written = 0;
      let corrected = 0;
      for (const entry of entries) {
        const key = `${meetingId}:${entry.memberId}`;
        const previous = attendance.get(key);
        if (!previous) written += 1;
        else if (previous.state !== entry.state) corrected += 1;
        attendance.set(key, { ...entry, meetingId });
      }
      return { ok: true, written, corrected };
    },
    async units(): Promise<{ ok: true; data: PatrolUnit[] }> {
      return { ok: true as const, data: [{ id: 'u-1', nameAr: 'فرقة النور' }] };
    },
    async list() {
      recount();
      return { ok: true as const, data: patrols };
    },
    async detail(subunitId: string) {
      return { ok: true as const, data: detail(subunitId) };
    },
    async candidates() {
      return { ok: true as const, data: candidates };
    },
    async setLeader(subunitId: string, memberId: string | null): Promise<PatrolWrite> {
      const patrol = patrols.find((row) => row.subunitId === subunitId);
      if (!patrol) return { ok: false, problem: { code: 'patrol_not_found', params: {} } };
      if (memberId !== null) {
        const candidate = candidates.find((row) => row.memberId === memberId);
        if (!candidate) return { ok: false, problem: { code: 'patrol_leader_not_in_unit', params: {} } };
        // Naming a leader places him in the patrol he leads: the same rule `patrol_set_leader` writes.
        candidate.subunitId = subunitId;
        candidate.subunitNameAr = patrol.nameAr;
      }
      patrol.leaderMemberId = memberId;
      recount();
      return { ok: true };
    },
    async placeMember(memberId: string, subunitId: string | null): Promise<PatrolWrite> {
      const candidate = candidates.find((row) => row.memberId === memberId);
      if (!candidate) return { ok: false, problem: { code: 'member_not_found', params: {} } };
      candidate.subunitId = subunitId;
      candidate.subunitNameAr = subunitId ? patrols.find((row) => row.subunitId === subunitId)?.nameAr ?? null : null;
      // A scout taken out of the patrol he led leaves the seat empty, which is what 0252 does.
      for (const patrol of patrols) {
        if (patrol.leaderMemberId === memberId && patrol.subunitId !== subunitId) patrol.leaderMemberId = null;
      }
      recount();
      return { ok: true };
    },
  };
}

// ---------------------------------------------------------------- the plan

export function plansFixture(): PlansRepository {
  let rows: PlanRecord[] = [
    { planId: 'pl-1', kind: 'meeting', titleAr: 'اجتماع ديسمبر', scheduledOn: '2026-12-17', endsOn: null, place: 'مقر المجموعة', notes: null, uploadedByName: 'أ. سامي عبد الله', uploadedAt: at(-12, 21) },
    { planId: 'pl-2', kind: 'activity', titleAr: 'زيارة دار المسنين', scheduledOn: '2026-12-24', endsOn: null, place: null, notes: 'بالتنسيق مع إدارة الدار', uploadedByName: 'أ. سامي عبد الله', uploadedAt: at(-12, 21) },
    { planId: 'pl-3', kind: 'camp', titleAr: 'معسكر الشتاء', scheduledOn: '2027-01-21', endsOn: '2027-01-24', place: 'مركز التدريب', notes: 'ثلاث ليالٍ', uploadedByName: 'أ. سامي عبد الله', uploadedAt: at(-12, 21) },
  ];

  return {
    isConfigured: true,
    async units(): Promise<{ ok: true; data: PlanUnit[] }> {
      return { ok: true as const, data: [{ id: 'u-1', nameAr: 'فرقة النور' }] };
    },
    async rows() {
      return { ok: true as const, data: rows };
    },
    async save(_unitId: string, incoming: PlanRow[]): Promise<PlanWrite> {
      const missingTitle = incoming.findIndex((row) => row.titleAr.trim() === '');
      if (missingTitle >= 0) {
        return { ok: false, problem: { code: 'plan_title_required', params: { position: String(missingTitle + 1) } } };
      }
      rows = incoming.map((row, index) => ({
        ...row,
        planId: `pl-new-${index}`,
        uploadedByName: 'أ. سامي عبد الله',
        uploadedAt: new Date().toISOString(),
      }));
      return { ok: true, rows: incoming.length };
    },
  };
}
