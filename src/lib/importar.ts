// Lê a lista de estoque como ela é mandada no WhatsApp e compara com o catálogo.
// Sem dependências: roda no servidor e no teste (node --test).

export type Lida = {
  num: number;
  linha: string;
  nome: string;
  categoria: string | null; // slug de cat_categorias
  armazenamento: string | null;
  detalhe: string | null;
  condicao: string | null;
  cor: string | null;
  bateria: number | null;
  preco: number;
};

export type Leitura = { unidades: Lida[]; naoEntendi: { num: number; linha: string }[] };

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const CONDICAO: [RegExp, string][] = [
  [/lacrad/, "lacrado"],
  [/swap|seminov|vitrine/, "seminovo"],
  [/\busad/, "usado"],
  [/\bcpo\b/, "cpo"],
];

const CATEGORIA: [RegExp, string][] = [
  [/ipad/, "ipad"],
  [/watch/, "apple-watch"],
  [/macbook/, "macbook"],
  [/airpod|mouse|pencil|acessori|carregador|fonte|cabo/, "acessorios"],
  [/xiaomi|redmi|poco/, "xiaomi"],
  [/samsung|galaxy/, "samsung"],
  [/motorola|moto g|moto e/, "motorola"],
  [/realme/, "realme"],
  [/apple|iphone/, "iphone"],
];

const PALAVRA_COR =
  /^(meia-?noite|midnight|grafite|graphite|pret[oa]|black|branc[oa]|white|estelar|starlight|prata|silver|dourad[oa]|gold|rosa|pink|rox[oa]|purple|lilas|lavanda|verde|green|amarel[oa]|yellow|laranja|orange|vermelh[oa]|red|cinza|gray|grey|azul|blue|natural|desert|deserto|areia|titanio|titanium|teal|salvia|sage|nevoa|mist|space|espacial|profundo|deep|ceu|sky|cosmico|cosmic|ultramar)$/;

const TRADUZ: Record<string, string> = {
  black: "preto", white: "branco", blue: "azul", pink: "rosa", midnight: "meia-noite", starlight: "estelar",
  silver: "prata", gold: "dourado", graphite: "grafite", green: "verde", purple: "roxo", red: "vermelho",
  yellow: "amarelo", gray: "cinza", grey: "cinza", titanium: "titânio", titanio: "titânio", desert: "deserto",
  space: "espacial", deep: "profundo", sky: "céu", sage: "sálvia", salvia: "sálvia", mist: "névoa", nevoa: "névoa",
  cosmic: "cósmico", cosmico: "cósmico", orange: "laranja", meianoite: "meia-noite",
};

const primeiraMaiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function nomeDaCor(bruto: string): string | null {
  const palavras = bruto.toLowerCase().split(/\s+/).filter(Boolean);
  if (!palavras.length) return null;
  return primeiraMaiuscula(palavras.map((p) => TRADUZ[semAcento(p).replace(/-/g, "")] ?? p).join(" "));
}

/** "4.900", "3300", "R$ 2.850,00" no fim da linha. */
const PRECO = /(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+|\d{3,6})(?:,(\d{2}))?\s*(?:reais)?$/i;

function nomeBonito(nome: string, categoria: string | null): string {
  let n = nome
    .replace(/\s+/g, " ")
    .replace(/[\s\-–—:|,]+$/g, "")
    .replace(/\s+de$/i, "")
    .trim();
  n = n
    .split(" ")
    .map((p) => {
      const s = semAcento(p);
      if (s === "iphone") return "iPhone";
      if (s === "ipad") return "iPad";
      if (s === "se" || s === "xr" || s === "xs") return p.toUpperCase();
      if (/\d/.test(p)) return p.toUpperCase().replace(/(\d)E$/, "$1e"); // A16, S11, 17e
      return primeiraMaiuscula(p.toLowerCase());
    })
    .join(" ");
  if (categoria === "iphone" && !/^iphone/i.test(n)) n = `iPhone ${n}`;
  if (categoria === "apple-watch" && !/^apple watch/i.test(n)) n = `Apple Watch ${n.replace(/^watch\s*/i, "")}`;
  return n.trim();
}

