import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, ArrowUpLeft, Compass, HeartHandshake,
  Mountain, ShieldCheck, Sparkles, Users,
} from 'lucide-react';
import { getAuthProvider } from '../../core/auth';
import { getMediaRepository, type MediaItem } from '../../core/media';
import './public-home.css';

/**
 * Public-facing Alpha Scouts page.
 * Only approved public publications are rendered; no member records, internal
 * metrics, or private organizational information are exposed here.
 */
export function PublicHome() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const Forward = arabic ? ArrowLeft : ArrowRight;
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
    { icon: Mountain, key: 'adventure', number: '01' },
    { icon: Users, key: 'team', number: '02' },
    { icon: Compass, key: 'skills', number: '03' },
    { icon: HeartHandshake, key: 'service', number: '04' },
  ];

  return (
    <main className="ph-page" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="ph-top">
        <Link className="ph-brand" to="/" aria-label={t('public.orgName')}>
          <img className="ph-logo" src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt={t('public.orgName')} />
        </Link>
        <nav className="ph-nav" aria-label={t('public.orgName')}>
          <a href="#stages" onClick={(event) => { event.preventDefault(); scrollToSection('stages'); }}>{t('public.stages.title')}</a>
          <a href="#programme" onClick={(event) => { event.preventDefault(); scrollToSection('programme'); }}>{t('public.programme.title')}</a>
          {media.length > 0 && <a href="#news" onClick={(event) => { event.preventDefault(); scrollToSection('news'); }}>{t('public.news.title')}</a>}
          <a href="#faq" onClick={(event) => { event.preventDefault(); scrollToSection('faq'); }}>{t('public.faq.title')}</a>
          <a href="#join" onClick={(event) => { event.preventDefault(); scrollToSection('join'); }}>{t('public.join.title')}</a>
        </nav>
        <Link className="ph-signin" to={signedIn ? '/admin' : '/login'}>
          <span>{signedIn ? t('public.enterSystem') : t('public.signIn')}</span>
          <Forward size={16} aria-hidden="true" />
        </Link>
      </header>

      <section className="ph-hero" aria-labelledby="ph-title">
        <div className="ph-hero__copy">
          <div className="ph-kicker">
            <span className="ph-kicker__dot" />
            <span>{t('public.eyebrow')}</span>
          </div>
          <h1 id="ph-title" className="ph-title">
            <span className="ph-title__main">{t('public.title')}</span>
            <span className="ph-title__sub">{t('public.subtitle')}</span>
          </h1>
          <p className="ph-lead">{t('public.lead')}</p>
          <div className="ph-hero__actions">
            <a className="ph-primary" href="#values" onClick={(event) => { event.preventDefault(); scrollToSection('values'); }}>
              <span>{t('public.values.title')}</span>
              <Forward size={17} aria-hidden="true" />
            </a>
            <Link className="ph-secondary" to={signedIn ? '/admin' : '/login'}>
              {signedIn ? t('public.enterSystem') : t('public.signIn')}
              <ArrowUpLeft size={16} aria-hidden="true" />
            </Link>
          </div>
          <div className="ph-trust-note">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>{t('public.footer')}</span>
          </div>
        </div>

        <div className="ph-hero__visual" aria-hidden="true">
          <div className="ph-orbit ph-orbit--outer" />
          <div className="ph-orbit ph-orbit--inner" />
          <div className="ph-visual__sun" />
          <div className="ph-visual__compass">
            <Compass size={88} strokeWidth={1.05} />
          </div>
          <div className="ph-visual__arch">
            <div className="ph-arch__inner">
              <Mountain size={64} strokeWidth={1.05} />
              <span>{t('public.orgName')}</span>
            </div>
          </div>
          <div className="ph-visual__spark ph-visual__spark--one"><Sparkles size={18} /></div>
          <div className="ph-visual__spark ph-visual__spark--two"><Compass size={17} /></div>
          <span className="ph-visual__index">A / 01</span>
        </div>
        <div className="ph-hero__bottomline">
          <span>{t('public.orgName')}</span>
          <span className="ph-bottomline__rule" />
          <span>01 — 04</span>
        </div>
      </section>

      <section className="ph-values-section" id="values" aria-labelledby="ph-values-title">
        <div className="ph-section-head">
          <div>
            <span className="ph-section-kicker">{t('public.eyebrow')}</span>
            <h2 id="ph-values-title">{t('public.values.title')}</h2>
          </div>
          <p>{t('public.lead')}</p>
        </div>
        <div className="ph-values">
          {values.map(({ icon: Icon, key, number }) => (
            <article className="ph-value" key={key}>
              <div className="ph-value__top">
                <span className="ph-value__number">{number}</span>
                <span className="ph-value__icon"><Icon size={23} strokeWidth={1.6} /></span>
              </div>
              <h3>{t(`public.values.${key}.title`)}</h3>
              <p>{t(`public.values.${key}.body`)}</p>
              <span className="ph-value__line" />
            </article>
          ))}
        </div>
      </section>

      {media.length > 0 && (
        <section className="ph-news" id="news" aria-labelledby="ph-news-title">
          <div className="ph-section-head ph-news__head">
            <div>
              <span className="ph-section-kicker">{t('public.eyebrow')}</span>
              <h2 id="ph-news-title">{t('public.news.title')}</h2>
            </div>
            <p>{t('public.news.subtitle')}</p>
          </div>
          {feature && (
            <article className="ph-feature">
              <div className="ph-feature__image-wrap">
                <img className="ph-feature__image" src={feature.publicUrl} alt={pick(feature).alt} width={1080} height={1080} loading="lazy" />
                <span className="ph-feature__label">{t('public.news.featured')}</span>
              </div>
              <div className="ph-feature__body">
                <span className="ph-section-kicker">{t('public.news.featured')}</span>
                <h3>{pick(feature).title}</h3>
                {pick(feature).description && <p>{pick(feature).description}</p>}
              </div>
            </article>
          )}
          {gallery.length > 0 && (
            <ul className="ph-gallery">
              {gallery.map((item, index) => (
                <li className="ph-gallery__item" key={item.id}>
                  <figure className="ph-gallery__figure">
                    <div className="ph-gallery__media">
                      <img className="ph-gallery__image" src={item.publicUrl} alt={pick(item).alt} loading="lazy" />
                      <span className="ph-gallery__index">{String(index + 1).padStart(2, '0')}</span>
                    </div>
                    <figcaption className="ph-gallery__caption">
                      <span className="ph-gallery__title">{pick(item).title}</span>
                      {pick(item).description && <span className="ph-gallery__text">{pick(item).description}</span>}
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
      <section className="ph-block" id="stages" aria-labelledby="ph-stages-title">
        <div className="ph-section-head">
          <div>
            <span className="ph-section-kicker">{t('public.eyebrow')}</span>
            <h2 id="ph-stages-title">{t('public.stages.title')}</h2>
            <p className="ph-block__sub">{t('public.stages.subtitle')}</p>
          </div>
        </div>
        <ol className="ph-ladder">
          {(['cubs', 'scouts', 'seniors', 'rovers', 'leaders'] as const).map((key, index) => (
            <li className="ph-ladder__step" key={key}>
              <span className="ph-ladder__index as-num">{String(index + 1).padStart(2, '0')}</span>
              <h3>{t(`public.stages.${key}.name`)}</h3>
              <p>{t(`public.stages.${key}.body`)}</p>
            </li>
          ))}
        </ol>
        <p className="ph-block__note">{t('public.stages.note')}</p>
      </section>

      <section className="ph-block" id="programme" aria-labelledby="ph-programme-title">
        <div className="ph-section-head">
          <div>
            <span className="ph-section-kicker">{t('public.eyebrow')}</span>
            <h2 id="ph-programme-title">{t('public.programme.title')}</h2>
            <p className="ph-block__sub">{t('public.programme.subtitle')}</p>
          </div>
          <p>{t('public.programme.lead')}</p>
        </div>
        <div className="ph-areas">
          {(['outdoor', 'skills', 'service', 'citizenship'] as const).map((key) => (
            <article className="ph-area" key={key}>
              <h3>{t(`public.programme.${key}.title`)}</h3>
              <p>{t(`public.programme.${key}.body`)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="ph-band" id="verify" aria-labelledby="ph-verify-title">
        <div className="ph-band__text">
          <h2 id="ph-verify-title">{t('public.verify.title')}</h2>
          <p>{t('public.verify.body')}</p>
        </div>
        <Link className="ph-primary" to="/verify">
          <span>{t('public.verify.action')}</span>
          <ShieldCheck size={17} aria-hidden="true" />
        </Link>
      </section>

      <section className="ph-block" id="faq" aria-labelledby="ph-faq-title">
        <div className="ph-section-head">
          <div>
            <span className="ph-section-kicker">{t('public.eyebrow')}</span>
            <h2 id="ph-faq-title">{t('public.faq.title')}</h2>
          </div>
        </div>
        <div className="ph-faq">
          {(['q1', 'q2', 'q3', 'q4'] as const).map((key) => (
            <details className="ph-faq__item" key={key}>
              <summary>{t(`public.faq.${key}.q`)}</summary>
              <p>{t(`public.faq.${key}.a`)}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="ph-block" id="join" aria-labelledby="ph-join-title">
        <div className="ph-section-head">
          <div>
            <span className="ph-section-kicker">{t('public.eyebrow')}</span>
            <h2 id="ph-join-title">{t('public.join.title')}</h2>
            <p className="ph-block__sub">{t('public.join.subtitle')}</p>
          </div>
        </div>
        <ol className="ph-steps">
          {(['s1', 's2', 's3'] as const).map((key, index) => (
            <li className="ph-step" key={key}>
              <span className="ph-step__dot as-num">{index + 1}</span>
              <div>
                <h3>{t(`public.join.${key}.title`)}</h3>
                <p>{t(`public.join.${key}.body`)}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="ph-join__actions">
          <Link className="ph-primary" to={signedIn ? '/admin' : '/login'}>
            <span>{signedIn ? t('public.enterSystem') : t('public.signIn')}</span>
            <Forward size={17} aria-hidden="true" />
          </Link>
          <Link className="ph-secondary" to="/activate">{t('public.join.contact')}</Link>
        </div>
      </section>

      <footer className="ph-foot">
        <img src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt="" aria-hidden="true" />
        <div className="ph-footer-info">
          <p>{t('public.footer')}</p>
        {/* The public check had no way in from the page a verifier actually lands on: a screen reachable only by
            typing its URL is a screen nobody uses. One link, in the footer, where a person holding a printed
            certificate looks. */}
        <p className="ph-foot__verify">
          <Link to="/verify">{t('public.verifyCertificate')}</Link>
        </p>
          <nav aria-label={arabic ? 'منصات التواصل الاجتماعي' : 'Social media'} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '12px' }}>
            {[
              { name: 'Facebook', url: 'https://www.facebook.com/share/1E1qNKmiRJ/?mibextid=wwXIfr', path: 'M14 8h3V4h-3c-3 0-5 2-5 5v3H6v4h3v8h4v-8h3l1-4h-4V9c0-.7.3-1 1-1z' },
              { name: 'Instagram', url: 'https://www.instagram.com/scouts_alpha/', path: 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3zm5 3a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm5.5-3a1 1 0 1 1 0 2 1 1 0 0 1 0-2z' },
              { name: 'LinkedIn', url: 'https://www.linkedin.com/company/alpha-scout-groups/', path: 'M4 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM2 9h4v13H2zm7 0h4v2c1-1.5 2.5-2.3 4-2.3 3.5 0 5 2 5 6V22h-4v-7c0-2-.6-3-2.3-3S13 13 13 15v7H9z' },
            ].map((social) => (
              <a key={social.name} className="ph-social" href={social.url} target="_blank" rel="noopener noreferrer" aria-label={social.name} title={social.name} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '44px', height: '44px', border: '1px solid var(--ph-line)', borderRadius: '50%', background: 'var(--ph-white)', color: 'var(--ph-teal)' }}>
                <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={social.path} /></svg>
              </a>
            ))}
          </nav>
        </div>
        <Link to={signedIn ? '/admin' : '/login'}>
          {signedIn ? t('public.enterSystem') : t('public.signIn')}
          <Forward size={15} aria-hidden="true" />
        </Link>
      </footer>
    </main>
  );
}
