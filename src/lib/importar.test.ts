// node --experimental-strip-types --test src/lib/importar.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { lerLista, comparar, type Existente } from "./importar.ts";

const LISTA = `*ESTOQUE CAXIAS*

*LACRADO APPLE*
📱 13 Pro de 256GB Grafite - 3.300
📱 17e de 256GB Rosa - 3.800

*SWAP APPLE*
12 de 64GB PRETO 100% - 1.400
15 de 128GB Black 90% / Azul 100% - 2.800
16 Pro Max 256GB BRANCO 93% / BRANCO 89% - 4.900
17 Pro 256GB Azul 95% R$ 5.900,00

*iPAD*
iPad A16 128GB Prata 2.900

*APPLE WATCH*
S11 42mm Prata 2.300
SE 44mm 2ª ger Meia-noite 1.300

*XIAOMI*
Redmi Pad 2 8/256 Cinza grafite 1.450

*MAGIC MOUSE*
Magic Mouse Prata 800
iPhone 14 128gb sem preço`;

test("lê a lista do WhatsApp", () => {
  const { unidades, naoEntendi } = lerLista(LISTA);
  const resumo = unidades.map((u) => [u.nome, u.armazenamento, u.detalhe, u.condicao, u.cor, u.bateria, u.preco, u.categoria].join(";"));
  assert.deepEqual(resumo, [
    "iPhone 13 Pro;256 GB;;lacrado;Grafite;;3300;iphone",
    "iPhone 17e;256 GB;;lacrado;Rosa;;3800;iphone",
    "iPhone 12;64 GB;;seminovo;Preto;100;1400;iphone",
    "iPhone 15;128 GB;;seminovo;Preto;90;2800;iphone",
    "iPhone 15;128 GB;;seminovo;Azul;100;2800;iphone",
    "iPhone 16 Pro Max;256 GB;;seminovo;Branco;93;4900;iphone",
    "iPhone 16 Pro Max;256 GB;;seminovo;Branco;89;4900;iphone",
    "iPhone 17 Pro;256 GB;;seminovo;Azul;95;5900;iphone",
    "iPad A16;128 GB;;;Prata;;2900;ipad",
    "Apple Watch S11;;42 mm;;Prata;;2300;apple-watch",
    "Apple Watch SE;;44 mm · 2ª geração;;Meia-noite;;1300;apple-watch",
    "Redmi Pad 2;256 GB;8 GB de RAM;;Cinza grafite;;1450;xiaomi",
    "Magic Mouse;;;;Prata;;800;acessorios",
  ]);
  assert.equal(naoEntendi.length, 1);
});

test("quantidade e preço com centavos", () => {
  const { unidades } = lerLista("LACRADO\n15 128GB Preto 2x 4.100,50");
  assert.equal(unidades.length, 2);
  assert.equal(unidades[0].preco, 4100.5);
});

test("compara com o catálogo", () => {
  const { unidades } = lerLista("SWAP APPLE\n15 de 128GB Black 90% / Azul 100% - 2.900\n12 64GB Preto 100% 1.400");
  const e = (id: string, o: Partial<Existente>): Existente => ({
    id, nome: "iPhone 15", armazenamento: "128 GB", detalhe: null, condicao: "seminovo", cor: "Preto",
    bateria: 90, preco: 2800, status: "ativo", travado: false, ...o,
  });
  const r = comparar(unidades, [
    e("a", {}), // preço muda
    e("b", { nome: "iPhone 12", armazenamento: "64 GB", bateria: 100, preco: 1400, status: "indisponivel" }), // volta
    e("c", { cor: "Branco" }), // sai
    e("d", { cor: "Rosa", travado: true }), // alguém está segurando
    e("x", { status: "vendido", cor: "Azul", bateria: 100 }), // vendido não casa
  ]);
  assert.deepEqual(r.novos.map((n) => n.cor), ["Azul"]);
  assert.deepEqual(r.mudam.map((m) => [m.existente.id, m.preco, m.volta]), [["a", true, false], ["b", false, true]]);
  assert.deepEqual(r.saem.map((s) => s.id), ["c"]);
  assert.deepEqual(r.travados.map((s) => s.id), ["d"]);
});
