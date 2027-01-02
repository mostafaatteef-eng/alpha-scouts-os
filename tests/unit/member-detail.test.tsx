import {afterEach,beforeAll,describe,expect,it}from'vitest';
import{render,screen,waitFor}from'@testing-library/react';
import userEvent from'@testing-library/user-event';
import{MemoryRouter,Route,Routes}from'react-router-dom';
import{initI18n}from'../../src/app/i18n';
import{MemberDetail}from'../../src/app/pages/MemberDetail';
import{setMemberRepository,type MemberRepository}from'../../src/core/members/form';
import{setPeopleRepository,type PeopleRepository}from'../../src/core/people';
import{setAppointmentsRepository,type AppointmentsRepository}from'../../src/core/appointments';
import{setMemberDocumentsRepository,type MemberDocumentsRepository,type MemberDocumentLink,validateMemberDocumentInput}from'../../src/core/members/documents';
const member={member_id:'member-1',scout_code:'AS-0001',first_name_ar:'أحمد',father_name_ar:'محمد',grandfather_name_ar:'علي',last_name_ar:'حسن',first_name_en:'Ahmed',father_name_en:'Mohamed',grandfather_name_en:'Ali',last_name_en:'Hassan',gender:'male' as const,birth_date:'2015-05-01',stage_id:'stage-1',unit_id:'unit-1',status:'active',joined_on:'2025-09-01',school:'مدرسة ألفا',notes:'',guardian_name:'محمد علي',guardian_phone:'+201000000000',guardian_email:'parent@example.com',guardian_relation:'father'};
const input={kind:'birth_certificate' as const,description:'شهادة الميلاد',externalUrl:'https://drive.example.test/file',documentDate:'2025-09-01',expiresOn:null};
const renderPage=()=>render(<MemoryRouter initialEntries={['/admin/members/member-1']}><Routes><Route path="/admin/members/:memberId" element={<MemberDetail/>}/></Routes></MemoryRouter>);
afterEach(()=>{setMemberRepository(null as unknown as MemberRepository);setMemberDocumentsRepository(null)});
describe('digital member profile',()=>{beforeAll(async()=>{await initI18n('ar')});it('shows scoped member details and saves an external document link',async()=>{
setMemberRepository({isConfigured:true,async read(){return{ok:true,data:{member,structure:{stages:[{id:'stage-1',code:'ashbal',name_ar:'الأشبال',gender:'male'}],units:[{id:'unit-1',code:'A1',name_ar:'فرقة الأشبال أ',stage_id:'stage-1',section_name_ar:'بنين',capacity:24,active_members:12}]},can:{create:false,update:true}}}},async save(){return{ok:false as const,problem:{code:'forbidden',params:{}}}}}as MemberRepository);
let records:MemberDocumentLink[]=[];
setMemberDocumentsRepository({isConfigured:true,async list(){return{ok:true as const,documents:records}},async create(_id,v){const doc:MemberDocumentLink={id:'d1',...v,createdAt:'2025-09-01T10:00:00Z'};records=[doc];return{ok:true as const,document:doc}}}as MemberDocumentsRepository);
renderPage();expect(await screen.findByRole('heading',{name:'ملف العضو'})).toBeInTheDocument();expect(screen.getByRole('heading',{name:'أحمد محمد علي حسن'})).toBeInTheDocument();expect(screen.getByText('محمد علي')).toBeInTheDocument();
const user=userEvent.setup();await user.click(screen.getByRole('button',{name:'المستندات'}));await user.type(screen.getByLabelText('رابط المستند (HTTPS)'),input.externalUrl);await user.type(screen.getByLabelText('وصف المستند'),input.description);await user.click(screen.getByRole('button',{name:'إضافة رابط'}));expect(await screen.findByRole('link',{name:'فتح الرابط'})).toHaveAttribute('href',input.externalUrl);
})});
describe('external member document URL validation',()=>{it('accepts HTTPS and rejects unsafe URLs',()=>{expect(validateMemberDocumentInput(input)).toBeNull();expect(validateMemberDocumentInput({...input,externalUrl:'javascript:alert(1)'})?.reason).toBe('invalid_url');expect(validateMemberDocumentInput({...input,externalUrl:'http://example.test'})?.reason).toBe('invalid_url');expect(validateMemberDocumentInput({...input,externalUrl:'https://user:pass@example.test'})?.reason).toBe('invalid_url')})});

