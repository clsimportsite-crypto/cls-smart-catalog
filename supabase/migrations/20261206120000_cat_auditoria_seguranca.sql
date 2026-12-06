-- Auditoria 06/12: travas contra abuso do link público e permissões que sobravam.

-- 1. Funções de gatilho não precisam ser chamáveis pela API (o gatilho roda sem esse direito).
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- 2. Pedido: além do limite por navegador, no máximo 3 pedidos esperando por WhatsApp
--    e 20 pedidos por hora na loja. Quem troca de navegador não consegue travar o estoque todo.
create or replace function public.cat_revenda_pedir_limite(p_empresa uuid, p_zap text)
returns boolean language sql stable security definer set search_path = public as $$
  select (select count(*) from cat_pedidos where empresa_id = p_empresa and comprador_whatsapp = p_zap and status = 'novo') >= 3
      or (select count(*) from cat_pedidos where empresa_id = p_empresa and created_at > now() - interval '1 hour') >= 20
$$;
revoke all on function public.cat_revenda_pedir_limite(uuid, text) from public, anon, authenticated;

-- 3. Visita: no máximo 600 por hora por loja (sessão nova a cada chamada não enche a tabela).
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
  if (select count(*) from cat_eventos where empresa_id = v_eid and tipo = 'visita_vitrine'
       and created_at > now() - interval '1 hour') >= 600 then return; end if;
  insert into cat_eventos (empresa_id, tipo, canal, sessao) values (v_eid, 'visita_vitrine', 'revenda', p_sessao);
end $$;

-- 4. Importação: preço só para aparelho da própria loja (antes a chave estrangeira barrava, mas abortava a lista toda).
create or replace function public.cat_importar_aplicar(p_empresa uuid, p_texto text, p_ops jsonb)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_imp uuid;
  v_id uuid;
  v_item jsonb;
  v_criados int := 0;
  v_mudados int := 0;
  v_saidos int := 0;
