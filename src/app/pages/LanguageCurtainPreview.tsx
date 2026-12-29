/**
 * Development harness for the language curtain: the overlay held open so it can be judged at three widths.
 *
 * In the product it is up for a few hundred milliseconds while the page rebuilds in the other language. A screenshot of
 * a thing that lasts 240ms is not a review, so here it stays.
 */
import { LanguageCurtain } from '../components/LanguageCurtain';

export function LanguageCurtainPreview() {
  return (
    <div style={{ minBlockSize: '100vh' }}>
      <LanguageCurtain show />
    </div>
  );
}
