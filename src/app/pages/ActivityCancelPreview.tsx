import { useEffect, useState } from 'react';
import i18next from 'i18next';
import { applyDocumentLocale } from '../i18n';
import { ActivityCancel } from './ActivityCancel';
import {
  setCancellationRepository,
  type ActivityCancellationRepository,
} from '../../core/activities/cancellation';

/**
 * Development harness for the cancellation dialog.
 *
 * The dialog reads two server functions and writes a transaction, so a build with no backend can only show its
 * not-connected state — which is correct and tells us nothing about the layout. This page swaps in a labelled
 * repository with fixed numbers so the dialog can be measured at 320, 390 and 1440, in both languages, before it is
 * ever pressed against a real activity. Mounted only from the development preview registry.
 */
const stub: ActivityCancellationRepository = {
  isConfigured: true,
  async preview() {
    return {
      ok: true,
      value: {
        activityId: 'a1',
        titleAr: 'رحلة نصف الموسم',
        status: 'open',
        startsAt: '2027-01-09T07:30:00Z',
        registered: 34,
        waitlisted: 3,
        charges: 34,
        chargedMinor: 1530000,
        paidMinor: 1200000,
        openMinor: 330000,
        refundMinor: 1200000,
        canCancel: true,
        blockers: [],
        workflowPublished: true,
      },
    };
  },
  async cancel() {
    return {
      ok: true,
      value: { changed: true, refundedMinor: 1200000, voidedInvoices: 22, chargesReleased: 34, registrationsCancelled: 37, notified: 30 },
    };
  },
};

export function ActivityCancelPreview() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setCancellationRepository(stub);
    // `#/dev/preview/activity-cancel?lang=en` draws the same dialog in English, so the LTR layout is measured too.
    const wanted = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('lang');
    if (wanted === 'en') {
      void i18next.changeLanguage('en');
      applyDocumentLocale('en');
    }
    setReady(true);
    return () => {
      setCancellationRepository(null);
      void i18next.changeLanguage('ar');
      applyDocumentLocale('ar');
    };
  }, []);
  if (!ready) return null;
  return (
    <div className="as-page">
      <ActivityCancel activityId="a1" />
    </div>
  );
}
