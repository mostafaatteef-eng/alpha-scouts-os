/**
 * Development harness for one conversation: four messages, one of them read, one not yet, and the reply box.
 */
import { setMessagingRepository } from '../../core/messaging';
import { messagingFixture } from '../preview/messagingFixtures';
import { MessageThread } from './MessageThread';

export function MessageThreadPreview() {
  setMessagingRepository(messagingFixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MessageThread conversationId="c-direct-1" />
    </div>
  );
}
