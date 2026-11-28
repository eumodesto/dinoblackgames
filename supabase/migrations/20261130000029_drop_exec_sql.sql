-- Remove o exec_sql: rodava SQL arbitrário como SECURITY DEFINER, chamado pela chave service_role via REST.
-- Era o caminho reserva do servidor quando a conexão direta falhava. O servidor agora conecta só direto,
-- com o papel app_server (migration 28), e o atalho deixou de existir no código.
drop function if exists public.exec_sql(text, jsonb);