/**
 * Four failures, four sentences. The screen used to answer «حصلت مشكلة مش معروفة» to every one of them.
 */
describe('member profile failure states',()=>{beforeAll(async()=>{await initI18n('ar')});
const failed=(reason:string,messageKey:string)=>setMemberRepository({isConfigured:true,async read(){return{ok:false,reason,messageKey} as never},async save(){return{ok:false as const,problem:{code:'forbidden',params:{}}}}}as MemberRepository);
const expectHeading=async(text:string)=>{renderPage();expect(await screen.findByRole('heading',{name:text})).toBeInTheDocument()};
it('says the identifier in the link is wrong',async()=>{failed('invalid_identifier','members.form.errors.invalid_identifier');await expectHeading('معرّف العضو في الرابط غير صالح. تحقّق من الرابط أو افتح العضو من قائمة الأعضاء.')});
it('says the member is not there',async()=>{failed('not_found','members.form.errors.not_found');await expectHeading('العضو غير موجود، أو خارج نطاق صلاحيتك.')});
it('says the server could not be reached, in the words the screen now uses',async()=>{failed('network','members.form.errors.network');await expectHeading('تعذّر الاتصال. تحقّق من الإنترنت ثم أعد المحاولة.');expect(screen.queryByText(/تعذّر الوصول إلى الخادم/)).toBeNull()});
it('says the permission is missing',async()=>{failed('forbidden','members.form.errors.forbidden');await expectHeading('لا تملك صلاحية لهذا الإجراء.')});
it('and keeps the generic sentence only for what is genuinely unknown',async()=>{failed('unknown','members.form.errors.unknown');await expectHeading('حدث خطأ غير معروف. أعد المحاولة، وإذا تكرّر فأبلغ المسؤول.')});
it('no two of the five share a sentence',async()=>{
const sentences=['معرّف العضو في الرابط غير صالح. تحقّق من الرابط أو افتح العضو من قائمة الأعضاء.','العضو غير موجود، أو خارج نطاق صلاحيتك.','تعذّر الاتصال. تحقّق من الإنترنت ثم أعد المحاولة.','لا تملك صلاحية لهذا الإجراء.','حدث خطأ غير معروف. أعد المحاولة، وإذا تكرّر فأبلغ المسؤول.'];
expect(new Set(sentences).size).toBe(5)})});

/**
 * How the person entered the register.
 *
 * A member added directly has no application behind him. The record says so, because otherwise the office goes looking
 * for a decision in the admissions queue that was never made. The sentence is earned by a successful read: when the
 * origin cannot be read, the record says nothing rather than claiming there is no application.
 */
describe('the record says how the person entered', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  const withOrigin = (kind: 'admission' | 'direct' | null) =>
    setMemberRepository({
      isConfigured: true,
      async read() {
        return { ok: true as const, data: { member, structure: { stages: [{ id: 'stage-1', code: 'ashbal', name_ar: 'الأشبال', gender: 'male' }], units: [{ id: 'unit-1', code: 'A1', name_ar: 'فرقة الأشبال أ', stage_id: 'stage-1', section_name_ar: 'بنين', capacity: 24, active_members: 12 }] }, can: { create: false, update: true } } };
      },
      async save() {
        return { ok: false as const, problem: { code: 'forbidden', params: {} } };
      },
      async origin() {
        return kind ? { ok: true as const, kind } : { ok: false as const };
      },
    } as MemberRepository);

  it('says a directly added member has no application behind him', async () => {
    withOrigin('direct');
    renderPage();
    expect(await screen.findByText(/اتضاف من غير طلب التحاق/)).toBeInTheDocument();
  });

  it('says nothing when an application produced the member', async () => {
    withOrigin('admission');
    renderPage();
    await screen.findByRole('heading', { name: 'أحمد محمد علي حسن' });
    expect(screen.queryByText(/اتضاف من غير طلب التحاق/)).not.toBeInTheDocument();
  });

  it('says nothing when the origin cannot be read — an unreadable answer is not a claim', async () => {
    withOrigin(null);
    renderPage();
    await screen.findByRole('heading', { name: 'أحمد محمد علي حسن' });
    expect(screen.queryByText(/اتضاف من غير طلب التحاق/)).not.toBeInTheDocument();
  });
});

