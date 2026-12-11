/**
 * Xandre — tests/pr38-content.test.mjs
 * PR 38 (frente CONTEÚDO dos celulares, feedback do Pablo):
 * - Horóscopo Bizarro: horóscopo tradicional com previsões do
 *   universo bizarro, SEM referências a Stands (Stand não é
 *   comum a todos os personagens).
 * - Gazeta Bizarra: só 1 ou 2 notícias por dia, edição
 *   determinística por data (mesma para a mesa inteira) e
 *   virada automática no dia seguinte.
 * - Sementes do InstaGrão: entra o NPC Marcelinho Mete Bala
 *   (roqueiro; o Stand dele, ligado à música, é a ÚNICA
 *   referência a Stand permitida nas sementes), sai a
 *   publicação-semente da Mãe (o contato falso "Mãe" do
 *   LilZap e os dados existentes NÃO são tocados), Seu Zé com
 *   a promoção nova e Tio do Pavê sem Stand. Nada de
 *   "ora ora ora".
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { SIGNOS, gazetaDoDia, horoscopoDoDia, renderGazeta, renderHoroscopo } from "../src/phone/extras.js";
import { FEED_SEEDS, PHONE_CONTACTS, aggregateFeed } from "../src/phone/phone.js";

const DIA = new Date(2026, 11, 11, 9, 30);

// ---------------------------------------------------------------------------
// Horóscopo Bizarro (sem Stands)
// ---------------------------------------------------------------------------

test("PR38 horóscopo: nome novo e nenhuma referência a Stand em nenhum signo/dia", () => {
  const html = renderHoroscopo("leao", DIA);
  assert.match(html, /Horóscopo Bizarro/);
  assert.doesNotMatch(html, /stand/i);
  for (let d = 1; d <= 28; d++) {
    for (const signo of SIGNOS) {
      const h = horoscopoDoDia(signo.id, new Date(2026, 11, d, 12));
      assert.ok(h, `sem previsão para ${signo.id}`);
      assert.equal("stand" in h, false, "campo stand deveria ter saído");
      assert.ok(typeof h.pressagio === "string" && h.pressagio.length > 3, "presságio do dia");
      assert.doesNotMatch(JSON.stringify(h), /stand/i, `${signo.id} dia ${d}`);
    }
  }
  // O render de cada signo também não vaza a palavra.
  for (const signo of SIGNOS) assert.doesNotMatch(renderHoroscopo(signo.id, DIA), /stand/i);
});

test("PR38 horóscopo: continua tradicional e determinístico (signo + data)", () => {
  assert.equal(SIGNOS.length, 12);
  const a = horoscopoDoDia("leao", DIA);
  assert.deepEqual(a, horoscopoDoDia("leao", new Date(2026, 11, 11, 23, 59)));
  assert.ok(a.previsao.length > 20);
  assert.match(renderHoroscopo("leao", DIA), /Presságio do dia/);
  assert.equal(horoscopoDoDia("serpentario", DIA), null);
});

// ---------------------------------------------------------------------------
// Gazeta Bizarra: 1–2 notícias, virada de dia
// ---------------------------------------------------------------------------

test("PR38 gazeta: 1 ou 2 notícias por dia, sem repetição na edição", () => {
  for (let i = 0; i < 90; i++) {
    const data = new Date(2026, 10, 1 + i, 12); // atravessa meses
    const { manchetes } = gazetaDoDia(data);
    assert.ok(manchetes.length === 1 || manchetes.length === 2, `${data}: ${manchetes.length} manchetes`);
    assert.equal(new Set(manchetes.map((m) => m.titulo)).size, manchetes.length, "manchete repetida");
    for (const m of manchetes) {
      assert.ok(m.titulo.length > 10 && m.resumo.length > 10 && m.editoria);
    }
  }
  // Os dois tamanhos de edição acontecem ao longo do tempo.
  const tamanhos = new Set();
  for (let i = 0; i < 14; i++) tamanhos.add(gazetaDoDia(new Date(2026, 11, 1 + i)).manchetes.length);
  assert.deepEqual([...tamanhos].sort(), [1, 2]);
});

test("PR38 gazeta: mesma edição o dia todo e para a mesa; vira no dia seguinte", () => {
  // Determinístico: mesma data (qualquer hora, qualquer aparelho) → mesma edição.
  assert.deepEqual(gazetaDoDia(new Date(2026, 11, 11, 0, 1)), gazetaDoDia(new Date(2026, 11, 11, 23, 59)));
  assert.deepEqual(gazetaDoDia(DIA), gazetaDoDia(new Date(DIA.getTime())));
  // Virada: datas consecutivas têm edições diferentes — inclusive
  // na virada de mês e de ano.
  const pares = [
    [new Date(2026, 11, 11, 23, 59), new Date(2026, 11, 12, 0, 1)],
    [new Date(2026, 11, 30, 12), new Date(2026, 11, 31, 12)],
    [new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 0, 1)],
    [new Date(2027, 0, 31, 12), new Date(2027, 1, 1, 12)],
  ];
  for (let i = 0; i < 30; i++) pares.push([new Date(2026, 10, 1 + i, 12), new Date(2026, 10, 2 + i, 12)]);
  for (const [antes, depois] of pares) {
    const a = gazetaDoDia(antes).manchetes.map((m) => m.titulo).join("|");
    const b = gazetaDoDia(depois).manchetes.map((m) => m.titulo).join("|");
    assert.notEqual(a, b, `edição não virou de ${antes} para ${depois}`);
  }
  // O render mostra exatamente as manchetes da edição do dia.
  const html = renderGazeta(DIA);
  assert.equal((html.match(/class="ph-news"/g) || []).length, gazetaDoDia(DIA).manchetes.length);
});

// ---------------------------------------------------------------------------
// Sementes do InstaGrão
// ---------------------------------------------------------------------------

const semente = (authorName) => FEED_SEEDS.find((s) => s.authorName === authorName);

test("PR38 sementes: Marcelinho Mete Bala divulga música nova (Stand dele, musical)", () => {
  const marcelinho = semente("Marcelinho Mete Bala");
  assert.ok(marcelinho, "post-semente do Marcelinho ausente");
  assert.match(marcelinho.text, /música nova/i);
  assert.match(marcelinho.text, /Stand/, "a referência ao Stand do Marcelinho é permitida");
});

test("PR38 sementes: publicação da Mãe removida do feed; contato do LilZap preservado", () => {
  assert.equal(semente("Mãe"), undefined);
  assert.ok(!FEED_SEEDS.some((s) => s.id === "seed:mae"));
  // Só a publicação saiu: o contato falso "Mãe" e as conversas ficam.
  const mae = PHONE_CONTACTS.find((c) => c.name === "Mãe");
  assert.ok(mae, "contato falso Mãe não deveria ter sido removido");
  assert.ok(mae.msgs.length > 0);
  // E a agregação do feed (sementes padrão) reflete isso.
  const posts = aggregateFeed({});
  assert.ok(posts.some((p) => p.seed && p.authorName === "Marcelinho Mete Bala"));
  assert.ok(!posts.some((p) => p.seed && p.authorName === "Mãe"));
});

test("PR38 sementes: Seu Zé com pastel de vento, suco de tamarindo e tempero misterioso", () => {
  const ze = semente("Delivery do Seu Zé");
  assert.ok(ze, "post-semente do Seu Zé ausente");
  assert.match(ze.text, /pastel de vento/i);
  assert.match(ze.text, /suco de tamarindo/i);
  assert.match(ze.text, /tempero misterioso/i);
  assert.match(ze.text, /Instagram/);
});

test("PR38 sementes: Tio do Pavê engraçado e bizarro, sem Stand; nada de 'ora ora ora'", () => {
  const tio = semente("Tio do Pavê");
  assert.ok(tio, "post-semente do Tio do Pavê ausente");
  assert.doesNotMatch(tio.text, /stand/i);
  for (const seed of FEED_SEEDS) {
    assert.doesNotMatch(seed.text, /ora ora ora/i, seed.id);
    // Fora o Marcelinho, nenhuma semente menciona Stand.
    if (seed.authorName !== "Marcelinho Mete Bala") assert.doesNotMatch(seed.text, /stand/i, seed.id);
  }
});
