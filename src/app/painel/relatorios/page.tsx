import type { Metadata } from "next";
import Link from "next/link";
import { clsx } from "clsx";
import { createClient } from "@/lib/supabase/server";
import { carregarSessao } from "@/lib/loja";
import { brl } from "@/lib/aparelho";

export const metadata: Metadata = { title: "Relatórios" };

type Relatorio = {
  visitas: number;
  seguraram: number;
  segurados: number;
  pedidos: number;
  confirmados: number;
  cancelados: number;
  faturado: number;
  mais_segurados: { modelo: string; vezes: number }[];
  mais_vendidos: { modelo: string; vezes: number; valor: number }[];
  compradores: { nome: string; whatsapp: string; pedidos: number; valor: number }[];
  por_dia: { dia: string; visitas: number; pedidos: number }[];
};

const PERIODOS = [7, 30, 90];

function Lista({ titulo, vazio, itens }: { titulo: string; vazio: string; itens: { chave: string; esq: string; dir: string }[] }) {
  return (
    <section>
      <h2 className="font-display text-[19px] font-semibold tracking-tight">{titulo}</h2>
      {itens.length ? (
        <ol className="mt-3">
          {itens.map((i) => (
            <li key={i.chave} className="flex justify-between gap-4 border-b border-linha/80 py-2.5 text-[15px] last:border-0">
              <span>{i.esq}</span>
              <span className="shrink-0 tabular-nums text-grafite">{i.dir}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-3 text-[15px] text-grafite">{vazio}</p>
      )}
    </section>
  );
}

export default async function PaginaRelatorios({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  const sessao = await carregarSessao();
  const loja = sessao.atual!;
  const dias = PERIODOS.includes(Number((await searchParams).dias)) ? Number((await searchParams).dias) : 30;

  if (loja.papel === "editor") {
    return (
      <div>
        <h1 className="font-display text-[clamp(2rem,4.4vw,3rem)] font-semibold tracking-[-0.03em]">Relatórios</h1>
        <p className="mt-8 rounded-campo bg-alerta-claro px-4 py-3 text-[15px] text-[#a3380a]">Os números da revenda ficam com o dono e o gerente.</p>
      </div>
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cat_relatorio_revenda", { p_empresa: loja.empresaId, p_dias: dias });
  const r = data as unknown as Relatorio | null;

  const funil = r
    ? [
        { nome: "Abriram a vitrine", valor: r.visitas },
        { nome: "Seguraram algum aparelho", valor: r.seguraram },
        { nome: "Mandaram pedido", valor: r.pedidos },
        { nome: "Pedidos confirmados", valor: r.confirmados },
      ]
    : [];
  const topo = Math.max(1, ...funil.map((f) => f.valor));
  const maxDia = Math.max(1, ...(r?.por_dia ?? []).map((d) => d.visitas));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[clamp(2rem,4.4vw,3rem)] font-semibold tracking-[-0.03em]">Relatórios</h1>
          <p className="mt-2 max-w-[62ch] text-[16px] text-grafite">Como a vitrine de revenda está indo: quem abre, quem segura, quem compra.</p>
        </div>
        <nav aria-label="Período" className="flex rounded-campo bg-titanio p-1">
          {PERIODOS.map((p) => (
            <Link
              key={p}
              href={`/painel/relatorios?dias=${p}`}
              aria-current={p === dias ? "page" : undefined}
              className={clsx("rounded-[10px] px-3.5 py-2 text-[14.5px] font-medium", p === dias ? "bg-branco text-tinta shadow-sm" : "text-grafite")}
            >
              {p} dias
            </Link>
          ))}
        </nav>
      </div>

      {error || !r ? (
        <p role="alert" className="mt-8 rounded-campo bg-alerta-claro px-4 py-3 text-[15px] text-[#a3380a]">
          Não deu para carregar os números. Recarregue a página.
        </p>
      ) : (
        <>
          <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-8 border-y border-linha py-8 lg:grid-cols-4">
            {[
              { rotulo: "Vendido pela vitrine", valor: brl(Number(r.faturado)) },
              { rotulo: "Pedidos confirmados", valor: String(r.confirmados) },
              { rotulo: "Valor médio por pedido", valor: r.confirmados ? brl(Math.round(Number(r.faturado) / r.confirmados)) : "—" },
              { rotulo: "Pedidos cancelados", valor: String(r.cancelados) },
            ].map((n) => (
              <div key={n.rotulo}>
                <dt className="text-[14px] text-grafite">{n.rotulo}</dt>
                <dd className="mt-1 font-display text-[clamp(1.6rem,3vw,2.3rem)] font-semibold leading-none tracking-[-0.03em] tabular-nums">{n.valor}</dd>
              </div>
            ))}
          </dl>

          <section className="mt-10">
            <h2 className="font-display text-[19px] font-semibold tracking-tight">Do link ao pedido</h2>
            <ul className="mt-4 space-y-3">
              {funil.map((f, i) => (
                <li key={f.nome} className="grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-3 text-[15px]">
                  <span>{f.nome}</span>
                  <span className="h-3 rounded-full bg-titanio">
                    <span className="block h-3 rounded-full bg-ultramar" style={{ width: `${(f.valor / topo) * 100}%`, opacity: 1 - i * 0.17 }} />
                  </span>
                  <span className="w-20 text-right tabular-nums">
                    {f.valor}
                    {i > 0 && funil[0].valor > 0 && <span className="text-[13px] text-grafite"> · {Math.round((f.valor / funil[0].valor) * 100)}%</span>}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[13.5px] text-grafite">
              Cada navegador conta uma vez. As visitas começaram a ser contadas em 05/12; antes disso aparecem zeradas.
            </p>
          </section>

          {r.por_dia.length > 1 && (
            <section className="mt-10">
              <h2 className="font-display text-[19px] font-semibold tracking-tight">Visitas por dia</h2>
              <div className="mt-4 flex h-32 items-end gap-1" role="img" aria-label={`Visitas por dia nos últimos ${dias} dias`}>
                {r.por_dia.map((d) => (
                  <div key={d.dia} className="flex h-full flex-1 flex-col items-center justify-end" title={`${d.dia.split("-").reverse().slice(0, 2).join("/")}: ${d.visitas} visitas, ${d.pedidos} pedidos`}>
                    <span className={clsx("w-full rounded-t", d.pedidos ? "bg-ok" : "bg-ultramar/70")} style={{ height: `${Math.max(4, (d.visitas / maxDia) * 100)}%` }} />
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[13.5px] text-grafite">Em verde, dias com pedido.</p>
            </section>
          )}

          <div className="mt-12 grid gap-10 lg:grid-cols-3">
            <Lista
              titulo="Mais vendidos"
              vazio="Nenhum pedido confirmado no período."
              itens={r.mais_vendidos.map((m) => ({ chave: m.modelo, esq: m.modelo, dir: `${m.vezes}× · ${brl(Number(m.valor))}` }))}
            />
            <Lista
              titulo="Mais segurados"
              vazio="Ninguém segurou aparelho no período."
              itens={r.mais_segurados.map((m) => ({ chave: m.modelo, esq: m.modelo, dir: `${m.vezes}×` }))}
            />
            <Lista
              titulo="Revendedores que mais compram"
              vazio="Ainda sem compras confirmadas."
              itens={r.compradores.map((c) => ({ chave: c.whatsapp, esq: c.nome, dir: `${c.pedidos} · ${brl(Number(c.valor))}` }))}
            />
          </div>
        </>
      )}
    </div>
  );
}
