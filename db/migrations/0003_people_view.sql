-- app_user has no access to the users table (password hashes live there).
-- This view exposes only the id, name and email of people who belong to the current business.
create view people with (security_barrier) as
  select u.id, u.name, u.email
  from users u
  where exists (
    select 1 from memberships m
    where m.user_id = u.id
      and m.business_id = nullif(current_setting('app.business_id', true), '')::uuid
      and app.is_member(m.business_id)
  );
grant select on people to app_user;
