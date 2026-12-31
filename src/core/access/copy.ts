/**
 * The module's own words.
 *
 * The product keeps its interface text in `ar.json` / `en.json`, and those two files are touched by every module in
 * flight at once — sixteen branches editing one JSON object is how a merge conflict becomes a broken screen. So this
 * screen carries its copy: one dictionary, two languages, imported where it is used. Nothing in `ar.json` has to
 * change for this module to be complete, which also means a deploy of this module alone shows no raw keys.
 *
 * The Arabic is Egyptian in the interface and Modern Standard where a rule is being stated, matching the register of
 * the roles screen: «سحب» for a withdrawal, «منح» for a grant, «نطاق» for a scope.
 */

export interface AccessCopy {
  eyebrow: string;
  title: string;
  subtitle: string;
  tabs: { people: string; sessions: string; security: string };
  states: {
    loading: string;
    notConfigured: string;
    noSession: string;
    forbidden: string;
    error: string;
    goToSignIn: string;
    retry: string;
  };
  people: {
    search: string;
    count: (people: number) => string;
    empty: string;
    pick: string;
    noRoles: string;
    noOverrides: string;
    noEffective: string;
    liveSessions: (count: number) => string;
    inactive: string;
    noSignIn: string;
  };
  person: {
    roles: string;
    overrides: string;
    effective: string;
    scope: string;
    expires: string;
    source: string;
    reason: string;
    effect: string;
    granted: string;
    withdrawn: string;
    expired: string;
    remove: string;
    removeRole: string;
    selfNote: string;
    cannotEditSelf: string;
    effectiveNote: string;
  };
  form: {
    title: string;
    permission: string;
    permissionPlaceholder: string;
    role: string;
    rolePlaceholder: string;
    scopePlaceholder: string;
    scope: string;
    effect: string;
    allow: string;
    deny: string;
    reason: string;
    reasonHint: string;
    expiry: string;
    expiryHint: string;
    apply: string;
    applying: string;
    assignRole: string;
    assigning: string;
    cancel: string;
  };
  notices: {
    granted: string;
    withdrawn: string;
    cleared: string;
    roleAssigned: string;
    roleRemoved: string;
    sessionRevoked: string;
    sessionsRevoked: (count: number) => string;
    mfaEnrolled: string;
    mfaDisabled: string;
  };
  errors: {
    reason: string;
    permission: string;
    role: string;
    scope: string;
    forbidden: string;
    refused: string;
    generic: string;
  };
  audit: {
    title: string;
    hint: string;
    empty: string;
    by: string;
    event: string;
  };
  sessions: {
    title: string;
    hint: string;
    liveOnly: string;
    empty: string;
    device: string;
    address: string;
    started: string;
    expires: string;
    status: string;
    current: string;
    live: string;
    revoked: string;
    endedBy: string;
    end: string;
    endAll: string;
    reasonPrompt: string;
    unknownDevice: string;
  };
  login: {
    mfaTitle: string;
    mfaHint: string;
    mfaWrong: string;
  };
  mfa: {
    title: string;
    hint: string;
    off: string;
    on: string;
    pending: string;
    start: string;
    secret: string;
    secretHint: string;
    uri: string;
    code: string;
    codeHint: string;
    confirm: string;
    disable: string;
    disableHint: string;
    required: string;
    notRequired: string;
    storedNote: string;
  };
}

