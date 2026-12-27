import { useEffect, useState } from 'react';
import { ALL_CAPABILITIES, getCapabilityRepository, type Capabilities } from '../core/capabilities';

/**
 * The capabilities the shell filters the menu by.
 *
 * It starts at "everything visible" and narrows once the server answers, so a menu never flashes empty and a failed
 * call never removes a link the person may use. The screen behind each link still reports its own refusal, which is
 * the honest second line of defence.
 */
export function useCapabilities(): Record<string, boolean> {
  const [capabilities, setCapabilities] = useState<Record<string, boolean>>({ ...ALL_CAPABILITIES });

  useEffect(() => {
    let alive = true;
    void getCapabilityRepository()
      .load()
      .then((answer) => {
        if (alive && answer) setCapabilities(answer);
      });
    return () => {
      alive = false;
    };
  }, []);

  return capabilities;
}
