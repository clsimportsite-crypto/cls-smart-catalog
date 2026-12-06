import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { carregarSessao } from "@/lib/loja";
import { Importador } from "./importador";

export const metadata: Metadata = { title: "Importar lista" };

const quando = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function PaginaImportar() {
  const sessao = await carregarSessao();
  const loja = sessao.atual!;
  const gestor = loja.papel !== "editor";
  const supabase = await createClient();
  const { data: historico } = gestor
    ? await supabase
        .from("cat_importacoes")
        .select("id, created_at, total_itens, texto_original")
        .eq("empresa_id", loja.empresaId)
        .order("created_at", { ascending: false })
        .limit(8)
    : { data: [] };

  return (
    <div>
      <h1 className="font-display text-[clamp(2rem,4.4vw,3rem)] font-semibold tracking-[-0.03em]">Importar lista</h1>
      <p className="mt-2 max-w-[62ch] text-[16px] text-grafite">
        Cole a lista do jeito que vai para o WhatsApp. Antes de mudar qualquer coisa, você vê o que entra, o que muda de preço e o que sai da vitrine.
      </p>

      {gestor ? (
        <Importador ultima={historico?.[0]?.texto_original ?? ""} />
      ) : (
        <p className="mt-8 rounded-campo bg-alerta-claro px-4 py-3 text-[15px] text-[#a3380a]">
          Só o dono e o gerente importam a lista, porque ela muda os preços. Peça a liberação para quem cuida do painel.
        </p>
      )}

      {Boolean(historico?.length) && (
        <section className="mt-12">
          <h2 className="font-display text-[20px] font-semibold tracking-tight">Últimas listas</h2>
          <ul className="mt-3">
            {historico!.map((h) => (
              <li key={h.id} className="flex justify-between gap-4 border-b border-linha/80 py-3 text-[15px] last:border-0">
                <span>{quando.format(new Date(h.created_at))}</span>
                <span className="text-grafite">{h.total_itens} aparelhos mexidos</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