const ar: AccessCopy = {
  eyebrow: 'الحوكمة',
  title: 'الصلاحيات والجلسات',
  subtitle: 'مين له إيه، وعلى أنهي نطاق، ومن دخل دلوقتي — وكل تغيير بيتسجل باسم اللي عمله.',
  tabs: { people: 'الصلاحيات', sessions: 'الجلسات', security: 'عامل الأمان' },
  states: {
    loading: 'بيحمّل…',
    notConfigured: 'مفيش صلاحيات للعرض دلوقتي.',
    noSession: 'محتاج تسجّل دخول الأول.',
    forbidden: 'الحساب ده مش مسموح له يفتح شاشة الصلاحيات.',
    error: 'القراءة فشلت. جرّب تاني.',
    goToSignIn: 'تسجيل الدخول',
    retry: 'إعادة المحاولة',
  },
  people: {
    search: 'دوّر بالاسم',
    count: (people) => `${people} حساب`,
    empty: 'مفيش حساب بالاسم ده.',
    pick: 'اختار حساب من القايمة عشان تشوف صلاحياته.',
    noRoles: 'مفيش أدوار مسندة.',
    noOverrides: 'مفيش منح أو سحب صريح.',
    noEffective: 'مفيش أي صلاحية فعلية — الحساب ده مش قادر يعمل حاجة.',
    liveSessions: (count) => (count === 1 ? 'جلسة مفتوحة واحدة' : `${count} جلسات مفتوحة`),
    inactive: 'حساب موقوف',
    noSignIn: 'مفيش حساب دخول',
  },
  person: {
    roles: 'الأدوار',
    overrides: 'المنح والسحب الصريح',
    effective: 'الصلاحيات الفعلية',
    scope: 'النطاق',
    expires: 'ينتهي',
    source: 'المصدر',
    reason: 'السبب',
    effect: 'النوع',
    granted: 'منح',
    withdrawn: 'سحب',
    expired: 'منتهي',
    remove: 'إزالة',
    removeRole: 'سحب الدور',
    selfNote: 'ده حسابك إنت. الصلاحيات بتتغيّر من حساب تاني — مفيش حد بيمنح نفسه.',
    cannotEditSelf: 'مش مسموح تعدّل صلاحيات حسابك بنفسك.',
    effectiveNote: 'اللي تحت هو اللي الحساب ده بيملكه فعلاً.',
  },
  form: {
    title: 'قرار جديد على الحساب',
    permission: 'الصلاحية',
    permissionPlaceholder: 'اختار صلاحية',
    role: 'الدور',
    rolePlaceholder: 'اختار دور',
    scope: 'النطاق',
    scopePlaceholder: 'اختار النطاق — مفيش نطاق افتراضي',
    effect: 'القرار',
    allow: 'منح',
    deny: 'سحب',
    reason: 'السبب (إلزامي)',
    reasonHint: 'السبب بيدخل سجل التدقيق. «مؤقت» مش سبب.',
    expiry: 'ينتهي في (اختياري)',
    expiryHint: 'سيبه فاضي لو القرار مفتوح.',
    apply: 'طبّق القرار',
    applying: 'بيتطبّق…',
    assignRole: 'أسند الدور',
    assigning: 'بيسند…',
    cancel: 'إلغاء',
  },
  notices: {
    granted: 'اتمنحت. هتشتغل من الطلب الجاي.',
    withdrawn: 'اتسحبت. الحساب بقى مرفوض في نفس اللحظة — من غير إعادة دخول.',
    cleared: 'اتشال القرار الصريح، والصلاحية رجعت للي الأدوار بتقوله.',
    roleAssigned: 'الدور اتسند.',
    roleRemoved: 'الدور اتسحب.',
    sessionRevoked: 'الجلسة اتقفلت. التوكن بتاعها مبقاش بيفتح حاجة.',
    sessionsRevoked: (count) => `${count} جلسة اتقفلت.`,
    mfaEnrolled: 'عامل الأمان اتفعّل. الدخول الجاي هيطلبه.',
    mfaDisabled: 'عامل الأمان اتشال من الحساب.',
  },
  errors: {
    reason: 'اكتب سبب واضح — القرار بيتراجع بيه بعدين.',
    permission: 'اختار صلاحية من الكتالوج.',
    role: 'اختار دور.',
    scope: 'اختار النطاق.',
    forbidden: 'مش مسموح لك بالتعديل ده.',
    refused: 'التعديل اترفض.',
    generic: 'التعديل فشل. جرّب تاني.',
  },
  audit: {
    title: 'سجل التغييرات',
    hint: 'آخر التغييرات على الصلاحيات والجلسات، بالاسم والوقت.',
    empty: 'مفيش تغييرات مسجّلة لسه.',
    by: 'بواسطة',
    event: 'التغيير',
  },
  sessions: {
    title: 'مين داخل دلوقتي',
    hint: 'كل جلسة بتبان بجهازها وعنوانها. إقفال الجلسة بيمنع التوكن بتاعها في نفس اللحظة.',
    liveOnly: 'المفتوحة بس',
    empty: 'مفيش جلسات مفتوحة.',
    device: 'الجهاز',
    address: 'العنوان',
    started: 'بدأت',
    expires: 'تنتهي',
    status: 'الحالة',
    current: 'الجلسة اللي إنت فيها',
    live: 'مفتوحة',
    revoked: 'مقفولة',
    endedBy: 'قفلها',
    end: 'اقفل',
    endAll: 'اقفل جلسات الحساب',
    reasonPrompt: 'سبب إقفال الجلسة',
    unknownDevice: 'جهاز غير معروف',
  },
  login: {
    mfaTitle: 'الحساب ده عليه عامل أمان',
    mfaHint: 'اكتب الرمز اللي في تطبيق المصادقة (6 أرقام) وكمّل الدخول.',
    mfaWrong: 'الرمز مش صحيح. الرمز بيتغيّر كل 30 ثانية.',
  },
  mfa: {
    title: 'عامل الأمان الثاني (MFA)',
    hint: 'رمز من تطبيق مصادقة، بيتطلب مع كلمة المرور عند الدخول.',
    off: 'مفيش عامل أمان على حسابك.',
    on: 'عامل الأمان مفعّل على حسابك.',
    pending: 'فيه تسجيل مبدئي مستني تأكيد — امسحه أو كمّله.',
    start: 'ابدأ التفعيل',
    secret: 'المفتاح',
    secretHint: 'أضفه يدويًا في تطبيق المصادقة لو مش قادر تمسح الكود.',
    uri: 'رابط الإعداد',
    code: 'الرمز (6 أرقام)',
    codeHint: 'الرمز بيتغيّر كل 30 ثانية.',
    confirm: 'أكّد التفعيل',
    disable: 'إلغاء عامل الأمان',
    disableHint: 'الإلغاء محتاج رمز من تطبيق المصادقة.',
    required: 'الدخول بقى بيطلب الرمز.',
    notRequired: 'الدخول مش بيطلب رمز لحد ما تأكّد التفعيل.',
    storedNote: 'المفتاح مش بيتعرض تاني. لو غيّرت التليفون، اعمل إعداد جديد من الشاشة دي.',
  },
};

