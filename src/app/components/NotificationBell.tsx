import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { getNotificationsRepository } from '../../core/notifications';
import '../pages/notifications.css';

/**
 * The count in the bar, and the way to the list.
 *
 * This was the "notification bell that does nothing" the shell deliberately left out: a control that looks live but
 * is not is worse than no control. Behind it now is a real answer — `app.my_notifications` writes the caller's own
 * conditions and returns their unread count — so the bell returns, with a count that is the same number the screen
 * shows.
 *
 * A failed call draws nothing rather than a zero: "0" is a claim that nothing is waiting, and a network blink is not
 * evidence of that.
 */
export function NotificationBell() {
  const { t } = useTranslation();
  const repo = getNotificationsRepository();
  const [unread, setUnread] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    if (!repo.isConfigured) return;
    void repo.feed(1).then((result) => {
      if (alive && result.ok) setUnread(result.data.unread);
    });
    return () => { alive = false; };
  }, [repo]);

  if (unread === null) return null;

  return (
    <Link
      className="as-btn as-btn--sm nt-bell"
      to="/notifications"
      aria-label={t('notifications.bellLabel', { count: unread })}
      title={t('notifications.bellLabel', { count: unread })}
      data-testid="notification-bell"
    >
      <Bell size={15} aria-hidden="true" />
      {unread > 0 && <span className="nt-bell__count" dir="ltr">{unread}</span>}
    </Link>
  );
}
