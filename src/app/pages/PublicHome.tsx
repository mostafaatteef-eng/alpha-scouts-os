import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Compass, HeartHandshake, Mountain, Users } from 'lucide-react';
import './public-home.css';

/**
 * The public page.
 *
 * It shows only what is meant to be public: who the group is, what it does, and the news it has chosen
 * to publish. No member data, no counts from the database, no organisation internals — a public page
 * that leaks the structure is a safeguarding problem, not a design choice.
 *
 * Only material with publication consent goes here. The bazaar poster is the first item; anything with
 * a child's face needs that child's guardian to agree first.
 */
export function PublicHome() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';

  return (
    <main className="ph-page" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="ph-top">
        <img className="ph-logo" src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt={t('public.orgName')} />
        <Link className="ph-signin" to="/login">
          {t('public.signIn')}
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

      <section className="ph-news" aria-labelledby="ph-news-title">
        <div className="ph-news__head">
          <h2 id="ph-news-title" className="ph-news__title">
            {t('public.news.title')}
          </h2>
          <p className="ph-news__sub">{t('public.news.subtitle')}</p>
        </div>

        <article className="ph-card">
          <img
            className="ph-card__image"
            src={`${import.meta.env.BASE_URL}media/bazaar-alpha.jpg`}
            alt={t('public.news.bazaar.alt')}
            width={1080}
            height={1080}
            loading="lazy"
          />
          <div className="ph-card__body">
            <p className="ph-card__date">{t('public.news.bazaar.date')}</p>
            <h3 className="ph-card__title">{t('public.news.bazaar.title')}</h3>
            <p className="ph-card__meta">{t('public.news.bazaar.meta')}</p>
            <p className="ph-card__text">{t('public.news.bazaar.body')}</p>
          </div>
        </article>
      </section>

      <footer className="ph-foot">
        <p>{t('public.footer')}</p>
      </footer>
    </main>
  );
}
