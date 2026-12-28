import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, ArrowUpLeft, Compass, HeartHandshake,
  Mountain, ShieldCheck, Users,
} from 'lucide-react';
import { getAuthProvider } from '../../core/auth';
import { getMediaRepository, type MediaItem } from '../../core/media';
import './public-home.css';

/**
 * The public page.
 *
 * Its structure comes from the six references the owner sent on 2026-12-28 as «تغذية بصرية لتطوير شكل السيستم»: a
 * full-bleed hero with the product in a device, one proof chip, a single primary action with a circular arrow; a
 * centred heading with one phrase picked out in a highlight block; a list of thin rules where each row carries one
 * idea; a band of devices at an angle; and a closing wordmark. The *palette is not theirs*: every colour here is a
 * token from design-system/tokens.css — the owner's five, unchanged. A reference that needed a colour we do not have
 * uses the nearest of the five.
 *
 * Only approved public publications are rendered; no member records, internal metrics or private organisational
 * information appear on this page, and the device on the hero shows the product's own screen, not a drawing of one.
 */
export function PublicHome() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const Forward = arabic ? ArrowLeft : ArrowRight;
  const base = import.meta.env.BASE_URL;
  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    const provider = getAuthProvider();
    if (!provider.isConfigured) return;
    let alive = true;
    void provider.getSession().then((session) => {
      if (alive) setSignedIn(Boolean(session));
    });
    const unsubscribe = provider.onSessionChange((session) => {
      if (alive) setSignedIn(Boolean(session));
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void getMediaRepository().loadPublic().then((result) => {
      if (alive && result.ok) setMedia(result.items);
    });
    return () => { alive = false; };
  }, []);

  const pick = (item: MediaItem) => ({
    title: (arabic ? item.titleAr : item.titleEn) || item.titleAr,
    description: (arabic ? item.descriptionAr : item.descriptionEn) ?? item.descriptionAr,
    alt: (arabic ? item.altAr : item.altEn) || item.altAr,
  });

  const feature = media.find((item) => item.kind === 'poster');
  const gallery = media.filter((item) => item.id !== feature?.id);
  const values = [
    { icon: Mountain, key: 'adventure' },
    { icon: Users, key: 'team' },
    { icon: Compass, key: 'skills' },
    { icon: HeartHandshake, key: 'service' },
  ] as const;

  return (
    <main className="lp-page" dir={arabic ? 'rtl' : 'ltr'} data-enter="1">
      <header className="lp-top">
        <Link className="lp-brand" to="/" aria-label={t('public.orgName')}>
          <img className="lp-logo" src={`${base}branding/logo-horizontal-teal.png`} alt={t('public.orgName')} />
        </Link>
        <nav className="lp-nav" aria-label={t('public.orgName')}>
          <a href="#stages" onClick={(event) => { event.preventDefault(); scrollToSection('stages'); }}>{t('public.stages.title')}</a>
          <a href="#programme" onClick={(event) => { event.preventDefault(); scrollToSection('programme'); }}>{t('public.programme.title')}</a>
          {media.length > 0 && <a href="#news" onClick={(event) => { event.preventDefault(); scrollToSection('news'); }}>{t('public.news.title')}</a>}
          <a href="#faq" onClick={(event) => { event.preventDefault(); scrollToSection('faq'); }}>{t('public.faq.title')}</a>
        </nav>
        <Link className="lp-signin" to={signedIn ? '/admin' : '/login'}>
          <span>{signedIn ? t('public.enterSystem') : t('public.signIn')}</span>
          <Forward size={15} aria-hidden="true" />
        </Link>
      </header>

      {/* ---- the hero: one idea, one action, and the product itself -------------------------------------------- */}
      <section className="lp-hero" aria-labelledby="lp-title">
        <div className="lp-hero__wash" aria-hidden="true" />
        <div className="lp-hero__grid">
          <div className="lp-hero__copy">
            <span className="lp-kicker"><span className="lp-kicker__dot" aria-hidden="true" />{t('public.eyebrow')}</span>
            <h1 id="lp-title" className="lp-title">
              <span className="lp-title__main">{t('public.title')}</span>
              <span className="lp-title__sub">{t('public.subtitle')}</span>
            </h1>
            <p className="lp-lead">{t('public.lead')}</p>
            <div className="lp-actions">
              <Link className="lp-cta" to={signedIn ? '/admin' : '/login'}>
                <span>{signedIn ? t('public.enterSystem') : t('public.signIn')}</span>
                <span className="lp-cta__circle" aria-hidden="true"><Forward size={17} /></span>
              </Link>
              <a
                className="lp-quiet"
                href="#stages"
                onClick={(event) => { event.preventDefault(); scrollToSection('stages'); }}
              >
                {t('public.stages.title')}
                <ArrowUpLeft size={15} aria-hidden="true" />
              </a>
            </div>
            <p className="lp-proof">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>
                {arabic
                  ? 'كل شهادة برقم تحقق، وبيانات الأعضاء لا تظهر على هذه الصفحة'
                  : 'Every certificate carries a verification number; member records never appear on this page'}
              </span>
            </p>
          </div>

          <figure className="lp-device">
            <div className="lp-laptop">
              <div className="lp-laptop__screen">
                <img
                  src={`${base}branding/screens/dashboard.jpg`}
                  alt={arabic ? 'لوحة المتابعة في النظام' : 'The dashboard in the system'}
                  width={1400}
                  height={875}
                  loading="eager"
                />
              </div>
              <div className="lp-laptop__base" aria-hidden="true" />
            </div>
            <figcaption>{arabic ? 'لوحة المتابعة — من النظام نفسه' : 'The dashboard — the system itself'}</figcaption>
          </figure>
        </div>
      </section>

      {/* ---- values: a centred heading with one phrase lifted, then one idea per rule --------------------------- */}
      <section className="lp-band" id="values" aria-labelledby="lp-values-title">
        <h2 id="lp-values-title" className="lp-headline">
          <span>{arabic ? 'البرنامج كله مبني على' : 'The whole programme rests on'}</span>{' '}
          <mark className="lp-mark">{t('public.values.title')}</mark>
        </h2>
        <p className="lp-band__sub">{t('public.lead')}</p>
        <ul className="lp-rules">
          {values.map(({ icon: Icon, key }) => (
            <li className="lp-rule" key={key}>
              <span className="lp-rule__icon"><Icon size={20} strokeWidth={1.7} aria-hidden="true" /></span>
              <h3>{t(`public.values.${key}.title`)}</h3>
              <p>{t(`public.values.${key}.body`)}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* ---- the paper: the design work, at an angle, the way a printed set is photographed -------------------- */}
      <section className="lp-stage-band" aria-labelledby="lp-paper-title">
        <div className="lp-stage-band__text">
          <h2 id="lp-paper-title" className="lp-headline lp-headline--start">
            <span>{arabic ? 'الشهادة تخرج من النظام' : 'The certificate comes out of the system'}</span>{' '}
            <mark className="lp-mark">{arabic ? 'مطبوعة' : 'printed'}</mark>
          </h2>
          <p>
            {arabic
              ? 'بتصميم واحد معتمد، واسم صاحبها ورتبته بصيغته هو، ورقم تحقق على كل ورقة.'
              : 'One approved design, the holder’s own name and rank in their own form, and a verification number on every sheet.'}
          </p>
          <Link className="lp-quiet" to="/verify">
            {t('public.verifyCertificate')}
            <ArrowUpLeft size={15} aria-hidden="true" />
          </Link>
        </div>
        <div className="lp-papers" aria-hidden="true">
          <img className="lp-paper lp-paper--back" src={`${base}branding/screens/certificate-illustrated.jpg`} alt="" loading="lazy" width={1200} height={848} />
          <img className="lp-paper lp-paper--front" src={`${base}branding/screens/certificate-band.jpg`} alt="" loading="lazy" width={1200} height={848} />
        </div>
      </section>

      {media.length > 0 && (
        <section className="lp-band" id="news" aria-labelledby="lp-news-title">
          <h2 id="lp-news-title" className="lp-headline">
            <span>{t('public.news.subtitle')}</span>{' '}
            <mark className="lp-mark">{t('public.news.title')}</mark>
          </h2>
          {feature && (
            <article className="lp-feature">
              <div className="lp-feature__media">
                <img src={feature.publicUrl} alt={pick(feature).alt} width={1080} height={1080} loading="lazy" />
                <span className="lp-feature__label">{t('public.news.featured')}</span>
              </div>
              <div className="lp-feature__body">
                <h3>{pick(feature).title}</h3>
                {pick(feature).description && <p>{pick(feature).description}</p>}
              </div>
            </article>
          )}
          {gallery.length > 0 && (
            <ul className="lp-gallery">
              {gallery.map((item, index) => (
                <li key={item.id}>
                  <figure>
                    <img src={item.publicUrl} alt={pick(item).alt} loading="lazy" />
                    <figcaption>
                      <span className="lp-gallery__index">{String(index + 1).padStart(2, '0')}</span>
                      <span className="lp-gallery__title">{pick(item).title}</span>
                      {pick(item).description && <span className="lp-gallery__text">{pick(item).description}</span>}
                    </figcaption>
                  </figure>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* The stages: the ladder itself, named. Ages and the approved number of stages are the group's decision and
          are not printed as numbers here — a public page that states them would be stating something nobody approved. */}
      <section className="lp-band" id="stages" aria-labelledby="lp-stages-title">
        <h2 id="lp-stages-title" className="lp-headline">
          <span>{t('public.stages.subtitle')}</span>{' '}
          <mark className="lp-mark">{t('public.stages.title')}</mark>
        </h2>
        <ol className="lp-ladder">
          {(['cubs', 'scouts', 'seniors', 'rovers', 'leaders'] as const).map((key, index) => (
            <li className="lp-ladder__step" key={key}>
              <span className="lp-ladder__index as-num">{String(index + 1).padStart(2, '0')}</span>
              <h3>{t(`public.stages.${key}.name`)}</h3>
              <p>{t(`public.stages.${key}.body`)}</p>
            </li>
          ))}
        </ol>
        <p className="lp-note">{t('public.stages.note')}</p>
      </section>

      <section className="lp-band" id="programme" aria-labelledby="lp-programme-title">
        <h2 id="lp-programme-title" className="lp-headline">
          <span>{t('public.programme.subtitle')}</span>{' '}
          <mark className="lp-mark">{t('public.programme.title')}</mark>
        </h2>
        <div className="lp-areas">
          {(['outdoor', 'skills', 'service', 'citizenship'] as const).map((key) => (
            <article className="lp-area" key={key}>
              <h3>{t(`public.programme.${key}.title`)}</h3>
              <p>{t(`public.programme.${key}.body`)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="lp-verify" id="verify" aria-labelledby="lp-verify-title">
        <div>
          <h2 id="lp-verify-title">{t('public.verify.title')}</h2>
          <p>{t('public.verify.body')}</p>
        </div>
        <Link className="lp-cta lp-cta--light" to="/verify">
          <span>{t('public.verify.action')}</span>
          <span className="lp-cta__circle" aria-hidden="true"><ShieldCheck size={17} /></span>
        </Link>
      </section>

      <section className="lp-band" id="faq" aria-labelledby="lp-faq-title">
        <h2 id="lp-faq-title" className="lp-headline">
          <span>{t('public.faq.title')}</span>
        </h2>
        <div className="lp-faq">
          {(['q1', 'q2', 'q3', 'q4'] as const).map((key) => (
            <details className="lp-faq__item" key={key}>
              <summary>{t(`public.faq.${key}.q`)}</summary>
              <p>{t(`public.faq.${key}.a`)}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="lp-band" id="join" aria-labelledby="lp-join-title">
        <h2 id="lp-join-title" className="lp-headline">
          <span>{t('public.join.subtitle')}</span>{' '}
          <mark className="lp-mark">{t('public.join.title')}</mark>
        </h2>
        <ol className="lp-steps">
          {(['s1', 's2', 's3'] as const).map((key, index) => (
            <li className="lp-step" key={key}>
              <span className="lp-step__dot as-num">{index + 1}</span>
              <div>
                <h3>{t(`public.join.${key}.title`)}</h3>
                <p>{t(`public.join.${key}.body`)}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="lp-actions lp-actions--center">
          <Link className="lp-cta" to={signedIn ? '/admin' : '/login'}>
            <span>{signedIn ? t('public.enterSystem') : t('public.signIn')}</span>
            <span className="lp-cta__circle" aria-hidden="true"><Forward size={17} /></span>
          </Link>
          <Link className="lp-quiet" to="/activate">{t('public.join.contact')}</Link>
        </div>
      </section>

      {/* The closing statement: the group's own name, set as the last thing on the page. */}
      <section className="lp-close" aria-label={t('public.orgName')}>
        <img className="lp-close__logo" src={`${base}branding/logo-horizontal-teal.png`} alt="" aria-hidden="true" />
        <p className="lp-wordmark">{t('public.orgName')}</p>
      </section>

      <footer className="lp-foot">
        <div className="lp-foot__info">
          <p>{t('public.footer')}</p>
          <p className="lp-foot__verify"><Link to="/verify">{t('public.verifyCertificate')}</Link></p>
          <nav className="lp-social" aria-label={arabic ? 'منصات التواصل الاجتماعي' : 'Social media'}>
            {[
              { name: 'Facebook', url: 'https://www.facebook.com/share/1E1qNKmiRJ/?mibextid=wwXIfr', path: 'M14 8h3V4h-3c-3 0-5 2-5 5v3H6v4h3v8h4v-8h3l1-4h-4V9c0-.7.3-1 1-1z' },
              { name: 'Instagram', url: 'https://www.instagram.com/scouts_alpha/', path: 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3zm5 3a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm5.5-3a1 1 0 1 1 0 2 1 1 0 0 1 0-2z' },
              { name: 'LinkedIn', url: 'https://www.linkedin.com/company/alpha-scout-groups/', path: 'M4 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM2 9h4v13H2zm7 0h4v2c1-1.5 2.5-2.3 4-2.3 3.5 0 5 2 5 6V22h-4v-7c0-2-.6-3-2.3-3S13 13 13 15v7H9z' },
            ].map((social) => (
              <a key={social.name} href={social.url} target="_blank" rel="noopener noreferrer" aria-label={social.name} title={social.name}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={social.path} /></svg>
              </a>
            ))}
          </nav>
        </div>
        <Link className="lp-quiet" to={signedIn ? '/admin' : '/login'}>
          {signedIn ? t('public.enterSystem') : t('public.signIn')}
          <Forward size={15} aria-hidden="true" />
        </Link>
      </footer>
    </main>
  );
}
