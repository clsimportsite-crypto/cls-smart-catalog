import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { carregarSessao } from "@/lib/loja";
import { ListaAcessorios } from "./lista";

export const metadata: Metadata = { title: "Acessórios" };

export default async function PaginaAcessorios() {
  const sessao = await carregarSessao();
  const loja = sessao.atual!;
  const supabase = await createClient();
  const { data } = await supabase.from("cat_acessorios").select("id, nome, preco, ativo").eq("empresa_id", loja.empresaId).order("ordem").order("nome");
  return (
    <div>
      <h1 className="font-display text-[clamp(2rem,4.4vw,3rem)] font-semibold tracking-[-0.03em]">Acessórios</h1>
      <p className="mt-2 max-w-[62ch] text-[16px] text-grafite">
        Capinha, película, carregador, fone. O revendedor junta no pedido na hora de fechar, com o preço de revenda daqui.
      </p>
      <ListaAcessorios itens={data ?? []} podeMudar={loja.papel !== "editor"} />
    </div>
  );
}
