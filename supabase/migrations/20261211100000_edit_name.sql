-- Your name on your profile: the name taken from your papers, which you may change a little (one space and one hyphen
-- added, a space made a hyphen, and one letter's case). The name from your papers is kept in paper_name.
alter table public.members add column if not exists paper_name text;

-- Whether next is orig with at most one space added, one hyphen added (or a space made a hyphen) and one letter's case
-- changed. Read left to right: a character the same goes on; else a letter in the other case, a space added, a
-- hyphen added, or a hyphen in place of a space, each once.
create or replace function public.name_change_ok(orig text, next text) returns boolean
language plpgsql immutable set search_path = public as $$
declare
  i int := 1; j int := 1; sp int := 1; hy int := 1; cs int := 1;
  a text; b text;
begin
  if orig is null or next is null or next <> btrim(next) or next ~ '  ' or char_length(next) < 2 then return false; end if;
  while j <= char_length(next) loop
    b := substr(next, j, 1);
    a := case when i <= char_length(orig) then substr(orig, i, 1) else null end;
    if a is not null and a = b then i := i + 1; j := j + 1;
    elsif a is not null and lower(a) = lower(b) and a <> b and cs > 0 then cs := cs - 1; i := i + 1; j := j + 1;
    elsif b = '-' and a = ' ' and hy > 0 then hy := hy - 1; i := i + 1; j := j + 1;
    elsif b = ' ' and sp > 0 then sp := sp - 1; j := j + 1;
    elsif b = '-' and hy > 0 then hy := hy - 1; j := j + 1;
    else return false;
    end if;
  end loop;
  return i > char_length(orig);
end $$;

create or replace function public.my_paper_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(paper_name, name) from public.members where id = auth.uid()
$$;

create or replace function public.set_name(new_name text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  orig text;
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  select coalesce(paper_name, name) into orig from public.members where id = auth.uid();
  if not public.name_change_ok(orig, new_name) then
    raise exception 'You can add one space and one hyphen, and change one letter between capital and small' using errcode = 'P0001';
  end if;
  update public.members set paper_name = orig, name = new_name where id = auth.uid();
  return public.me();
end $$;

grant execute on function public.set_name(text) to authenticated;
grant execute on function public.my_paper_name() to authenticated;
