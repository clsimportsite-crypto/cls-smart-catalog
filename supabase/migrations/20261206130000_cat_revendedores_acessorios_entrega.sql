-- Revendedor com link pessoal, acessórios com preço de revenda, entrega com endereço e taxa,
-- e pedido confirmado vira pedido de entrega no CLS Control.

-- 1. Revendedores: só quem está no cadastro de revenda do CLS Control (parceiros tipo revenda).
create table public.cat_revendedores (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  parceiro_id uuid not null references public.parceiros(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (empresa_id, parceiro_id)
);
alter table public.cat_revendedores enable row level security;
create policy cat_revendedores_sel on public.cat_revendedores for select to authenticated using (public.cat_membro(empresa_id));
create policy cat_revendedores_wr on public.cat_revendedores for all to authenticated
  using (public.cat_gestor(empresa_id)) with check (public.cat_gestor(empresa_id));

create or replace function public.cat_revendedor_valida() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from parceiros where id = new.parceiro_id and empresa_id = new.empresa_id and tipo = 'revenda') then
    raise exception 'Só entra quem está no cadastro de revendedores do CLS Control';
  end if;
  return new;
end $$;
create trigger cat_revendedores_valida before insert or update on public.cat_revendedores
  for each row execute function public.cat_revendedor_valida();
revoke all on function public.cat_revendedor_valida() from public, anon, authenticated;

-- link pessoal → loja e revendedor (só ativo e ainda revenda no CLS Control)
create or replace function public.cat_revenda_acesso(p_token text)
returns table (empresa_id uuid, revendedor_id uuid, nome text, telefone text)
language sql stable security definer set search_path = public as $$
  select r.empresa_id, r.id, pa.nome, pa.telefone
    from cat_revendedores r join parceiros pa on pa.id = r.parceiro_id and pa.tipo = 'revenda'
   where r.token = p_token and r.ativo
$$;
revoke all on function public.cat_revenda_acesso(text) from public, anon, authenticated;

-- 2. Acessórios (capinha, película, carregador, fone…): preço de revenda definido pela loja.
create table public.cat_acessorios (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  nome text not null check (length(trim(nome)) between 2 and 80),
  preco numeric(12,2) not null check (preco > 0 and preco < 100000),
  ativo boolean not null default true,
  ordem int not null default 0,
  created_at timestamptz not null default now()
);
create index cat_acessorios_emp_idx on public.cat_acessorios (empresa_id, ordem);
alter table public.cat_acessorios enable row level security;
create policy cat_acessorios_sel on public.cat_acessorios for select to authenticated using (public.cat_membro(empresa_id));
create policy cat_acessorios_wr on public.cat_acessorios for all to authenticated
  using (public.cat_gestor(empresa_id)) with check (public.cat_gestor(empresa_id));

-- 3. Entrega e itens com quantidade
alter table public.cat_lojas add column taxa_entrega numeric(12,2) not null default 50 check (taxa_entrega >= 0);
alter table public.cat_pedidos
  add column revendedor_id uuid references public.cat_revendedores(id) on delete set null,
  add column endereco text,
  add column taxa_entrega numeric(12,2) not null default 0,
  add column pedido_cls_id uuid references public.pedidos(id) on delete set null;
create index cat_pedidos_revendedor_idx on public.cat_pedidos (revendedor_id);
alter table public.cat_pedido_itens
  add column quantidade int not null default 1 check (quantidade between 1 and 50),
  add column acessorio_id uuid references public.cat_acessorios(id) on delete set null;

