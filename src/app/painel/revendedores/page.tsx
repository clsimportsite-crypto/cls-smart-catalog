import type { Metadata } from "next";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { carregarSessao } from "@/lib/loja";
import { ListaRevendedores } from "./lista";

export const metadata: Metadata = { title: "Revendedores" };

export default async function PaginaRevendedores() {
  const sessao = await carregarSessao();
  const loja = sessao.atual!;
  const supabase = await createClient();
  const [{ data: parceiros, error }, { data: links }] = await Promise.all([
    supabase.from("parceiros").select("id, nome, telefone").eq("empresa_id", loja.empresaId).eq("tipo", "revenda").order("nome"),
    supabase.from("cat_revendedores").select("parceiro_id, token, ativo").eq("empresa_id", loja.empresaId),
  ]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const base = `${host.startsWith("localhost") ? "http" : "https"}://${host}/revenda/`;

  const linhas = (parceiros ?? []).map((p) => {
    const l = links?.find((x) => x.parceiro_id === p.id);
    return { id: p.id, nome: p.nome, telefone: p.telefone ?? "", link: l ? base + l.token : null, ativo: l?.ativo ?? false };
  });

  return (
    <div>
      <h1 className="font-display text-[clamp(2rem,4.4vw,3rem)] font-semibold tracking-[-0.03em]">Revendedores</h1>
      <p className="mt-2 max-w-[62ch] text-[16px] text-grafite">
        Os revendedores do cadastro do CLS Control. Cada um recebe o próprio link da vitrine; quem não está aqui não entra. Para incluir alguém, cadastre como revenda no CLS Control.
      </p>
      {error ? (
        <p role="alert" className="mt-8 rounded-campo bg-alerta-claro px-4 py-3 text-[15px] text-[#a3380a]">
          Não deu para ler o cadastro de revendedores. Recarregue a página.
        </p>
      ) : (
        <ListaRevendedores linhas={linhas} loja={loja.nome} podeMudar={loja.papel !== "editor"} />
      )}
    </div>
  );
}
