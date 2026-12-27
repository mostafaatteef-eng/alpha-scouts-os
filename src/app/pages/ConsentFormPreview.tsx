/**
 * Development harness for the guardian's form: the owner's wording, five sections, the three decided answers.
 *
 * The fixture is the published version's own structure, so the harness shows what the real page shows — a form drawn
 * from the stored text rather than a second copy of it.
 */
import { setConsentLinkRepository, type ConsentFormBody, type ConsentLinkRepository } from '../../core/consents';
import { ConsentForm } from './ConsentForm';

const body: ConsentFormBody = {
  used: false,
  expiresAt: '2027-01-10T00:00:00Z',
  member: { display_name: 'سارة محمد', scout_code: 'AS-2026-0151', stage_name_ar: 'الأشبال', unit_name_ar: 'فرقة الأشبال أ', birth_date: '2016-03-04' },
  guardian: { name: 'سارة عبد الله', phone: '+201001112223', email: null },
  text: {
    version: 2,
    body_text: '',
    structure: {
      title: 'ALPHA SCOUTS',
      description: 'نرجو من ولي الأمر استكمال هذا النموذج للموافقة على تسجيل بيانات العضو وإدارتها إلكترونيًا.',
      sections: [
        {
          key: 'member',
          heading: 'القسم الأول — بيانات العضو',
          fields: [
            { key: 'full_name', label: 'الاسم الرباعي للعضو *', required: true },
            { key: 'scout_code', label: 'كود العضوية (إن وجد)', required: false },
            { key: 'stage', label: 'المرحلة الكشفية *', required: true },
            { key: 'birth_date', label: 'تاريخ الميلاد', required: true },
            { key: 'guardian_name', label: 'اسم ولي الأمر *', required: true },
            { key: 'relation', label: 'صلة القرابة *', required: true },
            { key: 'phone', label: 'رقم الهاتف المحمول *', required: true },
            { key: 'email', label: 'البريد الإلكتروني (اختياري)', required: false },
          ],
        },
        {
          key: 'data',
          heading: 'القسم الثاني — الموافقة على معالجة البيانات',
          body: 'أقر بأنني ولي الأمر أو الممثل القانوني للعضو، وأوافق على تسجيل بياناته الأساسية وبيانات التواصل الضرورية، واستخدامها في إدارة العضوية وتوزيع الوحدات ومتابعة الحضور والغياب والأنشطة والتواصل بشأن سلامة العضو.',
          note: 'موافقة مطلوبة لإتمام التسجيل الإلكتروني',
          options: [
            { value: 'granted', label: 'أوافق على تسجيل وإدارة بيانات العضو وفق التوضيح أعلاه.' },
            { value: 'refused', label: 'لا أوافق.' },
          ],
        },
        {
          key: 'health',
          heading: 'القسم الثالث — البيانات الصحية والطوارئ',
          body: 'أوافق بصورة مستقلة على استخدام المعلومات الصحية الضرورية التي أقدمها للمجموعة، بالقدر اللازم لاتخاذ احتياطات السلامة والاستجابة للطوارئ.',
          options: [
            { value: 'essential', label: 'أوافق على معالجة البيانات الصحية الضرورية لهذا الغرض.' },
            { value: 'none', label: 'لا أوافق على معالجة بيانات صحية إضافية.' },
          ],
        },
        {
          key: 'media',
          heading: 'القسم الرابع — التصوير والنشر الإعلامي',
          options: [
            { value: 'public', label: 'أوافق على التصوير والنشر في القنوات الرسمية للمجموعة.' },
            { value: 'internal', label: 'أوافق على التوثيق الداخلي فقط دون النشر العام.' },
            { value: 'none', label: 'لا أوافق على التصوير أو النشر.' },
          ],
        },
        {
          key: 'declaration',
          heading: 'القسم الخامس — الإقرار النهائي',
          body: 'أقر بصحة البيانات التي أدخلتها، وبأنني اطلعت على أغراض جمع البيانات واستخدامها وحقوقي في طلب تصحيحها أو سحب الموافقة وفق الإجراءات المعتمدة.',
          options: [{ value: 'confirmed', label: 'أؤكد أنني ولي الأمر أو الممثل القانوني للعضو، وأقر بصحة البيانات والموافقات التي اخترتها.' }],
        },
      ],
    },
  },
  settings: { birth_date_required: true, refusal_effect: 'blocks_electronic', guardian_verification: 'declaration' },
  recorded: null,
};

const fixture: ConsentLinkRepository = {
  isConfigured: true,
  async open() { return { ok: true as const, data: body }; },
  async submit() { return { ok: true as const, data: { status: 'granted', textVersion: 2, recordedAt: '2026-12-27T09:00:00Z' } }; },
  async withdraw() { return { ok: true as const, data: { stopped: 1 } }; },
};

export function ConsentFormPreview() {
  setConsentLinkRepository(fixture);
  // No router of its own: the preview route already provides one, and a second one is an error at render time.
  return <ConsentForm token="preview" />;
}
