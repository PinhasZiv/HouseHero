-- "Done" straight from a reminder notification (stage 5).
--
-- The service worker has no session, so the push carries a signed one-time
-- token instead (see supabase/functions/_shared/pushAction.ts). The
-- complete-from-push function checks the signature and expiry, then calls
-- complete_task_from_push below with the service role.
--
-- This adds one table and one function, and changes no existing row.
--
-- push_action_tokens: the ids of tokens already used. Its primary key is the
-- whole single-use rule: a second tap, a replay, or two taps racing - only
-- one insert wins. Nobody reads it from the app, so it has row level
-- security on and no policy at all; only the service role reaches it.

create table if not exists public.push_action_tokens (
  jti text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  used_at timestamptz not null default now()
);

alter table public.push_action_tokens enable row level security;
revoke all on table public.push_action_tokens from public, anon, authenticated;

-- Marks a task done for the person the token was sent to.
--
-- Returns json: status 'done' (with the task's title and points), or
-- 'already_handled' when the task was done, skipped or moved since the
-- notification went out - then nothing changes. A used token raises
-- 'token_used' (23505) before anything else happens.
--
-- complete_task does the real work, exactly as from the app: it reads the
-- person from auth.uid(), so that is set to the token's user for this
-- transaction only. complete_task then checks they are still a member.
create or replace function public.complete_task_from_push(
  p_jti text,
  p_user uuid,
  p_task uuid,
  p_due date
)
returns json language plpgsql security definer set search_path = public as $$
declare
  target public.tasks;
  zone text;
  local_today date;
begin
  insert into public.push_action_tokens (jti, user_id, task_id) values (p_jti, p_user, p_task);

  select * into target from public.tasks where id = p_task for update;
  if target.id is null or target.is_done or target.due_date is distinct from p_due then
    return json_build_object('status', 'already_handled');
  end if;

  select timezone into zone from public.profiles where id = p_user;
  local_today := (now() at time zone coalesce(zone, 'UTC'))::date;
  -- A reminder for tomorrow can't be done early from the tray.
  if target.due_date > local_today then
    return json_build_object('status', 'already_handled');
  end if;

  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform public.complete_task(p_task, local_today);

  return json_build_object('status', 'done', 'title', target.title, 'points', target.points);
end;
$$;

revoke execute on function public.complete_task_from_push(text, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.complete_task_from_push(text, uuid, uuid, date) to service_role;
