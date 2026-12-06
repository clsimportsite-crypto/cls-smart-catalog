import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { carregarSessao } from "@/lib/loja";
import { TabelaPrecos, type Grupo } from "./tabela";

export const metadata: Metadata = { title: "Preços" };

export default async function PaginaPrecos() {
  const sessao = await carregarSessao();
  const loja = sessao.atual!;
  const supabase = await createClient();
  const [{ data: produtos }, { data: precos }] = await Promise.all([
    supabase
      .from("cat_produtos")
      .select("id, nome, armazenamento, detalhe, condicao, cor, bateria")
      .eq("empresa_id", loja.empresaId)
      .eq("status", "ativo")
      .order("nome"),
    supabase.from("cat_precos").select("produto_id, preco_vista").eq("empresa_id", loja.empresaId).eq("canal", "revenda"),
  ]);

  // um preço por modelo: mesmo nome, memória, detalhe e condição
  const grupos = new Map<string, Grupo>();
  for (const p of produtos ?? []) {
    const chave = [p.nome, p.armazenamento, p.detalhe, p.condicao].join("|");
    const g = grupos.get(chave) ?? { chave, nome: p.nome, armazenamento: p.armazenamento, detalhe: p.detalhe, condicao: p.condicao, unidades: [] };
    g.unidades.push({ id: p.id, cor: p.cor, bateria: p.bateria, preco: precos?.find((x) => x.produto_id === p.id)?.preco_vista ?? null });
    grupos.set(chave, g);
  }

  return (
    <div>
      <h1 className="font-display text-[clamp(2rem,4.4vw,3rem)] font-semibold tracking-[-0.03em]">Preços</h1>
      <p className="mt-2 max-w-[62ch] text-[16px] text-grafite">
        Um preço por modelo, valendo para todas as unidades dele na vitrine. Mude quantos quiser e salve uma vez só.
      </p>
      <TabelaPrecos grupos={[...grupos.values()]} podeMudar={loja.papel !== "editor"} />
    </div>
  );
}
