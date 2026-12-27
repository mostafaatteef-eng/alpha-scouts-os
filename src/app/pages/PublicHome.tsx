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
          <a href="#values" onClick={(event) => { event.preventDefault(); scrollToSection('values'); }}>{t('public.values.title')}</a>
          {media.length > 0 && <a href="#news" onClick={(event) => { event.preventDefault(); scrollToSection('news'); }}>{t('public.news.title')}</a>}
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

      <footer className="ph-foot">
        <img src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt="" aria-hidden="true" />
        <p>{t('public.footer')}</p>
        <Link to={signedIn ? '/admin' : '/login'}>
          {signedIn ? t('public.enterSystem') : t('public.signIn')}
          <Forward size={15} aria-hidden="true" />
        </Link>
      </footer>
    </main>
  );
}
