/**
 * Development harness for the inbox: four conversations, two of them unread, one of each kind.
 *
 * The strip and the rows are computed from the same fixture array, which is the property the real screen has because
 * both come from the server's own counter.
 */
import { setMessagingRepository } from '../../core/messaging';
import { messagingFixture } from '../preview/messagingFixtures';
import { Messages } from './Messages';

export function MessagesPreview() {
  setMessagingRepository(messagingFixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Messages />
    </div>
  );
}
