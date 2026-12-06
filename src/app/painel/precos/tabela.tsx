"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { clsx } from "clsx";
import { lerPreco, NOME_CONDICAO } from "@/lib/aparelho";
import { salvarPrecos } from "../catalogo-actions";

export type Grupo = {
  chave: string;
  nome: string;
  armazenamento: string | null;
  detalhe: string | null;
  condicao: string | null;
  unidades: { id: string; cor: string | null; bateria: number | null; preco: number | null }[];
};

const paraCampo = (v: number | null) => (v == null ? "" : v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }));
const ler = lerPreco;
const campo = "h-11 w-32 rounded-campo border bg-branco px-3 text-right text-[15.5px] tabular-nums text-tinta disabled:bg-titanio";

export function TabelaPrecos({ grupos, podeMudar }: { grupos: Grupo[]; podeMudar: boolean }) {
  const router = useRouter();
  const original = useMemo(() => Object.fromEntries(grupos.flatMap((g) => g.unidades.map((u) => [u.id, paraCampo(u.preco)]))), [grupos]);
  const [valores, setValores] = useState<Record<string, string>>(original);
  const [ajuste, setAjuste] = useState({ valor: "", alvo: "todos" });
  const [msg, setMsg] = useState<{ erro?: boolean; texto: string } | null>(null);
  const [salvando, iniciar] = useTransition();

  const mudados = Object.keys(valores).filter((id) => valores[id] !== original[id]);
  const mudar = (ids: string[], v: string) => setValores((a) => ({ ...a, ...Object.fromEntries(ids.map((id) => [id, v])) }));

  function aplicarAjuste() {
    const delta = Number(ajuste.valor.replace(/[^\d,.-]/g, "").replace(",", "."));
    if (!delta) return setMsg({ erro: true, texto: "Diga quanto somar (ou tirar, com sinal de menos)." });
    const ids = grupos.filter((g) => ajuste.alvo === "todos" || g.condicao === ajuste.alvo).flatMap((g) => g.unidades.map((u) => u.id));
    setValores((a) => ({ ...a, ...Object.fromEntries(ids.filter((id) => ler(a[id]) > 0).map((id) => [id, paraCampo(Math.max(1, ler(a[id]) + delta))])) }));
    setMsg({ texto: `Ajuste feito em ${ids.length} aparelhos. Confira e salve.` });
  }

  function salvar() {
    iniciar(async () => {
      const r = await salvarPrecos(mudados.map((id) => ({ id, preco: valores[id] })));
      if (r.erro) return setMsg({ erro: true, texto: r.erro });
      setMsg({ texto: `${r.salvos} preços salvos. Já valem na vitrine.` });
      router.refresh();
    });
  }

  if (!grupos.length) return <p className="mt-8 text-[15px] text-grafite">Nenhum aparelho na vitrine agora.</p>;

  return (
    <div className="mt-8">
      {podeMudar ? (
        <div className="flex flex-wrap items-end gap-2 rounded-placa bg-vidro p-4 ring-1 ring-linha">
          <label className="grid gap-1 text-[13.5px] font-medium text-grafite">
            Somar ou tirar (R$)
            <input value={ajuste.valor} onChange={(e) => setAjuste({ ...ajuste, valor: e.target.value })} inputMode="decimal" placeholder="-100" className={clsx(campo, "border-linha")} />
          </label>
          <label className="grid gap-1 text-[13.5px] font-medium text-grafite">
            Em
            <select value={ajuste.alvo} onChange={(e) => setAjuste({ ...ajuste, alvo: e.target.value })} className="h-11 rounded-campo border border-linha bg-branco px-3 text-[15px]">
              <option value="todos">Todos</option>
              <option value="lacrado">Lacrados</option>
              <option value="seminovo">Seminovos</option>
            </select>
          </label>
          <button type="button" onClick={aplicarAjuste} className="h-11 rounded-campo border border-linha bg-branco px-4 text-[15px] font-semibold">
            Ajustar
          </button>
        </div>
      ) : (
        <p className="rounded-campo bg-alerta-claro px-4 py-3 text-[15px] text-[#a3380a]">Só o dono e o gerente mudam preço. Aqui você só confere.</p>
      )}

      <ul className="mt-6">
        {grupos.map((g) => {
          const ids = g.unidades.map((u) => u.id);
          const iguais = new Set(ids.map((id) => valores[id])).size === 1;
          return (
            <li key={g.chave} className="border-b border-linha/80 py-3 last:border-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[15.5px] font-medium">
                    {g.nome} {g.armazenamento}
                    {g.detalhe && <span className="text-grafite"> · {g.detalhe}</span>}
                  </p>
                  <p className="text-[13.5px] text-grafite">
                    {g.condicao ? NOME_CONDICAO[g.condicao] : "Sem condição"} · {g.unidades.length} {g.unidades.length > 1 ? "unidades" : "unidade"}
                  </p>
                </div>
                {iguais && (
                  <input
                    aria-label={`Preço de ${g.nome} ${g.armazenamento ?? ""}`}
                    value={valores[ids[0]]}
                    onChange={(e) => mudar(ids, e.target.value)}
                    inputMode="decimal"
                    disabled={!podeMudar}
                    className={clsx(campo, ids.some((id) => valores[id] !== original[id]) ? "border-ultramar" : "border-linha", valores[ids[0]] && !(ler(valores[ids[0]]) > 0) && "border-alerta")}
                  />
                )}
              </div>
              {!iguais && (
                <ul className="mt-2 space-y-2 pl-4">
                  {g.unidades.map((u) => (
                    <li key={u.id} className="flex items-center justify-between gap-3 text-[14.5px]">
                      <span className="text-grafite">
                        {u.cor ?? "Sem cor"}
                        {u.bateria != null && ` · ${u.bateria}%`}
                      </span>
                      <input
                        aria-label={`Preço de ${g.nome} ${u.cor ?? ""} ${u.bateria ?? ""}`}
                        value={valores[u.id]}
                        onChange={(e) => mudar([u.id], e.target.value)}
                        inputMode="decimal"
                        disabled={!podeMudar}
                        className={clsx(campo, valores[u.id] !== original[u.id] ? "border-ultramar" : "border-linha")}
                      />
                    </li>
                  ))}
                  {podeMudar && (
                    <li>
                      <button type="button" onClick={() => mudar(ids, valores[ids[0]])} className="text-[14px] font-medium text-ultramar">
                        Usar o primeiro preço em todas
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {podeMudar && (
        <div className="sticky bottom-20 mt-6 flex flex-wrap items-center gap-3 rounded-placa bg-tinta p-3 pl-5 text-white lg:bottom-4">
          <span className="flex-1 text-[15px]">{mudados.length ? `${mudados.length} preços mudados` : "Nada mudado ainda"}</span>
          {Boolean(mudados.length) && (
            <button type="button" onClick={() => setValores(original)} className="h-11 rounded-campo px-4 text-[15px] text-white/75">
              Desfazer
            </button>
          )}
          <button type="button" onClick={salvar} disabled={!mudados.length || salvando} className="h-11 rounded-campo bg-ultramar px-5 text-[15px] font-semibold disabled:opacity-50">
            {salvando ? "Salvando…" : "Salvar"}
          </button>
        </div>
      )}
      {msg && (
        <p role={msg.erro ? "alert" : "status"} className={clsx("mt-4 rounded-campo px-4 py-3 text-[15px]", msg.erro ? "bg-alerta-claro text-[#a3380a]" : "bg-ok-claro text-ok")}>
          {msg.texto}
        </p>
      )}
    </div>
  );
}
