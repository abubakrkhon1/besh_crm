-- Pending applications enter active review before a final decision.
create or replace function public.enforce_application_status_transition()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' or new.reviewed_at is not null or new.reviewed_by is not null or new.denial_reason is not null then
      raise exception 'New applications must begin in pending status' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.status is not distinct from old.status then
    if row(new.reviewed_at, new.reviewed_by, new.denial_reason) is distinct from row(old.reviewed_at, old.reviewed_by, old.denial_reason) then
      if old.status in ('approved', 'denied') then
        raise exception 'A completed application decision is immutable' using errcode = '23514';
      end if;
      raise exception 'Review metadata may change only with a final decision' using errcode = '23514';
    end if;
    return new;
  end if;

  if old.status = 'pending' and new.status not in ('under_review', 'needs_documents', 'approved', 'denied') then
    raise exception 'Invalid application status transition' using errcode = '23514';
  elsif old.status = 'needs_documents' and new.status not in ('under_review', 'approved', 'denied') then
    raise exception 'Invalid application status transition' using errcode = '23514';
  elsif old.status = 'under_review' and new.status not in ('needs_documents', 'approved', 'denied') then
    raise exception 'Invalid application status transition' using errcode = '23514';
  elsif old.status in ('approved', 'denied') then
    raise exception 'A completed application decision is immutable' using errcode = '23514';
  end if;

  if new.status in ('approved', 'denied') then
    if auth.uid() is null then
      raise exception 'A completed application requires an authenticated reviewer' using errcode = '23514';
    end if;
    new.reviewed_at := now();
    new.reviewed_by := auth.uid();
    if new.status = 'approved' then new.denial_reason := null; end if;
  elsif row(new.reviewed_at, new.reviewed_by, new.denial_reason) is distinct from row(old.reviewed_at, old.reviewed_by, old.denial_reason) then
    raise exception 'Review metadata may change only with a final decision' using errcode = '23514';
  end if;
  return new;
end;
$$;
