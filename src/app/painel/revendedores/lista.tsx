"use client";

import { useState, useTransition } from "react";
import { clsx } from "clsx";
import { Check, Copy, MessageCircle } from "lucide-react";
import { whatsappLink } from "@/lib/aparelho";
import { linkRevendedor, telefoneRevendedor } from "../catalogo-actions";

type Linha = { id: string; nome: string; telefone: string; link: string | null; ativo: boolean };

function Revendedor({ r, loja, podeMudar }: { r: Linha; loja: string; podeMudar: boolean }) {
  const [tel, setTel] = useState(r.telefone);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();
  const agir = (fn: () => Promise<{ erro?: string }>) =>
    iniciar(async () => {
      setErro(null);
      const x = await fn();
      if (x.erro) setErro(x.erro);
    });
  const mensagem = r.link ? `Olá, ${r.nome.split(" ")[0]}! Este é o seu link da vitrine de revenda da ${loja}. Os aparelhos e preços estão sempre atualizados:\n${r.link}` : "";

  async function copiar() {
    try {
      await navigator.clipboard.writeText(r.link ?? "");
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2200);
    } catch {
      setErro("Não deu para copiar. Selecione o link e copie à mão.");
    }
  }

  return (
    <li className="grid gap-3 border-b border-linha/80 py-4 last:border-0 lg:grid-cols-[minmax(0,14rem)_minmax(0,12rem)_1fr] lg:items-center">
      <div className="min-w-0">
        <p className="truncate text-[16px] font-semibold">{r.nome}</p>
        <p className={clsx("text-[13.5px]", r.link && r.ativo ? "text-ok" : "text-grafite")}>
          {!r.link ? "Sem link ainda" : r.ativo ? "Link ligado" : "Link desligado"}
        </p>
      </div>
      <label className="grid gap-1 text-[13px] text-grafite">
        WhatsApp
        <input
          value={tel}
          onChange={(e) => setTel(e.target.value)}
          onBlur={() => tel !== r.telefone && agir(() => telefoneRevendedor(r.id, tel))}
          inputMode="tel"
          placeholder="(21) 99999-0000"
          disabled={!podeMudar}
          className="h-11 w-full min-w-0 rounded-campo border border-linha bg-branco px-3 text-[15px] text-tinta"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {!r.link ? (
          podeMudar && (
            <button type="button" disabled={ocupado} onClick={() => agir(() => linkRevendedor(r.id, "gerar"))} className="h-11 rounded-campo bg-ultramar px-4 text-[14.5px] font-semibold text-white disabled:opacity-60">
              Gerar link
            </button>
          )
        ) : r.ativo ? (
          <>
            {tel.replace(/\D/g, "").length >= 10 && (
              <a href={whatsappLink(tel, mensagem)} target="_blank" rel="noreferrer" className="flex h-11 items-center gap-2 rounded-campo bg-ultramar px-4 text-[14.5px] font-semibold text-white">
                <MessageCircle size={16} aria-hidden /> Mandar no WhatsApp
              </a>
            )}
            <button type="button" onClick={copiar} className="flex h-11 items-center gap-2 rounded-campo border border-linha bg-branco px-4 text-[14.5px] font-medium">
              {copiado ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {copiado ? "Copiado" : "Copiar link"}
            </button>
            {podeMudar && (
              <>
                <button type="button" disabled={ocupado} onClick={() => agir(() => linkRevendedor(r.id, "trocar"))} className="h-11 rounded-campo px-3 text-[14px] font-medium text-grafite hover:text-tinta">
                  Trocar link
                </button>
                <button type="button" disabled={ocupado} onClick={() => agir(() => linkRevendedor(r.id, "cortar"))} className="h-11 rounded-campo px-3 text-[14px] font-medium text-[#a3380a]">
                  Desligar
                </button>
              </>
            )}
          </>
        ) : (
          podeMudar && (
            <button type="button" disabled={ocupado} onClick={() => agir(() => linkRevendedor(r.id, "reativar"))} className="h-11 rounded-campo border border-linha bg-branco px-4 text-[14.5px] font-medium">
              Ligar de novo
            </button>
          )
        )}
      </div>
      {erro && (
        <p role="alert" className="rounded-campo bg-alerta-claro px-3.5 py-2.5 text-[14.5px] text-[#a3380a] lg:col-span-3">
          {erro}
        </p>
      )}
    </li>
  );
}

export function ListaRevendedores({ linhas, loja, podeMudar }: { linhas: Linha[]; loja: string; podeMudar: boolean }) {
  if (!linhas.length)
    return <p className="mt-8 rounded-placa bg-vidro px-5 py-10 text-center text-[15.5px] text-grafite">Nenhum revendedor no cadastro do CLS Control ainda.</p>;
  return (
    <>
      <p className="mt-6 text-[14.5px] text-grafite">
        {linhas.filter((l) => l.link && l.ativo).length} de {linhas.length} com link ligado. &ldquo;Trocar link&rdquo; invalida o anterior (use se o link vazou).
      </p>
      <ul className="mt-2">
        {linhas.map((r) => (
          <Revendedor key={r.id} r={r} loja={loja} podeMudar={podeMudar} />
        ))}
      </ul>
    </>
  );
}
