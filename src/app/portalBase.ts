import { useLocation } from 'react-router-dom';

/**
 * The portal whose shell the current path belongs to: the leader portal or the administrative one.
 *
 * A screen is one screen, and the portal it is drawn inside decides which addresses its own links point at. The
 * member registry, the certificates and the activities are the leader's work as much as the administrator's
 * (0254: a leader signs in to the leader portal), so they are mounted twice — `/leader/members` and
 * `/admin/members` — over one component and one server call. A link written as `/admin/members/:id` inside the
 * leader's copy would take a unit leader out of their portal and into a shell that is not theirs, which is the
 * defect this file exists to prevent.
 *
 * The default is the administrative base, so every screen that is not mounted under `/leader` keeps the paths it
 * always had.
 */
export type AreaBase = '/admin' | '/leader';

export function areaBase(pathname: string): AreaBase {
  return pathname.startsWith('/leader') ? '/leader' : '/admin';
}

export function useAreaBase(): AreaBase {
  return areaBase(useLocation().pathname);
}
