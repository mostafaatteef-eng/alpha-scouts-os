/** Development harness for What is late: the real screen over the module's fixed store. */
import { setLibraryRepository } from '../../core/library';
import { createLibraryFixture } from './libraryFixture';
import { LibraryOverdue } from './LibraryOverdue';

export function LibraryOverduePreview() {
  setLibraryRepository(createLibraryFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <LibraryOverdue />
    </div>
  );
}
