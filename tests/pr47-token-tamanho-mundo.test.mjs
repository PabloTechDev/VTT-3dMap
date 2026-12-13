/**
 * Xandre — tests/pr47-token-tamanho-mundo.test.mjs
 * PR 47 (token com tamanho fixo no mundo + trava mínima de tela)
 *
 * O problema: o CSS tinha `clamp(16px, --size-m × --ppm, 80px)`
 * — o teto fazia o token encolher em relação ao mundo ao dar
 * zoom (menor que a bike de perto) e o piso fazia ele inflar
 * de longe. Agora a figura tem altura ancorada no mundo
 * (metros × ppm, sem teto) e só uma trava mínima de 32 px de
 * altura para continuar clicável no zoom de cidade.
 *
 * Cobre: proporção token/veículo constante em zooms
 * diferentes, trava ativa só abaixo do limiar, slider
 * escalando a altura no mundo, save antigo migrando sem
 * mudar a escala, CSS sem o clamp antigo e com o piso novo
 * (espelho da fórmula pura), e a fiação real: elemento do
 * token nasce com --size-m/--tk-scale e o mapa publica --ppm
 * no zoom (updateScaleVars) — sem isso o CSS não tem o que
 * multiplicar.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  TOKEN_FIGURE_ASPECT,
  TOKEN_MIN_FIGURE_HEIGHT_PX,
  normalizeRepresentation,
  tokenFigureHeightMeters,
  tokenFigureHeightPx,
  tokenWidthUnitPx,
} from "../src/entities/token-image.js";
import { makeCtx, token, FakeEl } from "./fakes.mjs";
import { buildMatchesSearch, normalizeBuildSearch } from "../src/ui/build.js";

const IMG = "data:image/png;base64,iVBORw0KGgo=";
// ppm (pixels por metro) aproximados na latitude de Diadema:
// z17 ≈ 1,83 · z18 ≈ 3,66 · z19 ≈ 7,31 · z20 ≈ 14,63 · z22 ≈ 58,5
const PPM = { z15: 0.46, z17: 1.83, z18: 3.66, z19: 7.31, z20: 14.63, z22: 58.5 };
const BIKE_LENGTH_M = 2; // hx 1 → 2 m de comprimento (structures/bike.js)

test("PR47 altura no mundo: M em 1x mede 7,5 m; slider multiplica; S/L acompanham", () => {
  assert.equal(TOKEN_FIGURE_ASPECT, 1.5);
  assert.equal(tokenFigureHeightMeters(5, 1), 7.5);
  assert.equal(tokenFigureHeightMeters(3, 1), 4.5);
  assert.equal(tokenFigureHeightMeters(9, 1), 13.5);
  assert.equal(tokenFigureHeightMeters(5, 2), 15);
  assert.equal(tokenFigureHeightMeters(5, 0.4), 3);
  // Marcelinho (2 m) via escala: quem quiser menor usa o slider.
  assert.equal(tokenFigureHeightMeters(5, 99), 22.5); // clamp 3x continua valendo
});

test("PR47 proporção token/bike é a mesma em qualquer zoom acima da trava", () => {
  // Acima da trava (ppm > 4,27 para o M em 1x; z19 em diante):
  for (const ppm of [PPM.z19, PPM.z20, PPM.z22]) {
    const tokenPx = tokenFigureHeightPx(5, 1, ppm);
    const bikePx = BIKE_LENGTH_M * ppm;
    // Sem teto: a razão altura-do-token / comprimento-da-bike
    // não muda com o zoom (antes o clamp de 80 px derrubava
    // essa razão ao aproximar).
    assert.ok(Math.abs(tokenPx / bikePx - 7.5 / BIKE_LENGTH_M) < 1e-9, `ppm ${ppm}`);
  }
  // E dar zoom faz o token CRESCER junto com o mundo, sem teto:
  assert.ok(tokenFigureHeightPx(5, 1, PPM.z22) > 400);
  assert.ok(tokenFigureHeightPx(5, 1, PPM.z20) > tokenFigureHeightPx(5, 1, PPM.z19));
});

test("PR47 trava mínima: 32 px só abaixo do limiar, mundo puro acima", () => {
  assert.equal(TOKEN_MIN_FIGURE_HEIGHT_PX, 32);
  // Zoom de cidade: a figura pararia em ~3 px; a trava segura em 32.
  assert.equal(tokenFigureHeightPx(5, 1, PPM.z15), 32);
  assert.equal(tokenFigureHeightPx(5, 1, PPM.z17), 32); // 7,5 × 1,83 ≈ 14 px < 32
  // Acima do limiar (7,5 m × ppm > 32 → ppm > 4,27), mundo puro:
  assert.equal(tokenFigureHeightPx(5, 1, PPM.z19), 7.5 * PPM.z19);
  // Escala pequena também respeita a trava (figura nunca some):
  assert.equal(tokenFigureHeightPx(5, 0.4, PPM.z18), 32); // 3 m × 3,66 ≈ 11 px
  // A unidade --tk do CSS é o espelho: figura = 1,5 × --tk × escala.
  for (const [size, scale, ppm] of [[5, 1, PPM.z15], [5, 0.4, PPM.z18], [5, 1, PPM.z20], [9, 3, PPM.z22], [3, 1, PPM.z19]]) {
    const figura = TOKEN_FIGURE_ASPECT * tokenWidthUnitPx(size, scale, ppm) * scale;
    assert.ok(Math.abs(figura - tokenFigureHeightPx(size, scale, ppm)) < 1e-9);
    assert.ok(figura >= 32);
  }
});

test("PR47 save antigo migra sem mudar a escala (visual de gameplay igual)", () => {
  // Sem representation (pré-PR 43): escala 1, como sempre.
  assert.deepEqual(normalizeRepresentation(undefined, IMG), { kind: "image", scale: 1 });
  // Com escala salva: preservada — a equivalência é a mesma
  // fórmula --size-m × --ppm de antes, só sem o clamp.
  assert.deepEqual(normalizeRepresentation({ kind: "image", scale: 1.6 }, IMG), { kind: "image", scale: 1.6 });
  // No zoom de gameplay (z19/z20) o tamanho é idêntico ao de
  // antes do PR (o clamp só mordia fora dessa faixa):
  const antigo = (ppm) => Math.min(80, Math.max(16, 5 * ppm)) * 1.5;
  assert.equal(tokenFigureHeightPx(5, 1, PPM.z19), antigo(PPM.z19));
  assert.equal(tokenFigureHeightPx(5, 1, PPM.z20), antigo(PPM.z20));
});

test("PR47 CSS: sem clamp com teto; piso é a trava de 32 px de altura", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /--tk:\s*clamp\(/);
  assert.match(css, /--tk:\s*max\(calc\(var\(--size-m, 5\) \* var\(--ppm, 1\) \* 1px\), calc\(32px \/ 1\.5\)\)/);
  assert.match(css, /\.tk\.has-image \{\s*--tk: max\(/);
  assert.match(css, /calc\(32px \/ \(1\.5 \* var\(--tk-scale, 1\)\)\)/);
  // Figura, sombra e base continuam derivando de --tk (acompanham
  // o tamanho no mundo e a trava juntos — hitbox é o elemento).
  assert.match(css, /\.tk\.has-image \.tk-figure \{\s*width: calc\(var\(--tk\) \* var\(--tk-scale, 1\)\);\s*height: calc\(var\(--tk\) \* 1\.5 \* var\(--tk-scale, 1\)\);/);
  assert.match(css, /\.tk-shadow \{\s*width: calc\(var\(--tk\) \* 0\.95 \* var\(--tk-scale, 1\)\);/);
});

test("PR47 fiação: elemento do token nasce com --size-m e --tk-scale", () => {
  const ctx = makeCtx();
  const el = ctx.tokens.createTokenElement(
    token("a", { name: "João", size: "M", image: IMG, representation: { kind: "image", scale: 1.6 } }),
  );
  assert.equal(el.className, "tk has-image");
  assert.equal(el.style["--size-m"], 5);
  assert.equal(el.style["--tk-scale"], 1.6);
  const grande = ctx.tokens.createTokenElement(token("b", { name: "Bicho", size: "L", image: IMG }));
  assert.equal(grande.style["--size-m"], 9);
  // Sem imagem, o círculo usa a mesma unidade --tk (coerência
  // lado a lado): mesmo --size-m, sem classe has-image.
  const semImg = ctx.tokens.createTokenElement(token("c", { name: "Maria", size: "M" }));
  assert.equal(semImg.className, "tk");
  assert.equal(semImg.style["--size-m"], 5);
});

// ---------------------------------------------------------------------------
// Busca na aba de construção (adendo do Pablo, mesmo PR)
// ---------------------------------------------------------------------------

test("PR47 busca: normaliza acento/caixa e casa nome, id e categoria", () => {
  assert.equal(normalizeBuildSearch("  Ponto de Ônibus ÇÃ "), "ponto de onibus ca");
  const ponto = { label: "Ponto de ônibus", id: "ponto-de-onibus", category: "utilidade" };
  assert.equal(buildMatchesSearch(ponto, "onibus"), true);
  assert.equal(buildMatchesSearch(ponto, "ÔNIBUS"), true);
  assert.equal(buildMatchesSearch(ponto, "ponto onibus"), true);
  assert.equal(buildMatchesSearch(ponto, "onibus ponto"), true);
  assert.equal(buildMatchesSearch(ponto, "utilidade"), true); // categoria
  assert.equal(buildMatchesSearch(ponto, "galpao"), false);
  assert.equal(buildMatchesSearch({ label: "Galpão industrial", id: "galpao-industrial", category: "construcao" }, "galpao"), true);
  assert.equal(buildMatchesSearch(ponto, ""), true); // vazio mostra tudo
  assert.equal(buildMatchesSearch(ponto, "   "), true);
});

function buildSearchCtx() {
  const ctx = makeCtx();
  const mk = (id, label) => {
    const b = new FakeEl("button");
    b.dataset.draw = id;
    b.textContent = label;
    return b;
  };
  ctx.doc.drawButtons = [
    mk("select", "Selecionar"),
    mk("loja", "Loja"),
    mk("ponto-de-onibus", "Ponto de ônibus"),
    mk("galpao-industrial", "Galpão industrial"),
    mk("car", "Carro"),
  ];
  ctx.build.bindBuildEvents();
  return ctx;
}

test("PR47 busca: digitar filtra a grade; limpar restaura tudo", () => {
  const ctx = buildSearchCtx();
  const { doc, build } = ctx;
  const search = doc.getElementById("build-search");
  const clear = doc.getElementById("build-search-clear");
  const visibleIds = () => doc.drawButtons.filter((b) => !b.hidden).map((b) => b.dataset.draw);

  search.value = "onibus";
  search.fire("input");
  assert.deepEqual(visibleIds(), ["ponto-de-onibus"]);
  assert.equal(clear.hidden, false);
  assert.equal(doc.getElementById("build-search-empty").hidden, true);

  search.value = "galpao";
  search.fire("input");
  assert.deepEqual(visibleIds(), ["galpao-industrial"]);

  // Limpar pelo botão × restaura a grade inteira.
  clear.fire("click");
  assert.equal(search.value, "");
  assert.deepEqual(visibleIds(), ["select", "loja", "ponto-de-onibus", "galpao-industrial", "car"]);
  assert.equal(clear.hidden, true);

  // Apagar o texto na mão também restaura.
  search.value = "loja";
  search.fire("input");
  assert.deepEqual(visibleIds(), ["loja"]);
  search.value = "";
  search.fire("input");
  assert.equal(visibleIds().length, 5);
  assert.equal(build.filterBuildGrid("carro"), 1);
});

test("PR47 busca: nada bate mostra estado vazio amigável; seleção não quebra", () => {
  const ctx = buildSearchCtx();
  const { doc, state } = ctx;
  ctx.build.setDrawMode("loja");
  const search = doc.getElementById("build-search");
  search.value = "xyzzy";
  search.fire("input");
  assert.equal(doc.drawButtons.every((b) => b.hidden), true);
  const empty = doc.getElementById("build-search-empty");
  assert.equal(empty.hidden, false);
  assert.match(empty.textContent, /Nenhuma construção encontrada para “xyzzy”/);
  // A construção selecionada continua selecionada (só filtrada
  // para fora da lista) e volta a aparecer ao limpar.
  assert.equal(state.drawMode, "loja");
  assert.equal(doc.drawButtons[1].attributes["aria-pressed"], "true");
  search.value = "";
  search.fire("input");
  assert.equal(doc.drawButtons[1].hidden, false);
  assert.equal(empty.hidden, true);
});

test("PR47 busca: Espaço digitado no campo não arma o pan do PR 46", () => {
  const ctx = buildSearchCtx();
  const { doc, state, events } = ctx;
  state.drawMode = "loja";
  const search = doc.getElementById("build-search");
  search.tagName = "INPUT";
  doc.activeElement = search;
  let prevented = false;
  events.handleKeyDown({
    key: " ", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
    preventDefault() { prevented = true; },
  });
  assert.equal(state.spaceHeld, false); // o espaço é da digitação
  assert.equal(prevented, false);
  // E a busca com espaço entre palavras funciona ("ponto onibus").
  search.value = "ponto onibus";
  search.fire("input");
  assert.deepEqual(
    doc.drawButtons.filter((b) => !b.hidden).map((b) => b.dataset.draw),
    ["ponto-de-onibus"],
  );
});

test("PR47 busca: campo no HTML e CSS mobile-first (44px, fonte 16px)", () => {
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  assert.match(html, /id="build-search" type="search"/);
  assert.match(html, /id="build-search-clear"/);
  assert.match(html, /id="build-search-empty"/);
  assert.match(html, /href="#i-search"/);
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /\.build-search input \{[^}]*min-height: 44px;[^}]*font-size: 16px;/s);
  assert.match(css, /\.build-grid button\[hidden\] \{\s*display: none;/);
});