/**
 * «تعيين» on the person's own record.
 *
 * The post is the same row the appointments screen writes — the same repository call, the person already chosen and
 * locked — so the two entry points cannot drift apart. What these tests hold: the record shows what the person holds,
 * the button opens the form with the person already in it, and the submit carries that person's profile id.
 */
describe('appointing from the person record', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  const withAccount = () => {
    setMemberRepository({
      isConfigured: true,
      async read() {
        return { ok: true as const, data: { member, structure: { stages: [{ id: 'stage-1', code: 'ashbal', name_ar: 'الأشبال', gender: 'male' }], units: [{ id: 'unit-1', code: 'A1', name_ar: 'فرقة الأشبال أ', stage_id: 'stage-1', section_name_ar: 'بنين', capacity: 24, active_members: 12 }] }, can: { create: false, update: true } } };
      },
      async save() {
        return { ok: false as const, problem: { code: 'forbidden', params: {} } };
      },
    } as MemberRepository);
    setMemberDocumentsRepository({ isConfigured: true, async list() { return { ok: true as const, documents: [] }; }, async create() { return { ok: false as const, reason: 'error' }; } } as unknown as MemberDocumentsRepository);
    setPeopleRepository({
      isConfigured: true,
      async list() {
        return { ok: true as const, rows: [{ key: 'member-1', memberId: 'member-1', userId: 'user-1', fullName: 'أحمد محمد علي حسن', scoutCode: 'AS-0001', loginCode: 'L-TEST01', roleCode: 'member', hasRecord: true, hasAccount: true, accountState: 'active' }] };
      },
    } as PeopleRepository);
  };

  it('shows the post the person holds, and appoints through the same call with the person locked', async () => {
    withAccount();
    const calls: Record<string, unknown>[] = [];
    setAppointmentsRepository({
      isConfigured: true,
      async load() {
        return {
          ok: true as const,
          appointments: [
            { appointmentId: 'ap-1', profileId: 'user-1', personNameAr: 'أحمد', personNameEn: null, positionCode: 'UL', positionTitleAr: 'قائد الفريق الكشفي', positionTitleEn: null, roleCode: 'unit_leader', scopeType: 'unit' as const, scopeId: 'unit-1', scopeNameAr: 'فرقة الأشبال أ', scopeNameEn: null, startsOn: '2026-09-01', endsOn: null, isActive: true, endedReason: null },
          ],
          people: [],
          positions: [{ code: 'DGSL', titleAr: 'نائب قائد المجموعة', titleEn: null, roleCode: 'dgsl', level: 'organization' }],
          canAssign: true,
          canAssignAt: () => true,
        };
      },
      async create(input) {
        calls.push(input as unknown as Record<string, unknown>);
        return { ok: true as const };
      },
      async end() {
        return { ok: true as const };
      },
    } as AppointmentsRepository);

    renderPage();
    expect(await screen.findByText('قائد الفريق الكشفي')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'تعيين' }));
    // The person is in the form and cannot be changed here: the record is why the form opened.
    const locked = screen.getByDisplayValue('أحمد');
    expect(locked).toHaveAttribute('readonly');
    await userEvent.selectOptions(screen.getByLabelText('المنصب'), 'DGSL');
    // The scope has to be chosen for the form to be submittable; an organisation-wide post needs no unit.
    await userEvent.selectOptions(screen.getByLabelText('النطاق'), 'organization');
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    // The row carries the person the record is about, and the post that was chosen — nothing the form could invent.
    expect(calls[0]).toMatchObject({ profileId: 'user-1', positionCode: 'DGSL', scopeType: 'organization' });
  });
});