const en: AccessCopy = {
  eyebrow: 'Governance',
  title: 'Permissions and sessions',
  subtitle: 'Who holds what, on which scope, and who is signed in now — with every change recorded against a name.',
  tabs: { people: 'Permissions', sessions: 'Sessions', security: 'Second factor' },
  states: {
    loading: 'Loading…',
    notConfigured: 'There are no permissions to show right now.',
    noSession: 'Sign in first.',
    forbidden: 'This account may not open the permissions screen.',
    error: 'The read failed. Try again.',
    goToSignIn: 'Sign in',
    retry: 'Try again',
  },
  people: {
    search: 'Search by name',
    count: (people) => `${people} accounts`,
    empty: 'No account matches that name.',
    pick: 'Pick an account to see its access.',
    noRoles: 'No roles assigned.',
    noOverrides: 'No explicit grants or withdrawals.',
    noEffective: 'No effective permission — this account can do nothing.',
    liveSessions: (count) => (count === 1 ? '1 live session' : `${count} live sessions`),
    inactive: 'Suspended account',
    noSignIn: 'No sign-in account',
  },
  person: {
    roles: 'Roles',
    overrides: 'Explicit grants and withdrawals',
    effective: 'Effective permissions',
    scope: 'Scope',
    expires: 'Expires',
    source: 'Source',
    reason: 'Reason',
    effect: 'Decision',
    granted: 'Grant',
    withdrawn: 'Withdrawal',
    expired: 'expired',
    remove: 'Remove',
    removeRole: 'Remove role',
    selfNote: 'This is your own account. Access is changed by somebody else — nobody grants themselves.',
    cannotEditSelf: 'You may not change your own access.',
    effectiveNote: 'This is what the account actually holds.',
  },
  form: {
    title: 'A new decision on this account',
    permission: 'Permission',
    permissionPlaceholder: 'Pick a permission',
    role: 'Role',
    rolePlaceholder: 'Pick a role',
    scope: 'Scope',
    scopePlaceholder: 'Choose a scope — there is no default',
    effect: 'Decision',
    allow: 'Grant',
    deny: 'Withdraw',
    reason: 'Reason (required)',
    reasonHint: 'The reason goes into the audit trail. "temporary" is not a reason.',
    expiry: 'Expires on (optional)',
    expiryHint: 'Leave empty for an open decision.',
    apply: 'Apply',
    applying: 'Applying…',
    assignRole: 'Assign role',
    assigning: 'Assigning…',
    cancel: 'Cancel',
  },
  notices: {
    granted: 'Granted. It applies from the next request.',
    withdrawn: 'Withdrawn. The account is refused in the same moment — no sign-in needed.',
    cleared: 'The explicit decision is gone; the roles decide again.',
    roleAssigned: 'The role is assigned.',
    roleRemoved: 'The role is removed.',
    sessionRevoked: 'The session is ended. Its token opens nothing now.',
    sessionsRevoked: (count) => `${count} sessions ended.`,
    mfaEnrolled: 'The second factor is on. The next sign-in will ask for it.',
    mfaDisabled: 'The second factor is removed from the account.',
  },
  errors: {
    reason: 'Write a clear reason — it is what a reviewer reads later.',
    permission: 'Pick a permission from the catalogue.',
    role: 'Pick a role.',
    scope: 'Pick a scope.',
    forbidden: 'You may not make this change.',
    refused: 'The rule refused this change.',
    generic: 'The change failed. Try again.',
  },
  audit: {
    title: 'Change trail',
    hint: 'The latest permission and session changes, by name and time.',
    empty: 'No changes recorded yet.',
    by: 'by',
    event: 'Change',
  },
  sessions: {
    title: 'Who is signed in now',
    hint: 'Every session shows its device and address. Ending one stops its token in the same moment.',
    liveOnly: 'Live only',
    empty: 'No live sessions.',
    device: 'Device',
    address: 'Address',
    started: 'Started',
    expires: 'Expires',
    status: 'State',
    current: 'The session you are using',
    live: 'Live',
    revoked: 'Ended',
    endedBy: 'Ended by',
    end: 'End',
    endAll: 'End all sessions',
    reasonPrompt: 'Why this session is being ended',
    unknownDevice: 'Unknown device',
  },
  login: {
    mfaTitle: 'This account has a second factor',
    mfaHint: 'Enter the six-digit code from your authenticator app and sign in.',
    mfaWrong: 'That code is not right. The code changes every 30 seconds.',
  },
  mfa: {
    title: 'Second factor (MFA)',
    hint: 'A code from an authenticator app, asked for with the password at sign-in.',
    off: 'Your account has no second factor.',
    on: 'Your account has a second factor.',
    pending: 'A half-finished enrolment is waiting — finish it or start again.',
    start: 'Start enrolment',
    secret: 'Secret',
    secretHint: 'Add it by hand in your authenticator app if you cannot scan.',
    uri: 'Setup link',
    code: 'Code (6 digits)',
    codeHint: 'The code changes every 30 seconds.',
    confirm: 'Confirm',
    disable: 'Remove the second factor',
    disableHint: 'Removal needs a code from your authenticator app.',
    required: 'Sign-in now asks for the code.',
    notRequired: 'Sign-in asks for nothing until you confirm the enrolment.',
    storedNote: 'The key is not shown again. If you change phone, set it up again from this screen.',
  },
};

export const ACCESS_COPY = { ar, en } as const;

/** The copy for the current language. Arabic is the product's default, so anything that is not `en` gets Arabic. */
export function accessCopy(language: string | undefined): AccessCopy {
  return language === 'en' ? ACCESS_COPY.en : ACCESS_COPY.ar;
}
