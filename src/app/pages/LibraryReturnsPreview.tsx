/** Development harness for The returns desk: the real screen over the module's fixed store. */
import { setLibraryRepository } from '../../core/library';
import { createLibraryFixture } from './libraryFixture';
import { LibraryReturns } from './LibraryReturns';

export function LibraryReturnsPreview() {
  setLibraryRepository(createLibraryFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <LibraryReturns />
    </div>
  );
}