export function lerLista(texto: string): Leitura {
  const unidades: Lida[] = [];
  const naoEntendi: Leitura["naoEntendi"] = [];
  let condicaoSecao: string | null = null;
  let categoriaSecao: string | null = null;

  texto.split(/\r?\n/).forEach((original, i) => {
    const num = i + 1;
    // tira emoji, asterisco e enfeite; fica letra, número e a pontuação que importa
    let s = original.replace(/[^\p{L}\p{N}\s.,/%()+\-–—:$ªº°]/gu, " ").replace(/\s+/g, " ").trim();
    if (!s) return;
    const chave = semAcento(s);

    const m = s.match(PRECO);
    const preco = m ? Number(m[1].replace(/\./g, "")) + (m[2] ? Number(m[2]) / 100 : 0) : 0;
    const temNumeroAntes = m ? /\d/.test(s.slice(0, m.index)) || /[a-z]/i.test(s.slice(0, m.index)) : false;

    if (!m || !temNumeroAntes || preco < 50) {
      // cabeçalho de seção: muda condição e categoria das próximas linhas
      // linha com cara de aparelho mas sem preço: avisa, não vira seção
      if (/\d\s*(gb|tb|mm|%)/i.test(s)) {
        naoEntendi.push({ num, linha: original.trim() });
        return;
      }
      const cond = CONDICAO.find(([r]) => r.test(chave))?.[1] ?? null;
      const cat = CATEGORIA.find(([r]) => r.test(chave))?.[1] ?? null;
      if (cond || cat) {
        condicaoSecao = cond;
        categoriaSecao = cat ?? (cond ? "iphone" : null);
      }
      return;
    }

    let corpo = s.slice(0, m.index).replace(/[\s\-–—:|=,]+$/g, "");
    const corpoChave = semAcento(corpo);
    const condicao = CONDICAO.find(([r]) => r.test(corpoChave))?.[1] ?? condicaoSecao;
    const categoria = CATEGORIA.find(([r]) => r.test(corpoChave))?.[1] ?? categoriaSecao;
    corpo = corpo.replace(/\b(lacrad[oa]s?|swap|seminov[oa]s?|usad[oa]s?|cpo)\b/gi, " ");

    const detalhes: string[] = [];
    let armazenamento: string | null = null;
    corpo = corpo.replace(/\b(\d{1,2})\s*\/\s*(\d{2,4})\s*(gb)?\b/i, (_, ram, mem) => {
      detalhes.push(`${ram} GB de RAM`);
      armazenamento = `${mem} GB`;
      return " ";
    });
    corpo = corpo.replace(/\b(?:de\s+)?(\d{2,4}|1|2)\s*(gb|tb|g)\b/i, (_, n, u) => {
      armazenamento = `${n} ${u.toLowerCase() === "tb" ? "TB" : "GB"}`;
      return " ";
    });
    corpo = corpo.replace(/\b(\d{2})\s*mm\b/i, (_, n) => {
      detalhes.push(`${n} mm`);
      return " ";
    });
    corpo = corpo.replace(/\b(\d{1,2})\s*[ªº°a]?\s*(?:gera[cç][aã]o|ger|gen)\b\.?/i, (_, n) => {
      detalhes.push(`${n}ª geração`);
      return " ";
    });

    // "Black 90% / Azul 100%": cada pedaço é uma unidade
    const pedacos = corpo.split(/\s*\/\s*|\s+e\s+(?=\S+\s+\d{2,3}\s*%)/);
    const primeiro = pedacos[0].trim().split(/\s+/);
    let corte = primeiro.findIndex((p) => PALAVRA_COR.test(semAcento(p)) || /^\d{2,3}%$/.test(p) || /^\(?\d+\s*(x|un)\)?$/i.test(p));
    if (corte === -1) corte = primeiro.length;
    const nome = nomeBonito(primeiro.slice(0, corte).join(" "), categoria);
    if (!nome) {
      naoEntendi.push({ num, linha: original.trim() });
      return;
    }
    pedacos[0] = primeiro.slice(corte).join(" ");

    for (const pedaco of pedacos) {
      let p = pedaco.replace(/[(),.:–—]/g, " ").replace(/(^|\s)-+|-+(?=\s|$)/g, " ");
      let qtd = 1;
      p = p.replace(/\b(\d{1,2})\s*(?:x|un|unid|unidades)\b|\bx\s*(\d{1,2})\b/i, (_, a, b) => {
        qtd = Number(a ?? b);
        return " ";
      });
      let bateria: number | null = null;
      p = p.replace(/\b(\d{2,3})\s*%/, (_, b) => {
        const v = Number(b);
        if (v >= 1 && v <= 100) bateria = v;
        return " ";
      });
      const cor = nomeDaCor(p.replace(/\s+/g, " ").trim());
      if (!cor && !bateria && pedacos.length > 1 && pedaco === pedacos[0]) continue; // nome sem cor antes da "/"
      for (let k = 0; k < Math.min(qtd, 20); k++) {
        unidades.push({
          num,
          linha: original.trim(),
          nome,
          categoria,
          armazenamento,
          detalhe: detalhes.join(" · ") || null,
          condicao,
          cor,
          bateria,
          preco,
        });
      }
    }
  });

  return { unidades, naoEntendi };
}

