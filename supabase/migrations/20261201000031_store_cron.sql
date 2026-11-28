-- Agendador das rotinas por tempo, no próprio Supabase (pg_cron + pg_net).
--
-- A cada 5 minutos o banco chama /api/cron/expire-orders do site, que numa chamada só:
--   - vence pedidos Pix/boleto sem pagamento no prazo e devolve o estoque;
--   - manda os e-mails e webhooks de "pagamento pendente";
--   - envia os avisos de volta ao estoque (leads) que ficaram na fila;
--   - reenvia webhooks que falharam.
--
-- O segredo (CRON_SECRET, o mesmo da Vercel) fica no Vault do Supabase com o nome 'cron_secret', gravado fora
-- das migrations: nunca aparece no código. Sem o segredo no Vault, a rotina não chama nada.
-- O endereço pode ser trocado gravando 'cron_url' no Vault; sem ele, vale o domínio da loja.

create extension if not exists pg_net;

create or replace function app_private.run_store_cron()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_url text;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1;
  if v_secret is null or v_secret = '' then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'cron_url' limit 1;
  return net.http_get(
    url := coalesce(nullif(v_url, ''), 'https://dinoblackgames.com.br/api/cron/expire-orders'),
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 60000
  );
end;
$$;

revoke all on function app_private.run_store_cron() from public, anon, authenticated, app_server;

-- Reagendar não duplica: remove a versão anterior antes de criar.
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('dinoblack-rotinas', 'dinoblack-limpeza-cron');
end $$;

select cron.schedule('dinoblack-rotinas', '*/5 * * * *', 'select app_private.run_store_cron()');

-- O histórico de execuções do pg_cron cresce sem limite: guarda só os últimos 7 dias.
select cron.schedule('dinoblack-limpeza-cron', '17 4 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
