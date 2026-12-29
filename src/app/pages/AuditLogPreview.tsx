/**
 * Development harness for the audit log: the real component over fixed rows, no backend and no session. The filters run
 * against the fixture, so a filter that ignores its own value is visible here rather than in the owner's hands.
 */
import { setAuditRepository } from '../../core/audit';
import { makeAuditRepository } from '../preview/auditFixtures';
import { AuditLog } from './AuditLog';

export function AuditLogPreview() {
  setAuditRepository(makeAuditRepository());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <AuditLog />
    </div>
  );
}
