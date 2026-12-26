/**
 * The single synthetic dataset behind the three design directions.
 *
 * Every direction renders exactly this data, so a comparison between them is a comparison of
 * design, not of content. Everything here is invented for review and labelled as such on screen.
 */
export const DATA = {
  org: { nameAr: 'ألفا سكاوتس', season: '2026-2027' },
  kpis: {
    members: 1028,
    units: 24,
    attendanceRate: 0.87,
    collectedMinor: 18450000,
    outstandingMinor: 2340000,
  },
  members: [
    { code: 'AS-1028', name: 'مريم عبد الرحمن', stage: 'الزهرات', unit: 'زهرات ب 1', status: 'نشط', attendance: 0.94 },
    { code: 'AS-1029', name: 'يوسف حسن', stage: 'الأشبال', unit: 'أشبال أ 1', status: 'نشط', attendance: 0.88 },
    { code: 'AS-1030', name: 'سلمى فؤاد', stage: 'المرشدات', unit: 'مرشدات ب 1', status: 'نشط', attendance: 0.71 },
    { code: 'AS-1031', name: 'عمر خالد', stage: 'الكشافة', unit: 'كشافة أ 2', status: 'موقوف', attendance: 0.42 },
    { code: 'AS-1032', name: 'نور الدين سامي', stage: 'البراعم', unit: 'براعم أ 1', status: 'نشط', attendance: 0.97 },
    { code: 'AS-1033', name: 'حبيبة ماهر', stage: 'الجوالات', unit: 'جوالات ب 1', status: 'خريج', attendance: 0.63 },
    { code: 'AS-1034', name: 'زياد مصطفى', stage: 'الكشاف المتقدم', unit: 'متقدم أ 1', status: 'نشط', attendance: 0.9 },
    { code: 'AS-1035', name: 'فاطمة علي', stage: 'الزهرات', unit: 'زهرات أ 1', status: 'طلب جديد', attendance: 0 },
  ],
  profile: {
    code: 'AS-1028',
    name: 'مريم عبد الرحمن',
    stage: 'الزهرات',
    unit: 'زهرات ب 1',
    joined: '2023-09-12',
    guardian: 'عبد الرحمن سيد',
    phone: '+201001234567',
    attendance: 0.94,
    badges: 6,
    duesPaid: true,
  },
  finance: {
    accounts: [
      { name: 'النقدية', balanceMinor: 4250000 },
      { name: 'البنك', balanceMinor: 14100000 },
    ],
    month: { incomeMinor: 3120000, expenseMinor: 1785000 },
    transactions: [
      { date: '2026-12-24', label: 'اشتراكات ديسمبر', amountMinor: 1250000, direction: 'in' },
      { date: '2026-12-22', label: 'إيجار مقر', amountMinor: -900000, direction: 'out' },
      { date: '2026-12-20', label: 'رحلة نصف اليوم', amountMinor: 480000, direction: 'in' },
      { date: '2026-12-18', label: 'أدوات كشفية', amountMinor: -215000, direction: 'out' },
      { date: '2026-12-15', label: 'تبرع', amountMinor: 700000, direction: 'in' },
      { date: '2026-12-12', label: 'ضيافة اجتماع', amountMinor: -67500, direction: 'out' },
    ],
  },
  attendance: {
    title: 'اجتماع الزهرات — الأسبوع 12',
    when: 'السبت 26 ديسمبر · 4:00 م',
    unit: 'زهرات ب 1',
    members: [
      { name: 'مريم عبد الرحمن', state: 'حاضر' },
      { name: 'سلمى فؤاد', state: 'حاضر' },
      { name: 'فاطمة علي', state: 'متأخر' },
      { name: 'هبة سامي', state: 'حاضر' },
      { name: 'ملك أشرف', state: 'غائب' },
      { name: 'رقية إبراهيم', state: 'حاضر' },
      { name: 'جنى طارق', state: 'بعذر' },
      { name: 'سارة وليد', state: 'حاضر' },
    ],
  },
  parent: {
    guardian: 'عبد الرحمن سيد',
    children: [
      { name: 'مريم عبد الرحمن', code: 'AS-1028', stage: 'الزهرات', attendance: 0.94, dues: 'مسدد' },
      { name: 'يوسف عبد الرحمن', code: 'AS-1044', stage: 'البراعم', attendance: 0.88, dues: 'متبقي 350 ج' },
    ],
    nextEvent: { title: 'رحلة إلى وادي دجلة', when: 'الجمعة 2 يناير · 8:00 ص', needsConsent: true },
  },
} as const;

export const SCREENS = ['dashboard', 'members', 'member', 'finance', 'attendance', 'parent'] as const;
export type ScreenId = (typeof SCREENS)[number];
export const DIRECTIONS = ['a', 'b', 'c'] as const;
export type DirectionId = (typeof DIRECTIONS)[number];
