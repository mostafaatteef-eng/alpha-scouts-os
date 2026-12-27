/** Development harness for The shelf: the real screen over the module's fixed store. */
import { setLibraryRepository } from '../../core/library';
import { createLibraryFixture } from './libraryFixture';
import { Library } from './Library';

export function LibraryPreview() {
  setLibraryRepository(createLibraryFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Library />
    </div>
  );
}
