-- Corresponding authors can also invite researchers at their institution who are not co-authors of a paper of theirs:
-- those invites name no paper. Seven invites per corresponding author in all (counted by the server function).

alter table public.invites alter column pmid drop not null;
