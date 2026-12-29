import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';
import './image-viewer.css';

/**
 * The picture viewer: categories as tabs, one panel that enlarges the chosen picture.
 *
 * A photograph on a screen was a photograph and nothing else — ten `<img>` in the product and not one of them opened.
 * This is the one place a picture gets bigger, and it takes its categories from the data rather than from a hand-written
 * list: the caller passes the groups it already has (the media library's kinds, a gallery's sections), so a new category
 * appears in the tabs the day it appears in the data.
 *
 * It is a dialog, so it behaves like one: Escape closes it, the arrows move through the group, focus goes to the close
 * button on open and returns to whatever opened it on close, and the page behind does not scroll while it is up.
 */
export interface ViewerImage {
  id: string;
  src: string;
  alt: string;
  title?: string;
  description?: string;
}

export interface ViewerGroup {
  key: string;
  label: string;
  images: ViewerImage[];
}

export function ImageViewer({
  groups,
  startId,
  onClose,
}: {
  groups: ViewerGroup[];
  startId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const open = startId !== null;
  const usable = useMemo(() => groups.filter((group) => group.images.length > 0), [groups]);

  const [groupKey, setGroupKey] = useState('');
  const [index, setIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<Element | null>(null);

  // Opening lands on the picture that was clicked, in its own category.
  useEffect(() => {
    if (!open) return;
    const group = usable.find((candidate) => candidate.images.some((image) => image.id === startId)) ?? usable[0];
    if (!group) return;
    const position = Math.max(0, group.images.findIndex((image) => image.id === startId));
    setGroupKey(group.key);
    setIndex(position);
    setZoomed(false);
    openerRef.current = document.activeElement;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus();
    };
  }, [open, startId, usable]);

  const group = usable.find((candidate) => candidate.key === groupKey) ?? usable[0];
  const images = group?.images ?? [];
  const image = images[index];

  const step = useCallback(
    (direction: 1 | -1) => {
      if (images.length < 2) return;
      setZoomed(false);
      setIndex((current) => (current + direction + images.length) % images.length);
    },
    [images.length],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowLeft') step(1);
      else if (event.key === 'ArrowRight') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, step]);

  if (!open || !image) return null;

  return (
    <div className="iv-backdrop" role="presentation" onClick={onClose}>
      <div
        className="iv-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t('viewer.label')}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="iv-head">
          {usable.length > 1 ? (
            <div className="iv-tabs" role="tablist" aria-label={t('viewer.categories')}>
              {usable.map((candidate) => (
                <button
                  key={candidate.key}
                  type="button"
                  role="tab"
                  aria-selected={candidate.key === group?.key}
                  className={`iv-tab${candidate.key === group?.key ? ' is-on' : ''}`}
                  onClick={() => {
                    setGroupKey(candidate.key);
                    setIndex(0);
                    setZoomed(false);
                  }}
                >
                  {candidate.label}
                </button>
              ))}
            </div>
          ) : (
            <p className="iv-title">{group?.label}</p>
          )}
          <div className="iv-tools">
            <button
              type="button"
              className="iv-tool"
              onClick={() => setZoomed((current) => !current)}
              aria-pressed={zoomed}
              aria-label={zoomed ? t('viewer.zoomOut') : t('viewer.zoomIn')}
            >
              {zoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
            </button>
            <button type="button" className="iv-tool" onClick={onClose} aria-label={t('viewer.close')} ref={closeRef}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className={`iv-stage${zoomed ? ' is-zoomed' : ''}`}>
          <img className="iv-image" src={image.src} alt={image.alt} width={1600} height={1600} />
        </div>

        {images.length > 1 && (
          <div className="iv-foot">
            <button type="button" className="iv-tool" onClick={() => step(-1)} aria-label={t('viewer.previous')}>
              <ChevronRight size={20} />
            </button>
            <p className="iv-count">{t('viewer.count', { position: index + 1, total: images.length })}</p>
            <button type="button" className="iv-tool" onClick={() => step(1)} aria-label={t('viewer.next')}>
              <ChevronLeft size={20} />
            </button>
          </div>
        )}

        {(image.title || image.description) && (
          <div className="iv-caption">
            {image.title && <p className="iv-caption__title">{image.title}</p>}
            {image.description && <p className="iv-caption__text">{image.description}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
