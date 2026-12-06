"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { carregarSessao } from "@/lib/loja";
import { lerPreco } from "@/lib/aparelho";
import { supabaseEnv } from "@/lib/env";
import { randomBytes } from "node:crypto";
import { lerLista, comparar, type Existente, type Leitura, type Comparacao } from "@/lib/importar";

export type Resposta = { erro?: string; id?: string };

export type DadosProduto = {
  id?: string;
  nome: string;
  categoria_id: string | null;
  armazenamento: string;
  detalhe: string;
  cor: string;
  condicao: string;
  bateria: string;
  preco: string;
  status: string;
};

const CONDICOES = ["lacrado", "seminovo", "usado", "cpo"];
const STATUS = ["ativo", "indisponivel", "vendido", "arquivado"];
const texto = (v: string) => v.trim() || null;


function slugDe(...partes: (string | null)[]) {
  const base = partes
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${base || "aparelho"}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Cria ou edita uma unidade. O preço só muda para dono e gerente (o banco também garante). */
export async function salvarProduto(d: DadosProduto): Promise<Resposta> {
  const sessao = await carregarSessao();
  const loja = sessao.atual;
  if (!loja) return { erro: "Você não está em nenhuma loja." };

  const nome = d.nome.trim();
  if (!nome) return { erro: "Dê um nome ao aparelho." };
  const bateria = d.bateria.trim() ? Number(d.bateria) : null;
  if (bateria != null && (!Number.isInteger(bateria) || bateria < 1 || bateria > 100)) return { erro: "A bateria vai de 1 a 100." };
  const preco = d.preco.trim() ? lerPreco(d.preco) : null;
  if (preco != null && !(preco > 0)) return { erro: "O preço precisa ser maior que zero." };
  if (!STATUS.includes(d.status)) return { erro: "Situação inválida." };

  const supabase = await createClient();
  const campos = {
    nome,
    categoria_id: d.categoria_id || null,
    armazenamento: texto(d.armazenamento),
    detalhe: texto(d.detalhe),
    cor: texto(d.cor),
    condicao: CONDICOES.includes(d.condicao) ? d.condicao : null,
    bateria,
    status: d.status,
  };

  let id = d.id;
  if (id) {
    const { error } = await supabase.from("cat_produtos").update(campos).eq("id", id).eq("empresa_id", loja.empresaId);
    if (error) return { erro: "Não deu para salvar. Tente de novo." };
  } else {
    const { data, error } = await supabase
      .from("cat_produtos")
      .insert({ ...campos, empresa_id: loja.empresaId, slug: slugDe(nome, campos.armazenamento, campos.cor) })
      .select("id")
      .single();
    if (error || !data) return { erro: "Não deu para criar o aparelho. Tente de novo." };
    id = data.id;
  }

  if (preco != null && loja.papel !== "editor") {
    const { error } = await supabase
      .from("cat_precos")
      .upsert({ empresa_id: loja.empresaId, produto_id: id, canal: "revenda", preco_vista: preco, origem: "manual" }, { onConflict: "produto_id,canal" });
    if (error) return { erro: "O aparelho foi salvo, mas o preço não. Confira o valor.", id };
  }

  revalidatePath("/painel", "layout");
  return { id };
}

/** Põe ou tira a foto. Com "iguais", vale para todas as unidades do mesmo modelo, memória e cor. Apaga do armazenamento a foto que ninguém mais usa. */
export async function definirFoto(id: string, url: string | null, iguais = false): Promise<Resposta> {
  const sessao = await carregarSessao();
  if (!sessao.atual) return { erro: "Você não está em nenhuma loja." };
  const eid = sessao.atual.empresaId;
  // só foto enviada para a pasta da própria loja no armazenamento do catálogo
  if (url && !url.startsWith(`${new URL(supabaseEnv().url).origin}/storage/v1/object/public/cat-fotos/${eid}/`)) return { erro: "Foto inválida. Envie de novo." };
  const supabase = await createClient();
  const { data: base } = await supabase.from("cat_produtos").select("nome, armazenamento, cor").eq("id", id).eq("empresa_id", eid).single();
  if (!base) return { erro: "Aparelho não encontrado." };

  let alvo = supabase.from("cat_produtos").select("id, foto_url").eq("empresa_id", eid);
  alvo = iguais
    ? alvo.eq("nome", base.nome).neq("status", "arquivado").filter("armazenamento", base.armazenamento ? "eq" : "is", base.armazenamento ?? null).filter("cor", base.cor ? "eq" : "is", base.cor ?? null)
    : alvo.eq("id", id);
  const { data: linhas } = await alvo;
  const ids = (linhas ?? []).map((l) => l.id);
  const { error } = await supabase.from("cat_produtos").update({ foto_url: url }).in("id", ids.length ? ids : [id]);
  if (error) return { erro: "Não deu para salvar a foto." };

  const antigas = [...new Set((linhas ?? []).map((l) => l.foto_url).filter((f): f is string => Boolean(f) && f !== url))];
  for (const f of antigas) {
    const { count } = await supabase.from("cat_produtos").select("id", { count: "exact", head: true }).eq("foto_url", f);
    const caminho = f.split("/cat-fotos/")[1];
    if (!count && caminho) await supabase.storage.from("cat-fotos").remove([decodeURIComponent(caminho)]);
  }
  revalidatePath("/painel/produtos");
  return { id };
}

export async function resolverPedido(id: string, acao: "confirmar" | "cancelar"): Promise<Resposta> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cat_pedido_resolver", { p_pedido: id, p_acao: acao });
  if (error) return { erro: error.message.includes("disponível") || error.message.includes("resolvido") ? error.message : "Não deu para atualizar o pedido." };
  revalidatePath("/painel", "layout");
  return { id };
}

