-- Fase 1: aplica a lista colada em uma transação só.
-- A comparação é feita no app (src/lib/importar.ts); aqui só grava, com as permissões de quem chamou (RLS vale).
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
    update cat_produtos set status = 'ativo'
     where id = (v_item->>'id')::uuid and empresa_id = p_empresa and status = 'indisponivel';
    insert into cat_precos (empresa_id, produto_id, canal, preco_vista, origem)
    values (p_empresa, (v_item->>'id')::uuid, 'revenda', (v_item->>'preco')::numeric, 'manual')
    on conflict (produto_id, canal) do update set preco_vista = excluded.preco_vista, origem = 'manual';
    v_mudados := v_mudados + 1;
  end loop;

  -- some da vitrine só o que segue ativo e ninguém está segurando nem pedindo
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
