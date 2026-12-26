-- 0024_org_identity_and_age_bands.sql — the registered name of the organisation, and the age band
-- the owner corrected for the rover stages.
--
-- The name is the one registered for the group: «مجموعات ألفا الكشفية والإرشادية». The code stays
-- 'alpha-scouts': it is an internal identifier, not a label, and changing it would break every
-- reference to it.
--
-- The owner's decision on the age bands (2026-12-26): rovers and rover guides run 18 to 24, not to
-- 21. The other bands are unchanged. The update is keyed on the stage code, so it lands on the rows
-- that already exist whatever their ids are, and re-running it changes nothing.

update organizations
   set name_ar = 'مجموعات ألفا الكشفية والإرشادية'
 where code = 'alpha-scouts';

update scout_stages s
   set max_age = 24
  from organizations o
 where o.id = s.organization_id
   and o.code = 'alpha-scouts'
   and s.code in ('jawala', 'jawalat')
   and s.max_age <> 24;