export async function salvarVitrine(d: { whatsapp: string; minutos: string; retiradas: string; responsavel: string; taxa: string }): Promise<Resposta> {
  const sessao = await carregarSessao();
  if (!sessao.atual) return { erro: "Você não está em nenhuma loja." };
  const whatsapp = d.whatsapp.replace(/\D/g, "");
  if (whatsapp && (whatsapp.length < 10 || whatsapp.length > 13)) return { erro: "O WhatsApp precisa ter DDD (10 a 13 dígitos)." };
  const minutos = Number(d.minutos);
  if (!Number.isInteger(minutos) || minutos < 1 || minutos > 240) return { erro: "O tempo de segurar vai de 1 a 240 minutos." };
  const taxa = lerPreco(d.taxa || "0");
  if (!(taxa >= 0) || taxa > 10000) return { erro: "A taxa de entrega precisa ser um valor em reais." };
  const retiradas = d.retiradas
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("cat_lojas")
    .update({ whatsapp: whatsapp || null, segura_minutos: minutos, retiradas, responsavel_revenda: d.responsavel.trim().slice(0, 60) || null, taxa_entrega: taxa }, { count: "exact" })
    .eq("empresa_id", sessao.atual.empresaId);
  if (error || !count) return { erro: "Só o dono e o gerente mudam a vitrine." };
  revalidatePath("/painel/vitrine");
  return {};
}

// ---------------------------------------------------------------------------
// Fase 1: importar a lista colada
// ---------------------------------------------------------------------------