-- 4. Funções públicas passam a abrir só com link pessoal. O link antigo da loja deixa de valer.
create or replace function public.cat_revenda_vitrine(p_token text, p_sessao text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $function$
declare
  a record;
  l public.cat_lojas;
begin
  select * into a from cat_revenda_acesso(p_token);
  if not found then return null; end if;
  select * into l from cat_lojas where empresa_id = a.empresa_id;

  return jsonb_build_object(
    'loja', jsonb_build_object('nome', l.nome, 'whatsapp', l.whatsapp, 'segura_minutos', l.segura_minutos,
                               'retiradas', to_jsonb(l.retiradas), 'taxa_entrega', l.taxa_entrega),
    'revendedor', jsonb_build_object('nome', a.nome, 'whatsapp', regexp_replace(coalesce(a.telefone, ''), '\D', '', 'g')),
    'acessorios', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome, 'preco', x.preco) order by x.ordem, x.nome)
                              from cat_acessorios x where x.empresa_id = a.empresa_id and x.ativo), '[]'::jsonb),
    'agora', now(),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'nome', p.nome, 'armazenamento', p.armazenamento, 'detalhe', p.detalhe,
               'cor', p.cor, 'condicao', p.condicao, 'bateria', p.bateria, 'foto', p.foto_url,
               'categoria', c.slug, 'categoria_nome', c.nome,
               'preco', case when pr.preco_promocional is not null and (pr.promo_ate is null or pr.promo_ate > now())
                             then pr.preco_promocional else pr.preco_vista end,
               'preco_de', case when pr.preco_promocional is not null and (pr.promo_ate is null or pr.promo_ate > now())
                                then pr.preco_vista end,
               'estado', case when r.produto_id is null then 'livre'
                              when r.sessao = p_sessao and r.pedido_id is not null then 'pedido'
                              when r.sessao = p_sessao then 'meu'
                              else 'segurado' end,
               'ate', case when r.ate > now() then r.ate end)
             order by coalesce(c.ordem, 999), pr.preco_vista, p.nome, p.bateria desc nulls last)
      from cat_produtos p
      join cat_precos pr on pr.produto_id = p.id and pr.canal = 'revenda'
      left join cat_categorias c on c.id = p.categoria_id
      left join cat_reservas r on r.produto_id = p.id and (r.ate > now() or r.pedido_id is not null)
      where p.empresa_id = a.empresa_id and p.status = 'ativo'), '[]'::jsonb));
end $function$;

create or replace function public.cat_revenda_segurar(p_token text, p_sessao text, p_produto uuid)
returns jsonb language plpgsql security definer set search_path = public as $function$
declare
  l public.cat_lojas;
  v_ate timestamptz;
  v_ja_meu boolean;
begin
  select lo.* into l from cat_lojas lo join cat_revenda_acesso(p_token) a on a.empresa_id = lo.empresa_id;
  if not found or p_sessao is null or length(p_sessao) not between 16 and 64 then
    return jsonb_build_object('ok', false, 'motivo', 'link');
  end if;
  if not exists (select 1 from cat_produtos p
                 join cat_precos pr on pr.produto_id = p.id and pr.canal = 'revenda'
                 where p.id = p_produto and p.empresa_id = l.empresa_id and p.status = 'ativo') then
    return jsonb_build_object('ok', false, 'motivo', 'indisponivel');
  end if;

  select exists (select 1 from cat_reservas
                 where produto_id = p_produto and sessao = p_sessao and ate > now() and pedido_id is null)
    into v_ja_meu;
  if not v_ja_meu then
    if (select count(*) from cat_reservas
        where empresa_id = l.empresa_id and sessao = p_sessao and ate > now() and pedido_id is null) >= 8 then
      return jsonb_build_object('ok', false, 'motivo', 'limite');
    end if;
    if (select count(*) from cat_reservas_log
        where produto_id = p_produto and sessao = p_sessao and created_at > now() - interval '2 hours') >= 2 then
      return jsonb_build_object('ok', false, 'motivo', 'repetido');
    end if;
  end if;

  insert into cat_reservas as r (produto_id, empresa_id, sessao, ate)
  values (p_produto, l.empresa_id, p_sessao, now() + make_interval(mins => l.segura_minutos))
  on conflict (produto_id) do update
    set sessao = excluded.sessao,
        ate = case when r.sessao = excluded.sessao and r.ate > now() then r.ate else excluded.ate end
    where r.pedido_id is null and (r.ate <= now() or r.sessao = excluded.sessao)
  returning r.ate into v_ate;

  if v_ate is null then return jsonb_build_object('ok', false, 'motivo', 'segurado'); end if;
  if not v_ja_meu then
    insert into cat_reservas_log (produto_id, sessao) values (p_produto, p_sessao);
  end if;
  return jsonb_build_object('ok', true, 'ate', v_ate);
end $function$;

create or replace function public.cat_revenda_soltar(p_token text, p_sessao text, p_produto uuid)
returns boolean language sql security definer set search_path = public as $$
  with apagada as (
    delete from cat_reservas r using cat_revenda_acesso(p_token) a
    where r.empresa_id = a.empresa_id and r.produto_id = p_produto and r.sessao = p_sessao and r.pedido_id is null
    returning 1)
  select exists (select 1 from apagada);
$$;

