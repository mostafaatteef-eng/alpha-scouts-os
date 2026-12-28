import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  fieldValue,
  type CertificateTemplate,
  type SheetData,
  type TemplateField,
} from '../../core/certificates';
import './certificate-sheet.css';

/**
 * One certificate, drawn.
 *
 * This is the only place the paper is composed: the print screen, the design editor and the preview all draw this
 * component, so a design change is seen exactly where it will be printed. Two rules it keeps:
 *
 *  * **The page is a physical size** (A4 in millimetres, portrait or landscape) and every field sits at a percentage
 *    of it. The screen scales the whole page; it never re-flows it. That is what makes what you see what comes out.
 *  * **A field with no value is not drawn.** A participation certificate has no rank, and an empty box in the middle of
 *    a certificate is a printing defect, not a design choice.
 *
 * The logo is the organisation's supplied file, placed unchanged (`branding/logo-horizontal-teal.png`, AGENTS.md §3
 * rule 18). It is never redrawn, recoloured or cropped here.
 */

const PAGE_MM = {
  landscape: { w: 297, h: 210 },
  portrait: { w: 210, h: 297 },
} as const;

/** CSS pixels per millimetre at the 96 dpi the browser uses for print layout. */
const PX_PER_MM = 96 / 25.4;

const LABELLED: TemplateField['fieldKey'][] = ['serial', 'verification_code'];

export interface CertificateSheetProps {
  template: CertificateTemplate;
  sheet: SheetData;
  backgroundUrl?: string | null;
  /** A fixed scale, for the print page. Omitted on screen, where the sheet fits the width it is given. */
  scale?: number;
}

export function CertificateSheet({ template, sheet, backgroundUrl, scale }: CertificateSheetProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === 'en' ? 'en' : 'ar';
  const page = PAGE_MM[template.orientation];
  const viewport = useRef<HTMLDivElement | null>(null);
  const [fit, setFit] = useState(1);

  useEffect(() => {
    if (scale !== undefined) return;
    const node = viewport.current;
    if (!node) return;
    const measure = () => {
      const width = node.clientWidth;
      if (width > 0) setFit(width / (page.w * PX_PER_MM));
    };
    measure();
    // A browser always has this; a test environment and an old engine may not, and a screen that throws on mount is
    // worse than one that does not follow a resize.
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [page.w, scale]);

  const effective = scale ?? fit;

  return (
    <div className="cs-viewport" ref={viewport} data-testid="certificate-viewport">
      <div
        className="cs-stage"
        style={{ width: `${page.w * PX_PER_MM * effective}px`, height: `${page.h * PX_PER_MM * effective}px` }}
      >
        <article
          className={`cs-sheet cs-sheet--${template.orientation}`}
          dir={locale === 'ar' ? 'rtl' : 'ltr'}
          lang={locale}
          data-state={sheet.state}
          data-template={template.code}
          data-revoked-label={sheet.state === 'revoked' ? t('certificates.revokedStamp') : undefined}
          style={{
            width: `${page.w}mm`,
            height: `${page.h}mm`,
            transform: `scale(${effective})`,
            backgroundColor: template.backgroundColor,
            backgroundImage: backgroundUrl ? `url("${backgroundUrl}")` : undefined,
            // The frame and the seal read these; one place decides the palette of the paper.
            ['--cs-border' as string]: template.borderColor,
            ['--cs-accent' as string]: template.accentColor,
          }}
        >
          {template.borderStyle !== 'none' && (
            <div className={`cs-frame cs-frame--${template.borderStyle}`} aria-hidden="true" />
          )}

          {template.logo && (
            <img
              className="cs-logo"
              src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`}
              alt=""
              aria-hidden="true"
            />
          )}

          {template.seal &&
            (template.code === 'alpha-illustrated' ? (
              /* Drawn as SVG so the seal's words can follow the ring: a struck ring, the text on the arc, a diamond at
                 the centre. The other sheets keep the CSS stamp until they are redrawn. */
              <svg className="cs-seal" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
                <circle cx="50" cy="50" r="46.6" fill="none" stroke="currentColor" strokeWidth="2.6" />
                <circle cx="50" cy="50" r="40.6" fill="none" stroke="currentColor" strokeWidth="0.6" />
                <defs>
                  <path id="cs-seal-arc" d="M 18.5 50 A 31.5 31.5 0 0 1 81.5 50" fill="none" />
                </defs>
                <text fontSize="10.5" fontWeight="600" fill="currentColor" letterSpacing="0.3">
                  <textPath href="#cs-seal-arc" startOffset="50%" textAnchor="middle">
                    {t('certificates.seal')}
                  </textPath>
                </text>
                <path d="M50 43 L54 50 L50 57 L46 50 Z" fill="currentColor" />
                <circle cx="50" cy="50" r="9.6" fill="none" stroke="currentColor" strokeWidth="0.5" />
              </svg>
            ) : (
              <div className="cs-seal" aria-hidden="true">
                <span>{t('certificates.seal')}</span>
              </div>
            ))}

          {template.fields.map((field) => {
            const value = fieldValue(field, sheet, locale);
            if (value.trim() === '') return null;
            const labelled = LABELLED.includes(field.fieldKey);
            return (
              <div
                key={`${field.fieldKey}-${field.sortOrder}-${field.labelAr ?? ''}`}
                className="cs-field"
                data-field={field.fieldKey}
                style={{
                  insetInlineStart: `${field.xPct}%`,
                  top: `${field.yPct}%`,
                  width: `${field.widthPct}%`,
                  fontSize: `${field.fontSize}pt`,
                  fontWeight: field.fontWeight,
                  textAlign: field.align,
                  color: field.color,
                }}
              >
                {labelled ? (
                  <span className="cs-field__pair">
                    <span className="cs-field__label">{t(`certificates.fieldLabel.${field.fieldKey}`)}</span>
                    <bdi dir="ltr" className="cs-field__value">{value}</bdi>
                  </span>
                ) : (
                  value
                )}
              </div>
            );
          })}
        </article>
      </div>
    </div>
  );
}

/**
 * The page a print run is composed on: one A4 sheet per certificate, no margins, no shell.
 *
 * The `@page` size is named per orientation so a portrait design is not forced onto landscape paper; the class on the
 * sheet selects it.
 */
export function PrintStack({ children }: { children: React.ReactNode }) {
  return <div className="cs-stack">{children}</div>;
}