// ---------------------------------------------------------------------------
// Comparação com o catálogo
// ---------------------------------------------------------------------------

export type Existente = {
  id: string;
  nome: string;
  armazenamento: string | null;
  detalhe: string | null;
  condicao: string | null;
  cor: string | null;
  bateria: number | null;
  preco: number | null;
  status: string;
  travado: boolean; // segurado agora ou em pedido esperando
};

export type Comparacao = {
  novos: Lida[];
  iguais: { lida: Lida; existente: Existente }[];
  mudam: { lida: Lida; existente: Existente; preco: boolean; volta: boolean }[];
  saem: Existente[];
  travados: Existente[]; // sumiram da lista, mas alguém está com eles
};

const norm = (v: string | number | null | undefined) => semAcento(String(v ?? "")).replace(/[^a-z0-9]/g, "");
const chaveDe = (u: Omit<Lida, "num" | "linha" | "preco" | "categoria"> | Existente) =>
  [u.nome, u.armazenamento, u.detalhe, u.condicao, u.cor, u.bateria].map(norm).join("|");

export function comparar(lidas: Lida[], existentes: Existente[]): Comparacao {
  const livres = existentes
    .filter((e) => e.status === "ativo" || e.status === "indisponivel")
    .sort((a, b) => (a.status === "ativo" ? 0 : 1) - (b.status === "ativo" ? 0 : 1)); // casa primeiro com o que já está na vitrine
  const usados = new Set<string>();
  const r: Comparacao = { novos: [], iguais: [], mudam: [], saem: [], travados: [] };

  for (const lida of lidas) {
    const k = chaveDe(lida);
    const existente = livres.find((e) => !usados.has(e.id) && chaveDe(e) === k);
    if (!existente) {
      r.novos.push(lida);
      continue;
    }
    usados.add(existente.id);
    const preco = existente.preco !== lida.preco;
    const volta = existente.status !== "ativo";
    if (preco || volta) r.mudam.push({ lida, existente, preco, volta });
    else r.iguais.push({ lida, existente });
  }
  for (const e of livres) {
    if (usados.has(e.id) || e.status !== "ativo") continue;
    (e.travado ? r.travados : r.saem).push(e);
  }
  return r;
}
