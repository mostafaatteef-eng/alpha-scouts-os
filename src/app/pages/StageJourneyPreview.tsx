/**
 * Development harness for the stage journey: the real screen over the curriculum's own ladder.
 *
 * The four steps are the same fixture the progression screen is reviewed on, which is the ladder as the seed
 * migrations write it — the guides' names, age bands, units, slogans and page references, with no minimum badge count
 * on three of the four stages. Nothing on this screen is written here.
 */
import { useMemo } from 'react';
import { setProgrammeRepository } from '../../core/programme';
import { PREVIEW_REPOSITORY } from './ProgressionPreview';
import { StageJourney } from './StageJourney';

export function StageJourneyPreview() {
  useMemo(() => setProgrammeRepository(PREVIEW_REPOSITORY), []);
  return <StageJourney />;
}
