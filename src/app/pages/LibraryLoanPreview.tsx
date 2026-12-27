/** Development harness for The lending desk: the real screen over the module's fixed store. */
import { setLibraryRepository } from '../../core/library';
import { createLibraryFixture } from './libraryFixture';
import { LibraryLoan } from './LibraryLoan';

export function LibraryLoanPreview() {
  setLibraryRepository(createLibraryFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <LibraryLoan />
    </div>
  );
}
