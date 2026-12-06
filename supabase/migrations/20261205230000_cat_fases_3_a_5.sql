-- Fases 3 a 5
-- 3. Foto trocada apaga a antiga: a equipe precisa enxergar o arquivo para apagar.
create policy cat_fotos_sel on storage.objects for select to authenticated
  using (bucket_id = 'cat-fotos' and public.cat_membro(((storage.foldername(name))[1])::uuid));

-- 4. Pedido novo vira tarefa no CLS Control (aba Tarefas), para quem cuida da revenda.
alter table public.cat_lojas add column responsavel_revenda text;
update public.cat_lojas set responsavel_revenda = 'Marta' where slug = 'cls';

create or replace function public.cat_pedido_vira_tarefa() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l public.cat_lojas;
  v_itens text;
begin
  select * into l from cat_lojas where empresa_id = new.empresa_id;
  select string_agg('• ' || descricao || ' · R$ ' || to_char(preco, 'FM999G999D00'), E'\n') into v_itens
    from cat_pedido_itens where pedido_id = new.id;
  insert into tarefas (empresa_id, titulo, data, tipo, responsavel, mensagem)
  values (new.empresa_id,
          '🛒 Pedido de revenda #' || new.numero || ' · ' || new.comprador_nome || ' · R$ ' || to_char(new.total, 'FM999G999D00'),
          (now() at time zone 'America/Sao_Paulo')::date,
          'revenda',
          l.responsavel_revenda,
          coalesce(v_itens, '') || E'\nPagamento: ' || new.pagamento || ' · ' || new.entrega ||
          E'\nWhatsApp: ' || new.comprador_whatsapp ||
          coalesce(E'\nObs.: ' || new.observacao, '') ||
          E'\nConfirme ou cancele no Smart Catalog > Pedidos.');
  return null;
end $$;

-- adiado até o fim da transação: os itens do pedido já estão gravados
create constraint trigger cat_pedidos_tarefa after insert on public.cat_pedidos
  deferrable initially deferred for each row execute function public.cat_pedido_vira_tarefa();

create or replace function public.cat_pedido_fecha_tarefa() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- shortcut: acha a tarefa pelo título; se o CLS Control ganhar coluna de pedido, ligar por ela
  update tarefas set feito = true
   where empresa_id = new.empresa_id and tipo = 'revenda' and not coalesce(feito, false)
     and titulo like '🛒 Pedido de revenda #' || new.numero || ' ·%';
  return null;
end $$;
create trigger cat_pedidos_fecha_tarefa after update of status on public.cat_pedidos
  for each row when (old.status = 'novo' and new.status <> 'novo') execute function public.cat_pedido_fecha_tarefa();

revoke all on function public.cat_pedido_vira_tarefa(), public.cat_pedido_fecha_tarefa() from public, anon, authenticated;

-- 5. Visitas da vitrine (uma por navegador por hora) e números da revenda.
create or replace function public.cat_revenda_visita(p_token text, p_sessao text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_eid uuid;
begin
  if p_sessao is null or length(p_sessao) not between 16 and 64 then return; end if;
  select empresa_id into v_eid from cat_lojas where token_revenda = p_token;
  if v_eid is null then return; end if;
  if exists (select 1 from cat_eventos where empresa_id = v_eid and sessao = p_sessao and tipo = 'visita_vitrine'
              and created_at > now() - interval '1 hour') then return; end if;
  insert into cat_eventos (empresa_id, tipo, canal, sessao) values (v_eid, 'visita_vitrine', 'revenda', p_sessao);
end $$;
grant execute on function public.cat_revenda_visita(text, text) to anon, authenticated;

alter table public.cat_reservas_log add column empresa_id uuid;
update public.cat_reservas_log g set empresa_id = p.empresa_id from cat_produtos p where p.id = g.produto_id;
create index cat_reservas_log_emp_idx on public.cat_reservas_log (empresa_id, created_at desc);
create or replace function public.cat_reservas_log_empresa() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.empresa_id := coalesce(new.empresa_id, (select empresa_id from cat_produtos where id = new.produto_id));
  return new;
end $$;
create trigger cat_reservas_log_empresa before insert on public.cat_reservas_log
  for each row execute function public.cat_reservas_log_empresa();

create or replace function public.cat_relatorio_revenda(p_empresa uuid, p_dias int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  desde timestamptz := now() - make_interval(days => least(greatest(p_dias, 1), 365));
begin
  if not public.cat_gestor(p_empresa) then raise exception 'Só o dono e o gerente veem os números'; end if;
  return jsonb_build_object(
    'visitas', (select count(distinct sessao) from cat_eventos
                 where empresa_id = p_empresa and tipo = 'visita_vitrine' and canal = 'revenda' and created_at >= desde),
    'seguraram', (select count(distinct sessao) from cat_reservas_log where empresa_id = p_empresa and created_at >= desde),
    'segurados', (select count(*) from cat_reservas_log where empresa_id = p_empresa and created_at >= desde),
    'pedidos', (select count(*) from cat_pedidos where empresa_id = p_empresa and created_at >= desde),
    'confirmados', (select count(*) from cat_pedidos where empresa_id = p_empresa and status = 'confirmado' and created_at >= desde),
    'cancelados', (select count(*) from cat_pedidos where empresa_id = p_empresa and status = 'cancelado' and created_at >= desde),
    'faturado', (select coalesce(sum(total), 0) from cat_pedidos where empresa_id = p_empresa and status = 'confirmado' and created_at >= desde),
    'mais_segurados', coalesce((
      select jsonb_agg(x) from (
        select trim(p.nome || ' ' || coalesce(p.armazenamento, '')) as modelo, count(*) as vezes
          from cat_reservas_log g join cat_produtos p on p.id = g.produto_id
         where g.empresa_id = p_empresa and g.created_at >= desde
         group by 1 order by 2 desc limit 6) x), '[]'),
    'mais_vendidos', coalesce((
      select jsonb_agg(x) from (
        select trim(p.nome || ' ' || coalesce(p.armazenamento, '')) as modelo, count(*) as vezes, sum(i.preco) as valor
          from cat_pedido_itens i join cat_pedidos d on d.id = i.pedido_id join cat_produtos p on p.id = i.produto_id
         where d.empresa_id = p_empresa and d.status = 'confirmado' and d.created_at >= desde
         group by 1 order by 2 desc, 3 desc limit 6) x), '[]'),
    'compradores', coalesce((
      select jsonb_agg(x) from (
        select comprador_nome as nome, comprador_whatsapp as whatsapp, count(*) as pedidos, sum(total) as valor
          from cat_pedidos where empresa_id = p_empresa and status = 'confirmado' and created_at >= desde
         group by 1, 2 order by 4 desc limit 8) x), '[]'),
    'por_dia', coalesce((
      select jsonb_agg(x order by dia) from (
        select (created_at at time zone 'America/Sao_Paulo')::date as dia,
               count(*) filter (where tipo = 'visita') as visitas, count(*) filter (where tipo = 'pedido') as pedidos
          from (select created_at, 'visita' as tipo from cat_eventos
                 where empresa_id = p_empresa and tipo = 'visita_vitrine' and canal = 'revenda' and created_at >= desde
                union all
                select created_at, 'pedido' from cat_pedidos where empresa_id = p_empresa and created_at >= desde) u
         group by 1) x), '[]'));
end $$;
revoke all on function public.cat_relatorio_revenda(uuid, int) from public, anon;
grant execute on function public.cat_relatorio_revenda(uuid, int) to authenticated;
