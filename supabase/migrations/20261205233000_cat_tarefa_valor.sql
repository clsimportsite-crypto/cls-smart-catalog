-- O total do pedido é gravado depois do insert: a tarefa relê o pedido. Valor no jeito brasileiro.
create or replace function public.cat_brl(v numeric) returns text
language sql immutable set search_path = public as $$
  select 'R$ ' || translate(to_char(v, case when v = trunc(v) then 'FM999G999G990' else 'FM999G999G990D00' end), ',.', '.,')
$$;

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
  select string_agg('• ' || descricao || ' · ' || cat_brl(preco), E'\n') into v_itens
    from cat_pedido_itens where pedido_id = d.id;
  insert into tarefas (empresa_id, titulo, data, tipo, responsavel, mensagem)
  values (d.empresa_id,
          '🛒 Pedido de revenda #' || d.numero || ' · ' || d.comprador_nome || ' · ' || cat_brl(d.total),
          (now() at time zone 'America/Sao_Paulo')::date,
          'revenda',
          l.responsavel_revenda,
          coalesce(v_itens, '') || E'\nPagamento: ' || case d.pagamento when 'pix' then 'Pix' when 'dinheiro' then 'Dinheiro' when 'cartao' then 'Cartão' else 'Pix + cartão' end || ' · ' || d.entrega ||
          E'\nWhatsApp: ' || d.comprador_whatsapp ||
          coalesce(E'\nObs.: ' || d.observacao, '') ||
          E'\nConfirme ou cancele no Smart Catalog > Pedidos.');
  return null;
end $$;
revoke all on function public.cat_pedido_vira_tarefa() from public, anon, authenticated;
