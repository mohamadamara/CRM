-- Invoice numbers are allocated by locking the business row, so two people issuing invoices at the same moment
-- can never receive the same number. Callable by any member with finance access (managers can't update businesses).
create or replace function app.allocate_invoice_number(b uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  n integer;
  prefix text;
begin
  if not app.can_finance(b) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update businesses set next_invoice_number = next_invoice_number + 1
  where id = b
  returning next_invoice_number - 1, invoice_prefix into n, prefix;
  -- Skip numbers that already exist (e.g. after the counter was changed manually).
  while exists (select 1 from invoices where business_id = b and number = prefix || n::text) loop
    update businesses set next_invoice_number = next_invoice_number + 1 where id = b
    returning next_invoice_number - 1 into n;
  end loop;
  return prefix || n::text;
end $$;
grant execute on function app.allocate_invoice_number(uuid) to app_user;
