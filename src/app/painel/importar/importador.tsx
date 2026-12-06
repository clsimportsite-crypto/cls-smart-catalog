"use client";

import { useState, useTransition } from "react";
import { clsx } from "clsx";
import { ArrowRight, Check, ClipboardPaste } from "lucide-react";
import { brl, resumo } from "@/lib/aparelho";
import type { Lida, Existente } from "@/lib/importar";
import { previaImportacao, aplicarImportacao, type Previa } from "../catalogo-actions";

const desc = (u: Lida | Existente) => `${u.nome} · ${resumo(u)}`;

function Bloco({ titulo, cor, itens }: { titulo: string; cor: string; itens: { chave: string; texto: string; extra?: string }[] }) {
  if (!itens.length) return null;
  return (
    <section className="rounded-placa bg-branco p-5 ring-1 ring-linha">
      <h3 className="flex items-center gap-2 text-[15.5px] font-semibold">
        <span aria-hidden className={clsx("h-2.5 w-2.5 rounded-full", cor)} />
        {titulo} <span className="font-normal text-grafite">({itens.length})</span>
      </h3>
      <ul className="mt-3 space-y-1.5 text-[14.5px]">
        {itens.map((i) => (
          <li key={i.chave} className="flex justify-between gap-4">
            <span>{i.texto}</span>
            {i.extra && <span className="shrink-0 tabular-nums text-grafite">{i.extra}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Importador({ ultima }: { ultima: string }) {
  const [texto, setTexto] = useState("");
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [tirar, setTirar] = useState(true);
  const [msg, setMsg] = useState<{ erro?: boolean; texto: string } | null>(null);
  const [ocupado, iniciar] = useTransition();
  const c = previa?.comparacao;

  function verPrevia() {
    setMsg(null);
    iniciar(async () => {
      const r = await previaImportacao(texto);
      setPrevia(r);
      if (r.erro) setMsg({ erro: true, texto: r.erro });
    });
  }

  function aplicar() {
    iniciar(async () => {
      const r = await aplicarImportacao(texto, tirar);
      if (r.erro) return setMsg({ erro: true, texto: r.erro });
      setMsg({ texto: `Pronto. ${r.criados} entraram, ${r.mudados} mudaram e ${r.saidos} saíram da vitrine.` });
      setPrevia(null);
      setTexto("");
    });
  }

  const nadaMuda = c && !c.novos.length && !c.mudam.length && !(tirar && c.saem.length);

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.1fr]">
      <div>
        <label htmlFor="lista" className="text-[13.5px] font-medium text-grafite">
          Lista de hoje
        </label>
        <textarea
          id="lista"
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setPrevia(null);
          }}
          rows={12}
          placeholder={"*LACRADO APPLE*\n13 Pro de 256GB Grafite - 3.300\n\n*SWAP APPLE*\n15 de 128GB Black 90% / Azul 100% - 2.800"}
          className="mt-1.5 w-full rounded-campo border border-linha bg-branco p-3.5 font-mono text-[14px] leading-relaxed text-tinta"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={verPrevia}
            disabled={!texto.trim() || ocupado}
            className="flex h-12 items-center gap-2 rounded-campo bg-ultramar px-5 text-[15.5px] font-semibold text-white disabled:opacity-50"
          >
            Ver o que muda <ArrowRight size={17} aria-hidden />
          </button>
          {ultima && !texto && (
            <button
              type="button"
              onClick={() => setTexto(ultima)}
              className="flex h-12 items-center gap-2 rounded-campo border border-linha bg-branco px-4 text-[15px] font-semibold"
            >
              <ClipboardPaste size={17} aria-hidden /> Usar a última lista
            </button>
          )}
        </div>
        {msg && (
          <p role={msg.erro ? "alert" : "status"} className={clsx("mt-4 rounded-campo px-4 py-3 text-[15px]", msg.erro ? "bg-alerta-claro text-[#a3380a]" : "bg-ok-claro text-ok")}>
            {msg.texto}
          </p>
        )}
      </div>

      <div className="grid content-start gap-4" aria-live="polite">
        {!c && <p className="rounded-placa bg-vidro p-6 text-[15px] text-grafite ring-1 ring-linha">A prévia aparece aqui. Nada muda até você apertar Aplicar.</p>}
        {c && previa?.leitura && (
          <>
            <p className="text-[15px] text-grafite">
              Li <strong className="text-tinta">{previa.leitura.unidades.length} aparelhos</strong> na lista.
            </p>
            <Bloco titulo="Entram na vitrine" cor="bg-ok" itens={c.novos.map((u, i) => ({ chave: `n${i}`, texto: desc(u), extra: brl(u.preco) }))} />
            <Bloco
              titulo="Mudam"
              cor="bg-ultramar"
              itens={c.mudam.map((m) => ({
                chave: m.existente.id,
                texto: desc(m.lida) + (m.volta ? " · volta para a vitrine" : ""),
                extra: m.preco ? `${m.existente.preco != null ? brl(m.existente.preco) : "sem preço"} → ${brl(m.lida.preco)}` : undefined,
              }))}
            />
            <Bloco titulo={tirar ? "Saem da vitrine" : "Não estão na lista (ficam)"} cor="bg-alerta" itens={c.saem.map((e) => ({ chave: e.id, texto: desc(e) }))} />
            <Bloco titulo="Não estão na lista, mas alguém está segurando ou pediu (ficam)" cor="bg-nevoa" itens={c.travados.map((e) => ({ chave: e.id, texto: desc(e) }))} />
            <Bloco titulo="Não entendi estas linhas (ficam de fora)" cor="bg-alerta" itens={previa.leitura.naoEntendi.map((l) => ({ chave: `x${l.num}`, texto: `Linha ${l.num}: ${l.linha}` }))} />
            {Boolean(c.iguais.length) && <p className="text-[14.5px] text-grafite">{c.iguais.length} aparelhos já estão iguais na vitrine.</p>}

            {Boolean(c.saem.length) && (
              <label className="flex items-center gap-3 text-[15px]">
                <input type="checkbox" checked={tirar} onChange={(e) => setTirar(e.target.checked)} className="h-5 w-5 accent-ultramar" />
                Tirar da vitrine o que não está na lista
              </label>
            )}
            {tirar && c.saem.length > c.iguais.length + c.mudam.length && (
              <p role="alert" className="rounded-campo bg-alerta-claro px-4 py-3 text-[14.5px] text-[#a3380a]">
                Mais da metade da vitrine vai sair. Se você colou só um pedaço da lista, desmarque a opção acima.
              </p>
            )}
            <button
              type="button"
              onClick={aplicar}
              disabled={ocupado || nadaMuda}
              className="flex h-12 items-center justify-center gap-2 rounded-campo bg-tinta px-5 text-[15.5px] font-semibold text-white disabled:opacity-50"
            >
              <Check size={17} aria-hidden /> {nadaMuda ? "Nada para mudar" : "Aplicar na vitrine"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