async function compararComCatalogo(texto: string) {
  const sessao = await carregarSessao();
  const loja = sessao.atual;
  if (!loja) throw new Error("Você não está em nenhuma loja.");
  const supabase = await createClient();
  const eid = loja.empresaId;
  const [{ data: produtos, error }, { data: precos }, { data: reservas }] = await Promise.all([
    supabase
      .from("cat_produtos")
      .select("id, nome, armazenamento, detalhe, condicao, cor, bateria, status")
      .eq("empresa_id", eid)
      .in("status", ["ativo", "indisponivel"]),
    supabase.from("cat_precos").select("produto_id, preco_vista").eq("empresa_id", eid).eq("canal", "revenda"),
    supabase.from("cat_reservas").select("produto_id, ate, pedido_id").eq("empresa_id", eid),
  ]);
  if (error) throw new Error("Não deu para ler o catálogo. Tente de novo.");
  const agora = Date.now();
  const existentes: Existente[] = (produtos ?? []).map((p) => ({
    ...p,
    preco: precos?.find((x) => x.produto_id === p.id)?.preco_vista ?? null,
    travado: Boolean(reservas?.some((r) => r.produto_id === p.id && (r.pedido_id || new Date(r.ate).getTime() > agora))),
  }));
  const leitura = lerLista(texto);
  return { loja, supabase, leitura, comparacao: comparar(leitura.unidades, existentes) };
}

export type Previa = { erro?: string; leitura?: Leitura; comparacao?: Comparacao };

export async function previaImportacao(texto: string): Promise<Previa> {
  if (texto.length > 50_000) return { erro: "A lista está grande demais. Cole até 50 mil caracteres." };
  try {
    const { leitura, comparacao } = await compararComCatalogo(texto);
    return { leitura, comparacao };
  } catch (e) {
    return { erro: (e as Error).message };
  }
}

export type Aplicado = { erro?: string; criados?: number; mudados?: number; saidos?: number };

/** Lê e compara de novo no servidor (o catálogo pode ter mudado desde a prévia) e grava tudo de uma vez. */
export async function aplicarImportacao(texto: string, tirarAusentes: boolean): Promise<Aplicado> {
  if (texto.length > 50_000) return { erro: "A lista está grande demais." };
  try {
    const { loja, supabase, comparacao: c } = await compararComCatalogo(texto);
    if (loja.papel === "editor") return { erro: "Só o dono e o gerente importam a lista." };
    const ops = {
      criar: c.novos.map(({ num: _n, linha: _l, ...u }) => u),
      mudar: c.mudam.map((m) => ({ id: m.existente.id, preco: m.lida.preco })),
      sair: tirarAusentes ? c.saem.map((e) => e.id) : [],
    };
    const { data, error } = await supabase.rpc("cat_importar_aplicar", { p_empresa: loja.empresaId, p_texto: texto, p_ops: ops });
    if (error) return { erro: error.message.includes("gerente") ? error.message : "Não deu para aplicar a lista. Nada foi mudado." };
    revalidatePath("/painel", "layout");
    return data as Aplicado;
  } catch (e) {
    return { erro: (e as Error).message };
  }
}

/** Fase 2: grava vários preços de uma vez. */
export async function salvarPrecos(itens: { id: string; preco: string }[]): Promise<Resposta & { salvos?: number }> {
  const sessao = await carregarSessao();
  const loja = sessao.atual;
  if (!loja) return { erro: "Você não está em nenhuma loja." };
  if (loja.papel === "editor") return { erro: "Só o dono e o gerente mudam preço." };
  const linhas = itens.map((i) => ({ id: i.id, preco: lerPreco(i.preco) }));
  if (!linhas.length) return { salvos: 0 };
  if (linhas.some((l) => !(l.preco > 0) || l.preco > 1_000_000)) return { erro: "Tem preço vazio ou inválido. Confira os campos em vermelho." };
  const supabase = await createClient();
  const { error } = await supabase.from("cat_precos").upsert(
    linhas.map((l) => ({ empresa_id: loja.empresaId, produto_id: l.id, canal: "revenda", preco_vista: l.preco, origem: "manual" })),
    { onConflict: "produto_id,canal" },
  );
  if (error) return { erro: "Não deu para salvar os preços. Nada foi mudado." };
  revalidatePath("/painel", "layout");
  return { salvos: linhas.length };
}

// ---------------------------------------------------------------------------
// Revendedores (link pessoal) e acessórios
// ---------------------------------------------------------------------------

