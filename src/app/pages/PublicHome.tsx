import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Compass, HeartHandshake, Mountain, Users } from 'lucide-react';
import { getAuthProvider } from '../../core/auth';
import { getMediaRepository, type MediaItem } from '../../core/media';
import './public-home.css';

/**
 * The public page.
 *
 * It shows only what is meant to be public: who the group is, what it does, and the news it has chosen
 * to publish. No member data, no counts from the database, no organisation internals — a public page
 * that leaks the structure is a safeguarding problem, not a design choice.
 *
 * The pictures are rows, not files: each one is a publication with a consent recorded against it, read
 * from the database by an anonymous visitor. Nothing here names an image path, and nothing renders a
 * publication the database has not marked published. Where a photograph already carries the group's logo,
 * the page adds no second badge over it.
 */
export function PublicHome() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [signedIn, setSignedIn] = useState(false);

  // A visitor who is already signed in should not be invited to sign in again: the button says so and
  // goes straight to the system.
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
    void getMediaRepository()
      .loadPublic()
      .then((result) => {
        if (alive && result.ok) setMedia(result.items);
      });
    return () => {
      alive = false;
    };
  }, []);

  const pick = (item: MediaItem) => ({
    title: (arabic ? item.titleAr : item.titleEn) || item.titleAr,
    description: (arabic ? item.descriptionAr : item.descriptionEn) ?? item.descriptionAr,
    alt: (arabic ? item.altAr : item.altEn) || item.altAr,
  });

  const feature = media.find((item) => item.kind === 'poster');
  const gallery = media.filter((item) => item.id !== feature?.id);

  return (
    <main className="ph-page" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="ph-top">
        <img className="ph-logo" src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt={t('public.orgName')} />
        <Link className="ph-signin" to={signedIn ? '/admin' : '/login'}>
          {signedIn ? t('public.enterSystem') : t('public.signIn')}
        </Link>
      </header>

      <section className="ph-hero">
        <p className="ph-eyebrow">{t('public.eyebrow')}</p>
        <h1 className="ph-title">
          <span className="ph-title__gold">{t('public.title')}</span>
          <span className="ph-title__sub">{t('public.subtitle')}</span>
        </h1>
        <svg className="ph-squiggle" viewBox="0 0 260 12" preserveAspectRatio="none" aria-hidden="true">
          <path d="M2 8C20 2 32 12 52 6s30-4 48 2 34 3 52-3 32 2 50 5 34 1 56-4" fill="none" stroke="var(--as-gold)" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <p className="ph-lead">{t('public.lead')}</p>
      </section>

      <section className="ph-values" aria-label={t('public.values.title')}>
        {[
          { icon: Mountain, key: 'adventure' },
          { icon: Users, key: 'team' },
          { icon: Compass, key: 'skills' },
          { icon: HeartHandshake, key: 'service' },
        ].map(({ icon: Icon, key }) => (
          <div className="ph-value" key={key}>
            <span className="ph-value__icon" aria-hidden="true">
              <Icon size={18} />
            </span>
            <h2 className="ph-value__title">{t(`public.values.${key}.title`)}</h2>
            <p className="ph-value__body">{t(`public.values.${key}.body`)}</p>
          </div>
        ))}
      </section>

      {media.length > 0 && (
        <section className="ph-news" aria-labelledby="ph-news-title">
          <div className="ph-news__head">
            <h2 id="ph-news-title" className="ph-news__title">
              {t('public.news.title')}
            </h2>
            <p className="ph-news__sub">{t('public.news.subtitle')}</p>
          </div>

          {feature && (
            <article className="ph-card">
              <img className="ph-card__image" src={feature.publicUrl} alt={pick(feature).alt} width={1080} height={1080} loading="lazy" />
              <div className="ph-card__body">
                <p className="ph-card__date">{t('public.news.featured')}</p>
                <h3 className="ph-card__title">{pick(feature).title}</h3>
                {pick(feature).description && <p className="ph-card__text">{pick(feature).description}</p>}
              </div>
            </article>
          )}

          {gallery.length > 0 && (
            <ul className="ph-gallery">
              {gallery.map((item) => (
                <li className="ph-gallery__item" key={item.id}>
                  <figure className="ph-gallery__figure">
                    <img className="ph-gallery__image" src={item.publicUrl} alt={pick(item).alt} loading="lazy" />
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
        <p>{t('public.footer')}</p>
      </footer>
    </main>
  );
}
