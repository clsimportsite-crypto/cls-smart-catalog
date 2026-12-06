"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { apagarAcessorio, salvarAcessorio } from "../catalogo-actions";

type Acessorio = { id: string; nome: string; preco: number; ativo: boolean };
const campo = "h-11 rounded-campo border border-linha bg-branco px-3 text-[15px] text-tinta disabled:bg-titanio";
const precoCampo = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

function Linha({ a, podeMudar }: { a: Acessorio; podeMudar: boolean }) {
  const [d, setD] = useState({ nome: a.nome, preco: precoCampo(a.preco), ativo: a.ativo });
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();
  const salvar = (novo = d) =>
    iniciar(async () => {
      const r = await salvarAcessorio({ id: a.id, ...novo });
      setErro(r.erro ?? null);
    });
  const mudou = d.nome !== a.nome || d.preco !== precoCampo(a.preco);

  return (
    <li className="flex flex-wrap items-center gap-2 border-b border-linha/80 py-3 last:border-0">
      <input aria-label="Nome" value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} disabled={!podeMudar} className={`${campo} min-w-0 flex-1`} />
      <input aria-label={`Preço de ${a.nome}`} value={d.preco} onChange={(e) => setD({ ...d, preco: e.target.value })} inputMode="decimal" disabled={!podeMudar} className={`${campo} w-28 text-right tabular-nums`} />
      <label className="flex h-11 items-center gap-2 px-1 text-[14px]">
        <input
          type="checkbox"
          checked={d.ativo}
          disabled={!podeMudar || ocupado}
          onChange={(e) => {
            const novo = { ...d, ativo: e.target.checked };
            setD(novo);
            salvar(novo);
          }}
          className="h-5 w-5 accent-ultramar"
        />
        Na vitrine
      </label>
      {podeMudar && mudou && (
        <button type="button" disabled={ocupado} onClick={() => salvar()} className="h-11 rounded-campo bg-ultramar px-4 text-[14.5px] font-semibold text-white">
          Salvar
        </button>
      )}
      {podeMudar && (
        <button type="button" disabled={ocupado} onClick={() => iniciar(async () => setErro((await apagarAcessorio(a.id)).erro ?? null))} aria-label={`Apagar ${a.nome}`} className="grid h-11 w-11 place-items-center rounded-campo text-grafite hover:text-[#a3380a]">
          <Trash2 size={17} />
        </button>
      )}
      {erro && <p role="alert" className="w-full text-[14px] text-[#a3380a]">{erro}</p>}
    </li>
  );
}

export function ListaAcessorios({ itens, podeMudar }: { itens: Acessorio[]; podeMudar: boolean }) {
  const [novo, setNovo] = useState({ nome: "", preco: "" });
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();

  function incluir(e: React.FormEvent) {
    e.preventDefault();
    iniciar(async () => {
      const r = await salvarAcessorio({ ...novo, ativo: true });
      if (r.erro) return setErro(r.erro);
      setErro(null);
      setNovo({ nome: "", preco: "" });
    });
  }

  return (
    <div className="mt-8 max-w-3xl">
      {podeMudar && (
        <form onSubmit={incluir} className="flex flex-wrap items-end gap-2 rounded-placa bg-vidro p-4 ring-1 ring-linha">
          <label className="grid min-w-[12rem] flex-1 gap-1 text-[13.5px] font-medium text-grafite">
            Acessório
            <input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} placeholder="Capinha iPhone 15 transparente" maxLength={80} className={campo} />
          </label>
          <label className="grid gap-1 text-[13.5px] font-medium text-grafite">
            Preço de revenda (R$)
            <input value={novo.preco} onChange={(e) => setNovo({ ...novo, preco: e.target.value })} inputMode="decimal" placeholder="35" className={`${campo} w-36 text-right`} />
          </label>
          <button type="submit" disabled={ocupado || !novo.nome.trim() || !novo.preco.trim()} className="flex h-11 items-center gap-2 rounded-campo bg-ultramar px-4 text-[15px] font-semibold text-white disabled:opacity-50">
            <Plus size={17} aria-hidden /> Incluir
          </button>
          {erro && <p role="alert" className="w-full text-[14px] text-[#a3380a]">{erro}</p>}
        </form>
      )}
      {itens.length ? (
        <ul className="mt-4">
          {itens.map((a) => (
            <Linha key={a.id} a={a} podeMudar={podeMudar} />
          ))}
        </ul>
      ) : (
        <p className="mt-6 text-[15px] text-grafite">Nenhum acessório ainda. Inclua o primeiro acima.</p>
      )}
    </div>
  );
}
