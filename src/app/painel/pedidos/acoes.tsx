"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { brl } from "@/lib/aparelho";
import { resolverPedido, taxaPedido } from "../catalogo-actions";

/** Busca pedidos novos a cada 20 s, sem precisar recarregar a página. */
export function AtualizaSozinho() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), 20_000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}

export function AcoesPedido({ id }: { id: string }) {
  const router = useRouter();
  const [ocupado, iniciar] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const agir = (acao: "confirmar" | "cancelar") =>
    iniciar(async () => {
      setErro(null);
      const r = await resolverPedido(id, acao);
      if (r.erro) setErro(r.erro);
      router.refresh();
    });

  return (
    <>
      <button type="button" disabled={ocupado} onClick={() => agir("confirmar")} className="h-11 rounded-campo bg-ultramar px-5 text-[15px] font-semibold text-white disabled:opacity-60">
        Confirmar venda
      </button>
      <button type="button" disabled={ocupado} onClick={() => agir("cancelar")} className="h-11 rounded-campo px-3 text-[14.5px] font-medium text-grafite hover:text-tinta disabled:opacity-60">
        Cancelar e liberar
      </button>
      {erro && (
        <p role="alert" className="w-full rounded-campo bg-alerta-claro px-3.5 py-2.5 text-[14.5px] text-[#a3380a]">
          {erro}
        </p>
      )}
    </>
  );
}

/** Taxa do motoboy de um pedido esperando: o padrão da loja, que a equipe ajusta se o endereço for longe. */
export function AjustarTaxa({ id, taxa }: { id: string; taxa: number }) {
  const router = useRouter();
  const [valor, setValor] = useState(String(taxa).replace(".", ","));
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-2 font-normal">
      <label className="flex items-center gap-2 text-[14px] text-grafite">
        Taxa R$
        <input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" className="h-10 w-24 rounded-campo border border-linha bg-branco px-2.5 text-right text-[15px] tabular-nums text-tinta" />
      </label>
      {valor !== String(taxa).replace(".", ",") && (
        <button
          type="button"
          disabled={ocupado}
          onClick={() =>
            iniciar(async () => {
              const r = await taxaPedido(id, valor);
              setErro(r.erro ?? null);
              router.refresh();
            })
          }
          className="h-10 rounded-campo bg-ultramar px-3 text-[14px] font-semibold text-white"
        >
          Salvar taxa
        </button>
      )}
      {erro ? <span role="alert" className="w-full text-[13.5px] text-[#a3380a]">{erro}</span> : <span className="sr-only">Taxa atual {brl(taxa)}</span>}
    </span>
  );
}

/** Pede ao navegador para avisar de pedido novo mesmo com a aba em segundo plano. */
export function LigarNotificacao() {
  const [estado, setEstado] = useState<string>("default");
  useEffect(() => {
    setEstado(typeof Notification === "undefined" ? "sem" : Notification.permission);
  }, []);
  if (estado !== "default") return null;
  return (
    <button
      type="button"
      onClick={async () => setEstado(await Notification.requestPermission())}
      className="mt-4 h-11 rounded-campo border border-linha bg-branco px-4 text-[14.5px] font-medium"
    >
      Avisar neste aparelho quando chegar pedido
    </button>
  );
}