create or replace function public.cat_revenda_visita(p_token text, p_sessao text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_eid uuid;
begin
  if p_sessao is null or length(p_sessao) not between 16 and 64 then return; end if;
  select empresa_id into v_eid from cat_revenda_acesso(p_token);
  if v_eid is null then return; end if;
  if exists (select 1 from cat_eventos where empresa_id = v_eid and sessao = p_sessao and tipo = 'visita_vitrine'
              and created_at > now() - interval '1 hour') then return; end if;
  if (select count(*) from cat_eventos where empresa_id = v_eid and tipo = 'visita_vitrine'
       and created_at > now() - interval '1 hour') >= 600 then return; end if;
  insert into cat_eventos (empresa_id, tipo, canal, sessao) values (v_eid, 'visita_vitrine', 'revenda', p_sessao);
end $$;

drop function public.cat_revenda_pedir(text, text, text, text, text, text, text, uuid[]);
create function public.cat_revenda_pedir(p_token text, p_sessao text, p_nome text, p_whatsapp text, p_pagamento text,
                                         p_entrega text, p_obs text, p_produtos uuid[],
                                         p_endereco text default null, p_acessorios jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public as $function$
declare
  a record;
  l public.cat_lojas;
  v_pedidos uuid[] := array(select distinct x from unnest(p_produtos) x);
  v_ids uuid[];
  v_ocupados uuid[];
  v_pedido uuid;
  v_numero int;
  v_total numeric(12,2);
  v_taxa numeric(12,2) := 0;
  v_ate timestamptz;
  v_nome text := trim(coalesce(p_nome, ''));
  v_zap text := regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g');
  v_end text := nullif(trim(left(coalesce(p_endereco, ''), 300)), '');
  v_acess jsonb := case when jsonb_typeof(p_acessorios) = 'array' then p_acessorios else '[]'::jsonb end;
begin
  select * into a from cat_revenda_acesso(p_token);
  if not found or p_sessao is null or length(p_sessao) not between 16 and 64 then
    return jsonb_build_object('ok', false, 'motivo', 'link');
  end if;
  select * into l from cat_lojas where empresa_id = a.empresa_id;
  if v_nome = '' then v_nome := a.nome; end if;
  if length(v_nome) not between 2 and 80 or v_zap !~ '^[0-9]{10,13}$'
     or p_pagamento is null or p_pagamento not in ('pix','dinheiro','cartao','pix_cartao')
     or p_entrega is null or not (p_entrega = 'Entrega' or p_entrega = any(l.retiradas))
     or (p_entrega = 'Entrega' and coalesce(length(v_end), 0) < 8)
     or coalesce(array_length(v_pedidos, 1), 0) not between 1 and 8
     or jsonb_array_length(v_acess) > 12
     or exists (select 1 from jsonb_array_elements(v_acess) e
                 where jsonb_typeof(e->'qtd') <> 'number' or (e->>'qtd')::numeric not between 1 and 50
                    or not exists (select 1 from cat_acessorios x
                                    where x.id::text = e->>'id' and x.empresa_id = a.empresa_id and x.ativo)) then
    return jsonb_build_object('ok', false, 'motivo', 'dados');
  end if;
  if (select count(*) from cat_pedidos
      where empresa_id = a.empresa_id and sessao = p_sessao and created_at > now() - interval '1 hour') >= 5
     or cat_revenda_pedir_limite(a.empresa_id, v_zap) then
    return jsonb_build_object('ok', false, 'motivo', 'limite');
  end if;

  perform 1 from cat_produtos p
   where p.id = any(v_pedidos) and p.empresa_id = a.empresa_id order by p.id for update;

  select array_agg(p.id) into v_ids from cat_produtos p
   where p.id = any(v_pedidos) and p.empresa_id = a.empresa_id and p.status = 'ativo'
     and exists (select 1 from cat_precos pr where pr.produto_id = p.id and pr.canal = 'revenda');

  select array_agg(x) into v_ocupados from unnest(v_pedidos) x
   where not (x = any(coalesce(v_ids, '{}')))
      or exists (select 1 from cat_reservas r
                 where r.produto_id = x
                   and (r.pedido_id is not null or (r.ate > now() and r.sessao <> p_sessao)));
  if v_ocupados is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ocupado', 'ids', to_jsonb(v_ocupados));
  end if;

  if p_entrega = 'Entrega' then v_taxa := l.taxa_entrega; else v_end := null; end if;

  perform pg_advisory_xact_lock(hashtextextended('cat_pedido:' || a.empresa_id::text, 0));
  select coalesce(max(numero), 0) + 1 into v_numero from cat_pedidos where empresa_id = a.empresa_id;

  insert into cat_pedidos (empresa_id, numero, comprador_nome, comprador_whatsapp, pagamento, entrega, observacao,
                           total, sessao, revendedor_id, endereco, taxa_entrega)
  values (a.empresa_id, v_numero, v_nome, v_zap, p_pagamento, p_entrega,
          nullif(trim(left(coalesce(p_obs, ''), 500)), ''), 0, p_sessao, a.revendedor_id, v_end, v_taxa)
  returning id into v_pedido;

  insert into cat_pedido_itens (empresa_id, pedido_id, produto_id, descricao, preco)
  select a.empresa_id, v_pedido, p.id,
         concat_ws(' · ', p.nome, p.armazenamento, p.detalhe, p.cor,
                   case when p.bateria is not null then p.bateria || '% de bateria' end,
                   case p.condicao when 'cpo' then 'CPO' else p.condicao end),
         case when pr.preco_promocional is not null and (pr.promo_ate is null or pr.promo_ate > now())
              then pr.preco_promocional else pr.preco_vista end
  from cat_produtos p
  join cat_precos pr on pr.produto_id = p.id and pr.canal = 'revenda'
  where p.id = any(v_ids);

  insert into cat_pedido_itens (empresa_id, pedido_id, acessorio_id, descricao, preco, quantidade)
  select a.empresa_id, v_pedido, x.id, x.nome, x.preco, sum((e->>'qtd')::int)
    from jsonb_array_elements(v_acess) e join cat_acessorios x on x.id::text = e->>'id'
   group by x.id, x.nome, x.preco;

  update cat_pedidos
     set total = (select sum(preco * quantidade) from cat_pedido_itens where pedido_id = v_pedido) + v_taxa
   where id = v_pedido
  returning total into v_total;

  v_ate := now() + make_interval(mins => l.segura_minutos);
  insert into cat_reservas (produto_id, empresa_id, sessao, ate, pedido_id)
  select x, a.empresa_id, p_sessao, v_ate, v_pedido from unnest(v_ids) x
  on conflict (produto_id) do update
    set sessao = excluded.sessao, ate = excluded.ate, pedido_id = excluded.pedido_id;

  return jsonb_build_object('ok', true, 'numero', v_numero, 'total', v_total, 'taxa', v_taxa, 'ate', v_ate);
end $function$;
revoke all on function public.cat_revenda_pedir(text, text, text, text, text, text, text, uuid[], text, jsonb) from public;
grant execute on function public.cat_revenda_pedir(text, text, text, text, text, text, text, uuid[], text, jsonb) to anon, authenticated;

-- 5. Ajustar a taxa de entrega de um pedido esperando
create or replace function public.cat_pedido_taxa(p_pedido uuid, p_taxa numeric)
returns numeric language plpgsql security definer set search_path = public as $$
declare
  ped cat_pedidos;
  v_total numeric(12,2);
begin
  select * into ped from cat_pedidos where id = p_pedido for update;
  if not found or not cat_membro(ped.empresa_id) then raise exception 'Pedido não encontrado'; end if;
  if ped.status <> 'novo' then raise exception 'Este pedido já foi resolvido'; end if;
  if ped.entrega <> 'Entrega' then raise exception 'Este pedido é retirada, não tem entrega'; end if;
  if p_taxa is null or p_taxa < 0 or p_taxa > 10000 then raise exception 'Taxa inválida'; end if;
  update cat_pedidos
     set taxa_entrega = p_taxa,
         total = (select coalesce(sum(preco * quantidade), 0) from cat_pedido_itens where pedido_id = p_pedido) + p_taxa
   where id = p_pedido returning total into v_total;
  return v_total;
end $$;
revoke all on function public.cat_pedido_taxa(uuid, numeric) from public, anon;
grant execute on function public.cat_pedido_taxa(uuid, numeric) to authenticated;

-- 6. Confirmar: acessório não conta como aparelho; cria o pedido no módulo de entregas do CLS Control.
create or replace function public.cat_pedido_resolver(p_pedido uuid, p_acao text)
returns text language plpgsql security definer set search_path = public as $function$
declare
  ped cat_pedidos;
  v_conflito text;
  v_cls uuid;
begin
  select * into ped from cat_pedidos where id = p_pedido for update;
  if not found or not cat_membro(ped.empresa_id) then
    raise exception 'Pedido não encontrado';
  end if;
  if ped.status <> 'novo' then
    raise exception 'Este pedido já foi resolvido';
  end if;

  if p_acao = 'confirmar' then
    select string_agg(i.descricao, '; ') into v_conflito
    from cat_pedido_itens i
    left join cat_produtos p on p.id = i.produto_id
    where i.pedido_id = p_pedido and i.acessorio_id is null and (p.id is null or p.status <> 'ativo');
    if v_conflito is not null then
      raise exception 'Não está mais disponível: %', v_conflito;
    end if;

    update cat_produtos set status = 'vendido'
     where id in (select produto_id from cat_pedido_itens where pedido_id = p_pedido and produto_id is not null);
    delete from cat_reservas
     where produto_id in (select produto_id from cat_pedido_itens where pedido_id = p_pedido and produto_id is not null);

    insert into pedidos (empresa_id, codigo, cliente_nome, cliente_tel, status, tipo_entrega, endereco, itens, total,
                         forma_pagamento, pag_entrega, valor_receber, vendedor_nome, obs, created_by)
    select ped.empresa_id, 'REV' || ped.numero, ped.comprador_nome, ped.comprador_whatsapp, 'pedido_feito',
           case when ped.entrega = 'Entrega' then 'entrega' else 'retirada' end,
           ped.endereco,
           (select string_agg(case when quantidade > 1 then quantidade || '× ' else '' end || descricao, E'\n' order by acessorio_id nulls first, descricao)
              from cat_pedido_itens where pedido_id = p_pedido),
           ped.total,
           case ped.pagamento when 'pix' then 'PIX' when 'dinheiro' then 'Dinheiro' when 'cartao' then 'Crédito' else 'PIX + Crédito' end,
           case ped.pagamento when 'dinheiro' then 'dinheiro' when 'cartao' then 'cartao' else 'pago' end,
           case when ped.pagamento in ('dinheiro', 'cartao') then ped.total else 0 end,
           (select nome from usuarios where id = auth.uid()),
           concat_ws(' · ', 'Revenda #' || ped.numero || ' (Smart Catalog)',
                     case when ped.entrega <> 'Entrega' then 'Retirada: ' || ped.entrega end,
                     case when ped.taxa_entrega > 0 then 'Entrega ' || cat_brl(ped.taxa_entrega) end,
                     ped.observacao),
           auth.uid()
    returning id into v_cls;

    update cat_pedidos set status = 'confirmado', atendido_por = auth.uid(), atendido_em = now(), pedido_cls_id = v_cls
     where id = p_pedido;
  elsif p_acao = 'cancelar' then
    delete from cat_reservas where pedido_id = p_pedido;
    update cat_pedidos set status = 'cancelado', atendido_por = auth.uid(), atendido_em = now()
     where id = p_pedido;
  else
    raise exception 'Ação inválida';
  end if;
  return p_acao;
end $function$;

-- 7. Tarefa no CLS Control mostra acessórios, endereço e taxa
create or replace function public.cat_pedido_vira_tarefa() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l public.cat_lojas;
  d public.cat_pedidos;
  v_itens text;
begin
  select * into d from cat_pedidos where id = new.id;
  if not found then return null; end if;
  select * into l from cat_lojas where empresa_id = d.empresa_id;
  select string_agg('• ' || case when quantidade > 1 then quantidade || '× ' else '' end || descricao || ' · ' || cat_brl(preco * quantidade),
                    E'\n' order by acessorio_id nulls first, descricao) into v_itens
    from cat_pedido_itens where pedido_id = d.id;
  insert into tarefas (empresa_id, titulo, data, tipo, responsavel, mensagem)
  values (d.empresa_id,
          '🛒 Pedido de revenda #' || d.numero || ' · ' || d.comprador_nome || ' · ' || cat_brl(d.total),
          (now() at time zone 'America/Sao_Paulo')::date,
          'revenda',
          l.responsavel_revenda,
          coalesce(v_itens, '') ||
          case when d.entrega = 'Entrega' then E'\nEntrega: ' || coalesce(d.endereco, '') || ' · ' || cat_brl(d.taxa_entrega)
               else E'\nRetirada: ' || d.entrega end ||
          E'\nPagamento: ' || case d.pagamento when 'pix' then 'Pix' when 'dinheiro' then 'Dinheiro' when 'cartao' then 'Cartão' else 'Pix + cartão' end ||
          E'\nWhatsApp: ' || d.comprador_whatsapp ||
          coalesce(E'\nObs.: ' || d.observacao, '') ||
          E'\nConfirme ou cancele no Smart Catalog > Pedidos.');
  return null;
end $$;
revoke all on function public.cat_pedido_vira_tarefa() from public, anon, authenticated;