async function gestor() {
  const sessao = await carregarSessao();
  const loja = sessao.atual;
  if (!loja) return { erro: "Você não está em nenhuma loja." } as const;
  if (loja.papel === "editor") return { erro: "Só o dono e o gerente cuidam disso." } as const;
  return { loja, supabase: await createClient() } as const;
}

/** Gera, corta, reativa ou troca o link pessoal de um revendedor do cadastro do CLS Control. */
export async function linkRevendedor(parceiroId: string, acao: "gerar" | "cortar" | "reativar" | "trocar"): Promise<Resposta> {
  const g = await gestor();
  if ("erro" in g) return { erro: g.erro };
  const { loja, supabase } = g;
  const alvo = supabase.from("cat_revendedores");
  const { error } =
    acao === "gerar"
      ? await alvo.insert({ empresa_id: loja.empresaId, parceiro_id: parceiroId })
      : await alvo
          .update(acao === "trocar" ? { token: randomBytes(12).toString("hex"), ativo: true } : { ativo: acao === "reativar" })
          .eq("empresa_id", loja.empresaId)
          .eq("parceiro_id", parceiroId);
  if (error) return { erro: error.message.includes("cadastro") ? error.message : "Não deu para salvar. Recarregue e tente de novo." };
  revalidatePath("/painel/revendedores");
  return {};
}

/** Guarda o WhatsApp do revendedor no cadastro do CLS Control (vale para os dois sistemas). */
export async function telefoneRevendedor(parceiroId: string, telefone: string): Promise<Resposta> {
  const g = await gestor();
  if ("erro" in g) return { erro: g.erro };
  const digitos = telefone.replace(/\D/g, "");
  if (digitos && (digitos.length < 10 || digitos.length > 13)) return { erro: "O WhatsApp precisa ter DDD." };
  const { error, count } = await g.supabase
    .from("parceiros")
    .update({ telefone: digitos || null }, { count: "exact" })
    .eq("id", parceiroId)
    .eq("empresa_id", g.loja.empresaId)
    .eq("tipo", "revenda");
  if (error || !count) return { erro: "Não deu para salvar o WhatsApp." };
  revalidatePath("/painel/revendedores");
  return {};
}

export async function salvarAcessorio(d: { id?: string; nome: string; preco: string; ativo: boolean }): Promise<Resposta> {
  const g = await gestor();
  if ("erro" in g) return { erro: g.erro };
  const nome = d.nome.trim();
  const preco = lerPreco(d.preco);
  if (nome.length < 2 || nome.length > 80) return { erro: "Dê um nome de 2 a 80 letras." };
  if (!(preco > 0) || preco >= 100000) return { erro: "Preço inválido." };
  const linha = { nome, preco, ativo: d.ativo };
  const { error } = d.id
    ? await g.supabase.from("cat_acessorios").update(linha).eq("id", d.id).eq("empresa_id", g.loja.empresaId)
    : await g.supabase.from("cat_acessorios").insert({ ...linha, empresa_id: g.loja.empresaId });
  if (error) return { erro: "Não deu para salvar o acessório." };
  revalidatePath("/painel/acessorios");
  return {};
}

export async function apagarAcessorio(id: string): Promise<Resposta> {
  const g = await gestor();
  if ("erro" in g) return { erro: g.erro };
  const { error } = await g.supabase.from("cat_acessorios").delete().eq("id", id).eq("empresa_id", g.loja.empresaId);
  if (error) return { erro: "Não deu para apagar." };
  revalidatePath("/painel/acessorios");
  return {};
}

export async function taxaPedido(id: string, taxa: string): Promise<Resposta> {
  const sessao = await carregarSessao();
  if (!sessao.atual) return { erro: "Você não está em nenhuma loja." };
  const valor = lerPreco(taxa || "0");
  if (!(valor >= 0) || valor > 10000) return { erro: "Taxa inválida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cat_pedido_taxa", { p_pedido: id, p_taxa: valor });
  if (error) return { erro: error.message.length < 80 ? error.message : "Não deu para mudar a taxa." };
  revalidatePath("/painel/pedidos");
  return {};
}
