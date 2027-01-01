/**
 * Development harness for the messages screen: the real component over a fixed board.
 *
 * Three messages the way they actually arrive: one from an address, one from a phone number, and one with neither — so
 * the reply buttons and the sentence that replaces them are both visible. Anything captured here is a harness, not live
 * data.
 */
import { setContactRepository, type ContactBoard, type ContactRepository } from '../../core/contact';
import { ContactRequests } from './ContactRequests';

const board: ContactBoard = {
  open: 2,
  requests: [
    {
      id: 'c-1', name: 'منى عبد الرحمن', contactEmail: 'mona.abdelrahman@example.com', contactPhone: null,
      message: 'ابني عايز ينضم للفرقة في وسط البلد، إيه الأوراق المطلوبة والسن المناسب؟',
      locale: 'ar', createdAt: '2027-01-01T17:40:00Z', handledAt: null,
    },
    {
      id: 'c-2', name: 'أحمد فتحي', contactEmail: null, contactPhone: '01012345678',
      message: 'ممكن أعرف مواعيد الاجتماعات الأسبوعية للفرقة؟ وأنا ساكن في المعادي.',
      locale: 'ar', createdAt: '2027-01-01T16:05:00Z', handledAt: null,
    },
    {
      id: 'c-3', name: 'زائر', contactEmail: 'zair@example.com', contactPhone: '01098765432',
      message: 'عايز أتطوع كقائد، أتواصل مع مين؟',
      locale: 'ar', createdAt: '2026-12-31T11:20:00Z', handledAt: null,
    },
  ],
};

const fixture: ContactRepository = {
  isConfigured: true,
  async submit() { return { ok: true as const, data: 'recorded' as const }; },
  async board() { return { ok: true as const, data: board }; },
  async markHandled() { return { ok: true as const, data: true }; },
};

setContactRepository(fixture);

export function ContactRequestsPreview() {
  return <ContactRequests />;
}
