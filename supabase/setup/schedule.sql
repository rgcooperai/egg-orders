-- Run once in the Supabase SQL Editor AFTER deploying the "notify" function.
-- Replace the two values in angle brackets first:
--   <PROJECT_URL>  e.g. https://abcdefghijkl.supabase.co  (Project Settings > API)
--   <CRON_SECRET>  the same random string you set as the function's CRON_SECRET

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('<PROJECT_URL>', 'project_url');
select vault.create_secret('<CRON_SECRET>', 'cron_secret');

-- Every 15 minutes, ask the function to send whatever emails are due.
-- It also keeps the free Supabase project from pausing in quiet weeks.
select cron.schedule(
  'egg-notify',
  '*/15 * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $job$
);

-- To check it is running:   select * from cron.job_run_details order by start_time desc limit 5;
-- To stop it:               select cron.unschedule('egg-notify');