begin
  if not public.cat_gestor(p_empresa) then
    raise exception 'Só o dono e o gerente importam a lista';
  end if;

  insert into cat_importacoes (empresa_id, origem, texto_original, status, total_itens, aplicada_em)
  values (p_empresa, 'colar', p_texto, 'aplicada',
          jsonb_array_length(coalesce(p_ops->'criar','[]')) + jsonb_array_length(coalesce(p_ops->'mudar','[]')), now())
  returning id into v_imp;

  for v_item in select * from jsonb_array_elements(coalesce(p_ops->'criar', '[]')) loop
    insert into cat_produtos (empresa_id, nome, slug, categoria_id, armazenamento, detalhe, condicao, cor, bateria, status)
    values (
      p_empresa,
      v_item->>'nome',
      trim(both '-' from regexp_replace(lower(v_item->>'nome'), '[^a-z0-9]+', '-', 'g')) || '-' || substr(md5(random()::text), 1, 6),
      (select id from cat_categorias where empresa_id = p_empresa and slug = v_item->>'categoria'),
      v_item->>'armazenamento', v_item->>'detalhe', v_item->>'condicao', v_item->>'cor',
      (v_item->>'bateria')::int, 'ativo')
    returning id into v_id;
    insert into cat_precos (empresa_id, produto_id, canal, preco_vista, origem)
    values (p_empresa, v_id, 'revenda', (v_item->>'preco')::numeric, 'manual');
    v_criados := v_criados + 1;
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_ops->'mudar', '[]')) loop
    v_id := (v_item->>'id')::uuid;
    continue when not exists (select 1 from cat_produtos where id = v_id and empresa_id = p_empresa);
    update cat_produtos set status = 'ativo' where id = v_id and status = 'indisponivel';
    insert into cat_precos (empresa_id, produto_id, canal, preco_vista, origem)
    values (p_empresa, v_id, 'revenda', (v_item->>'preco')::numeric, 'manual')
    on conflict (produto_id, canal) do update set preco_vista = excluded.preco_vista, origem = 'manual';
    v_mudados := v_mudados + 1;
  end loop;

  update cat_produtos p set status = 'indisponivel'
   where p.empresa_id = p_empresa and p.status = 'ativo'
     and p.id in (select (x #>> '{}')::uuid from jsonb_array_elements(coalesce(p_ops->'sair', '[]')) x)
     and not exists (select 1 from cat_reservas r where r.produto_id = p.id and (r.pedido_id is not null or r.ate > now()));
  get diagnostics v_saidos = row_count;

  update cat_importacoes set itens_prontos = v_criados + v_mudados where id = v_imp;
  return jsonb_build_object('importacao', v_imp, 'criados', v_criados, 'mudados', v_mudados, 'saidos', v_saidos);
end $$;
revoke all on function public.cat_importar_aplicar(uuid, text, jsonb) from public, anon;
grant execute on function public.cat_importar_aplicar(uuid, text, jsonb) to authenticated;

-- 5. Reservas vencidas há mais de um dia saem da tabela (o histórico fica em cat_reservas_log).
delete from public.cat_reservas where pedido_id is null and ate < now() - interval '1 day';

create or replace function public.cat_revenda_pedir(p_token text, p_sessao text, p_nome text, p_whatsapp text, p_pagamento text, p_entrega text, p_obs text, p_produtos uuid[])
returns jsonb language plpgsql security definer set search_path = public as $function$
declare
  l public.cat_lojas;
  v_pedidos uuid[] := array(select distinct x from unnest(p_produtos) x);
  v_ids uuid[];
  v_ocupados uuid[];
  v_pedido uuid;
  v_numero int;
  v_total numeric(12,2);
  v_ate timestamptz;
  v_nome text := trim(coalesce(p_nome, ''));
  v_zap text := regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g');
begin
  select * into l from public.cat_lojas where token_revenda = p_token;
  if not found or p_sessao is null or length(p_sessao) not between 16 and 64 then
    return jsonb_build_object('ok', false, 'motivo', 'link');
  end if;
  if length(v_nome) not between 2 and 80 or v_zap !~ '^[0-9]{10,13}$'
     or p_pagamento is null or p_pagamento not in ('pix','dinheiro','cartao','pix_cartao')
     or p_entrega is null or not (p_entrega = 'Entrega' or p_entrega = any(l.retiradas))
     or coalesce(array_length(v_pedidos, 1), 0) not between 1 and 8 then
    return jsonb_build_object('ok', false, 'motivo', 'dados');
  end if;
  if (select count(*) from public.cat_pedidos
      where empresa_id = l.empresa_id and sessao = p_sessao and created_at > now() - interval '1 hour') >= 5
     or public.cat_revenda_pedir_limite(l.empresa_id, v_zap) then
    return jsonb_build_object('ok', false, 'motivo', 'limite');
  end if;

  perform 1 from public.cat_produtos p
   where p.id = any(v_pedidos) and p.empresa_id = l.empresa_id order by p.id for update;

  select array_agg(p.id) into v_ids from public.cat_produtos p
   where p.id = any(v_pedidos) and p.empresa_id = l.empresa_id and p.status = 'ativo'
     and exists (select 1 from public.cat_precos pr where pr.produto_id = p.id and pr.canal = 'revenda');

  select array_agg(x) into v_ocupados from unnest(v_pedidos) x
   where not (x = any(coalesce(v_ids, '{}')))
      or exists (select 1 from public.cat_reservas r
                 where r.produto_id = x
                   and (r.pedido_id is not null or (r.ate > now() and r.sessao <> p_sessao)));
  if v_ocupados is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ocupado', 'ids', to_jsonb(v_ocupados));
  end if;

  perform pg_advisory_xact_lock(hashtextextended('cat_pedido:' || l.empresa_id::text, 0));
  select coalesce(max(numero), 0) + 1 into v_numero from public.cat_pedidos where empresa_id = l.empresa_id;

  insert into public.cat_pedidos (empresa_id, numero, comprador_nome, comprador_whatsapp,
                                  pagamento, entrega, observacao, total, sessao)
  values (l.empresa_id, v_numero, v_nome, v_zap, p_pagamento, p_entrega,
          nullif(trim(left(coalesce(p_obs, ''), 500)), ''), 0, p_sessao)
  returning id into v_pedido;

  insert into public.cat_pedido_itens (empresa_id, pedido_id, produto_id, descricao, preco)
  select l.empresa_id, v_pedido, p.id,
         concat_ws(' · ', p.nome, p.armazenamento, p.detalhe, p.cor,
                   case when p.bateria is not null then p.bateria || '% de bateria' end,
                   case p.condicao when 'cpo' then 'CPO' else p.condicao end),
         case when pr.preco_promocional is not null and (pr.promo_ate is null or pr.promo_ate > now())
              then pr.preco_promocional else pr.preco_vista end
  from public.cat_produtos p
  join public.cat_precos pr on pr.produto_id = p.id and pr.canal = 'revenda'
  where p.id = any(v_ids);

  update public.cat_pedidos
     set total = (select sum(preco) from public.cat_pedido_itens where pedido_id = v_pedido)
   where id = v_pedido
  returning total into v_total;

  v_ate := now() + make_interval(mins => l.segura_minutos);
  insert into public.cat_reservas (produto_id, empresa_id, sessao, ate, pedido_id)
  select x, l.empresa_id, p_sessao, v_ate, v_pedido from unnest(v_ids) x
  on conflict (produto_id) do update
    set sessao = excluded.sessao, ate = excluded.ate, pedido_id = excluded.pedido_id;

  return jsonb_build_object('ok', true, 'numero', v_numero, 'total', v_total, 'ate', v_ate);
end $function$;
