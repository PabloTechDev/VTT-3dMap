/**
 * Xandre — tests/interiors-relative.test.mjs
 * PR 25 (Filhos acoplados ao pai — coordenadas locais)
 *
 * Testes Node sem dependências (`node --test`). Cobrem o item 4
 * da lista do PR 22+ (ver `docs/PR25.md`):
 * 1. Conversão pura (`objects.js`): `toLocalCoords` /
 *    `toAbsoluteCoords` — ida e volta, com o pai girado.
 * 2. Migração (`sanitizeObject`): save antigo com filhos em
 *    coordenadas absolutas ganha `lx`/`ly`/`lrot` na leitura;
 *    desenho de nível superior NÃO ganha o campo; neto usa o
 *    filho como referencial; filho novo (com locais) carrega
 *    com as mesmas absolutas; muro filho mantém os `pts`.
 * 3. Save: exportar → importar preserva filhos e locais;
 *    Diadema (146, sem filhos) importa limpo; save antigo
 *    migrado persiste as locais no próximo save.
 * 4. Seguir o pai (puro): mover o pai translada os filhos com
 *    as locais intactas; girar o pai gira os filhos ao redor
 *    do centro dele (e soma a rotação relativa); mover o filho
 *    direto e depois o pai parte da local nova; neto segue em
 *    dois níveis; muro filho segue; token dentro NÃO se move
 *    com o pai (decisão documentada).
 * 5. Mesa real (`build`/`gizmo`): arrasto do pai (A→B) leva os
 *    filhos junto AO VIVO e o Ctrl+Z volta pai + filhos;
 *    alça de borda escala os filhos proporcionalmente (o
 *    tamanho do filho não muda); roda de giro gira os filhos;
 *    roda com pai + filho selecionados move o filho UMA vez;
 *    duplicar o pai leva os filhos certos; duplicar o filho
 *    dentro do interior acerta a local da cópia; girar o pai
 *    pelo campo do painel leva os filhos junto.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createStore, createMemoryStorage } from "../src/core/store.js";
import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../src/config/constants.js";
import {
  sanitizeObject,
  getObject,
  toLocalCoords,
  toAbsoluteCoords,
} from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "../src/entities/specs.js";
import {
  createInteriors,
  findParent,
  findParentOf,
  countObjects,
  addChildToParent,
  childLocalCoords,
  resolveChildAbsolute,
  syncChildrenAbsolute,
  syncChildLocal,
  snapshotChildrenLocal,
  scaleChildrenFromSnapshot,
  syncAfterMove,
} from "../src/entities/interiors.js";
import { createHistory } from "../src/core/history.js";
import { makeCtx, mapEvent, rectObj } from "./fakes.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CX = -46.62, CY = -23.6575;
// 5 m a leste e 3 m ao norte do centro da casa (em graus).
const DX5 = 5 / METERS_PER_DEG_LON, DY3 = 3 / METERS_PER_DEG_LAT;

const house = {
  id: "obj-casa", type: "hut",
  cx: CX, cy: CY, hx: 7.5, hy: 7.5, rot: 0, fx: 1, fy: 1,
  height: 5, color: "#8a5a33",
};
// mesa no centro da casa
const table = {
  id: "obj-mesa", type: "rect",
  cx: CX, cy: CY, hx: 1, hy: 0.6, rot: 0, fx: 1, fy: 1,
  height: 1, color: "#6b4a2f",
};
// cadeira 5 m a leste do centro, girada 0,3 rad
const chair = {
  id: "obj-cadeira", type: "rect",
  cx: CX + DX5, cy: CY, hx: 0.5, hy: 0.5, rot: 0.3, fx: 1, fy: 1,
  height: 1, color: "#444444",
};
// neto: 2 m a leste da cadeira (filho da cadeira)
const grandchild = {
  id: "obj-neto", type: "rect",
  cx: CX + DX5 + 2 / METERS_PER_DEG_LON, cy: CY, hx: 0.3, hy: 0.3,
  rot: 0, fx: 1, fy: 1, height: 0.6, color: "#888888",
};
// muro filho: centro 4 m a leste, pontos locais ao centro dele
const wallChild = {
  id: "obj-muro-filho", type: "wall",
  cx: CX + 4 / METERS_PER_DEG_LON, cy: CY, rot: 0, fx: 1, fy: 1,
  height: 2, color: "#777777", w: 1.2,
  pts: [[-2, 0], [2, 0]],
};

const approx = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

function wiredStore() {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  const store = createStore({
    state, geo, region, storage: createMemoryStorage(), env: null, hooks: {},
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  return { region, geo, state, store };
}

function payloadWith(drawings) {
  return {
    version: 3,
    savedAt: new Date().toISOString(),
    grid: { cols: 285, rows: 335, cellMeters: 15 },
    tokens: [], pins: [], drawings,
    exploredRLE: [],
    settings: {},
  };
}

/** Mesa real (`makeCtx`) + interior ligado, como o `main.js` faz (ver `history-undo.test.mjs`). */
function makeInteriorCtx() {
  const ctx = makeCtx();
  const { state, geo, region, runtime, hooks } = ctx;
  const interiors = createInteriors({
    state, geo, region, runtime,
    hooks: {
      ...hooks,
      refreshDrawings: () => ctx.drawings.refreshDrawings(),
      applyInteriorView: () => {},
      drawVisionFogSoon: () => {},
    },
    deps: { sanitizeObject, maxObjects: MAX_OBJECTS, drawings: ctx.drawings },
  });
  ctx.hooks.interiors = interiors;
  const hist = createHistory({
    state,
    hooks: {
      refreshDrawings: () => ctx.drawings.refreshDrawings(),
      refreshSelection: () => {
        ctx.gizmo.setObjSelection(state.selectedObjectIds);
        ctx.gizmo.afterObjectsChange(state.drawings);
      },
      updatePoleLighting: () => ctx.poles.updatePoleLighting(),
      validateInterior: () => { if (!interiors.validateActive()) interiors.exitInterior(); },
      persistState: () => ctx.store.persistState(),
    },
  });
  return { ...ctx, interiors, hist };
}

/** Casa sanitizada com mesa + cadeira (a cadeira já nasce com locais). */
function houseWithKids(over = {}) {
  return sanitizeObject({ ...house, children: [table, chair], ...over }, 0);
}

// ---------------------------------------------------------------------------
// 1. Conversão pura
// ---------------------------------------------------------------------------

test("local: ida e volta preserva a posição (pai sem giro)", () => {
  const parent = { ...house };
  const local = toLocalCoords(parent, CX + DX5, CY + DY3, 0.4);
  assert.ok(approx(local.lx, 5), `lx=${local.lx}`);
  assert.ok(approx(local.ly, 3), `ly=${local.ly}`);
  assert.ok(approx(local.lrot, 0.4), `lrot=${local.lrot}`);
  const back = toAbsoluteCoords(parent, local.lx, local.ly, local.lrot);
  assert.ok(approx(back.cx, CX + DX5, 1e-9));
  assert.ok(approx(back.cy, CY + DY3, 1e-9));
  assert.ok(approx(back.rot, 0.4, 1e-9));
});

test("local: com o pai girado 90°, o leste vira 'sul' no referencial dele", () => {
  const parent = { ...house, rot: Math.PI / 2 };
  // filho 5 m a leste do centro, sem giro próprio
  const local = toLocalCoords(parent, CX + DX5, CY, 0);
  assert.ok(approx(local.lx, 0, 1e-6), `lx=${local.lx}`);
  assert.ok(approx(local.ly, -5, 1e-6), `ly=${local.ly}`);
  // sem giro próprio, a rotação relativa é -90°
  assert.ok(approx(local.lrot, -Math.PI / 2, 1e-6), `lrot=${local.lrot}`);
  const back = toAbsoluteCoords(parent, local.lx, local.ly, local.lrot);
  assert.ok(approx(back.cx, CX + DX5, 1e-9));
  assert.ok(approx(back.cy, CY, 1e-9));
  // o lrot arredondado a 6 casas deixa ~3e-7 rad no giro de volta
  assert.ok(approx(back.rot, 0, 1e-6));
});

test("local: rotação relativa é a diferença (pai 0,5, filho 0,8 → 0,3)", () => {
  const parent = { ...house, rot: 0.5 };
  const local = toLocalCoords(parent, CX, CY, 0.8);
  assert.ok(approx(local.lrot, 0.3, 1e-6), `lrot=${local.lrot}`);
  const back = toAbsoluteCoords(parent, 0, 0, local.lrot);
  assert.ok(approx(back.rot, 0.8, 1e-9));
});

// ---------------------------------------------------------------------------
// 2. Migração no sanitize
// ---------------------------------------------------------------------------

test("sanitize: save antigo (só absolutas) ganha lx/ly/lrot na leitura", () => {
  const d = sanitizeObject({ ...house, children: [table, chair] }, 0);
  const [mesa, cadeira] = d.children;
  assert.deepEqual([mesa.lx, mesa.ly, mesa.lrot], [0, 0, 0]);
  assert.ok(approx(cadeira.lx, 5), `lx=${cadeira.lx}`);
  assert.ok(approx(cadeira.ly, 0), `ly=${cadeira.ly}`);
  assert.ok(approx(cadeira.lrot, 0.3), `lrot=${cadeira.lrot}`);
  // as absolutas continuam lá (são o que a renderização lê)
  assert.equal(cadeira.cx, chair.cx);
  assert.equal(cadeira.rot, 0.3);
});

test("sanitize: com o pai girado, as locais saem no referencial girado", () => {
  const d = sanitizeObject({ ...house, rot: Math.PI / 2, children: [chair] }, 0);
  const [cadeira] = d.children;
  assert.ok(approx(cadeira.lx, 0, 1e-6), `lx=${cadeira.lx}`);
  assert.ok(approx(cadeira.ly, -5, 1e-6), `ly=${cadeira.ly}`);
  assert.ok(approx(cadeira.lrot, 0.3 - Math.PI / 2, 1e-6), `lrot=${cadeira.lrot}`);
});

test("sanitize: desenho de nível superior NÃO ganha lx/ly/lrot", () => {
  const d = sanitizeObject({ ...house }, 0);
  assert.ok(!("lx" in d) && !("ly" in d) && !("lrot" in d));
  const withKids = sanitizeObject({ ...house, children: [table] }, 0);
  assert.ok(!("lx" in withKids), "o pai continua sem locais");
  assert.ok("lx" in withKids.children[0], "só o filho ganha");
});

test("sanitize: neto usa o filho como referencial (2 m a leste da cadeira)", () => {
  // cadeira sem giro próprio: o referencial do neto é o dela, sem rotação
  const d = sanitizeObject({ ...house, children: [{ ...chair, rot: 0, children: [grandchild] }] }, 0);
  const [cadeira] = d.children;
  const [neto] = cadeira.children;
  assert.ok(approx(neto.lx, 2), `lx=${neto.lx}`);
  assert.ok(approx(neto.ly, 0), `ly=${neto.ly}`);
  // o neto não herda a local da cadeira: 2 m, não 7 m
  assert.ok(neto.lx < 3);
});

test("sanitize: filho novo (com locais) carrega com as mesmas absolutas", () => {
  const withLocal = { ...chair, lx: 5, ly: 0, lrot: 0.3 };
  const d = sanitizeObject({ ...house, children: [withLocal] }, 0);
  const [cadeira] = d.children;
  assert.equal(cadeira.cx, chair.cx);
  assert.equal(cadeira.cy, chair.cy);
  assert.equal(cadeira.rot, 0.3);
  assert.ok(approx(cadeira.lx, 5));
  assert.ok(approx(cadeira.lrot, 0.3));
});

test("sanitize: muro filho ganha locais do centro e mantém os pts", () => {
  const d = sanitizeObject({ ...house, children: [wallChild] }, 0);
  const [muro] = d.children;
  assert.ok(approx(muro.lx, 4), `lx=${muro.lx}`);
  assert.ok(approx(muro.ly, 0));
  assert.deepEqual(muro.pts, [[-2, 0], [2, 0]], "pts são locais ao centro do muro — não mudam");
});

test("addChildToParent: o filho novo já nasce com locais", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  state.drawings.push(sanitizeObject({ ...house }, 0));
  const res = addChildToParent(state, "obj-casa", chair, { sanitizeObject, maxObjects: MAX_OBJECTS });
  assert.equal(res.ok, true);
  assert.ok(approx(res.child.lx, 5), `lx=${res.child.lx}`);
  assert.ok(approx(res.child.lrot, 0.3));
});

// ---------------------------------------------------------------------------
// 3. Save — round-trip, Diadema e migração persistida
// ---------------------------------------------------------------------------

test("save: exportar → importar preserva filhos E locais", () => {
  const first = wiredStore();
  first.store.applyPayload(payloadWith([{ ...house, children: [table, chair] }]));
  const exported = first.store.buildSavePayload();
  const json = JSON.parse(JSON.stringify(exported));
  assert.equal(json.drawings[0].children.length, 2);
  assert.ok(approx(json.drawings[0].children[1].lx, 5), "a local viaja no save");

  const second = wiredStore();
  second.store.applyPayload(json);
  const [cadeira] = second.state.drawings[0].children.filter((c) => c.id === "obj-cadeira");
  assert.equal(cadeira.cx, chair.cx);
  assert.ok(approx(cadeira.lx, 5));
  assert.ok(approx(cadeira.lrot, 0.3));
});

test("save: diadema-povoamento.json importa limpo (146, sem filhos, sem lx)", { skip: !existsSync(join(root, "..", "diadema-povoamento.json")) ? "arquivo de povoamento fora da árvore de testes" : false }, () => {
  const path = join(root, "..", "diadema-povoamento.json");
  const json = JSON.parse(readFileSync(path, "utf-8"));
  const { state, store } = wiredStore();
  store.applyPayload(JSON.parse(JSON.stringify(json)));
  assert.equal(state.drawings.length, 146);
  assert.equal(countObjects(state.drawings), 146);
  assert.ok(state.drawings.every((d) => !("children" in d) && !("lx" in d)));
});

test("save: save antigo migra na leitura e o próximo save já traz as locais", () => {
  const { state, store } = wiredStore();
  // save antigo: filhos só com absolutas, sem lx/ly/lrot
  store.applyPayload(payloadWith([{ ...house, children: [table, chair] }]));
  const [cadeira] = state.drawings[0].children.filter((c) => c.id === "obj-cadeira");
  assert.ok(approx(cadeira.lx, 5), "migrou na leitura");
  const saved = JSON.parse(JSON.stringify(store.buildSavePayload()));
  assert.ok(approx(saved.drawings[0].children[1].lx, 5), "o save seguinte persiste a local");
  assert.equal(saved.drawings[0].children[1].cx, chair.cx, "a absoluta continua no save");
});

// ---------------------------------------------------------------------------
// 4. Seguir o pai (puro)
// ---------------------------------------------------------------------------

test("seguir: mover o pai translada os filhos; locais intactas", () => {
  const state = { drawings: [houseWithKids()] };
  const parent = state.drawings[0];
  const before = parent.children.map((c) => ({ id: c.id, lx: c.lx, ly: c.ly, lrot: c.lrot }));
  // arrasta a casa 10 m para leste e 6 m para o norte
  parent.cx += 10 / METERS_PER_DEG_LON;
  parent.cy += 6 / METERS_PER_DEG_LAT;
  syncAfterMove(state, [parent]);
  const [mesa, cadeira] = parent.children;
  assert.ok(approx(mesa.cx, CX + 10 / METERS_PER_DEG_LON, 1e-9));
  assert.ok(approx(mesa.cy, CY + 6 / METERS_PER_DEG_LAT, 1e-9));
  assert.ok(approx(cadeira.cx, chair.cx + 10 / METERS_PER_DEG_LON, 1e-9));
  assert.ok(approx(cadeira.cy, chair.cy + 6 / METERS_PER_DEG_LAT, 1e-9));
  parent.children.forEach((c, i) => {
    assert.deepEqual([c.lx, c.ly, c.lrot], [before[i].lx, before[i].ly, before[i].lrot], "a local não muda no movimento");
  });
});

test("seguir: girar o pai 90° gira os filhos ao redor do centro dele", () => {
  const state = { drawings: [houseWithKids()] };
  const parent = state.drawings[0];
  parent.rot = Math.PI / 2;
  syncAfterMove(state, [parent]);
  const [mesa, cadeira] = parent.children;
  // a mesa estava no centro: continua no centro, girada junto
  assert.ok(approx(mesa.cx, CX, 1e-9));
  assert.ok(approx(mesa.cy, CY, 1e-9));
  assert.ok(approx(mesa.rot, Math.PI / 2, 1e-9), "o giro relativo (0) soma ao do pai");
  // a cadeira estava 5 m a leste: agora está 5 m ao NORTE
  assert.ok(approx(cadeira.cx, CX, 1e-9), `cx=${cadeira.cx}`);
  assert.ok(approx(cadeira.cy, CY + 5 / METERS_PER_DEG_LAT, 1e-9), `cy=${cadeira.cy}`);
  assert.ok(approx(cadeira.rot, Math.PI / 2 + 0.3, 1e-9), "rot = pai + lrot");
  assert.ok(approx(cadeira.lx, 5), "a local não muda no giro");
  assert.ok(approx(cadeira.ly, 0));
});

test("seguir: mover o filho direto e depois o pai parte da local nova", () => {
  const state = { drawings: [houseWithKids()] };
  const parent = state.drawings[0];
  const [mesa] = parent.children;
  // arrasta a mesa 2 m para o norte, direto
  mesa.cy += 2 / METERS_PER_DEG_LAT;
  syncAfterMove(state, [mesa]);
  assert.ok(approx(mesa.ly, 2), `ly=${mesa.ly} depois do arrasto direto`);
  // agora arrasta a casa 10 m para leste: a mesa vai junto, 2 m ao norte do centro
  parent.cx += 10 / METERS_PER_DEG_LON;
  syncAfterMove(state, [parent]);
  assert.ok(approx(mesa.cx, CX + 10 / METERS_PER_DEG_LON, 1e-9));
  assert.ok(approx(mesa.cy, CY + 2 / METERS_PER_DEG_LAT, 1e-9));
  assert.ok(approx(mesa.ly, 2), "a local nova sobrevive ao movimento do pai");
});

test("seguir: neto segue o filho que segue o pai (dois níveis)", () => {
  // cadeira sem giro próprio, para a local do neto ser (2, 0) exata
  const state = { drawings: [sanitizeObject({ ...house, children: [{ ...chair, rot: 0, children: [grandchild] }] }, 0)] };
  const parent = state.drawings[0];
  const [cadeira] = parent.children;
  const [neto] = cadeira.children;
  parent.cx += 10 / METERS_PER_DEG_LON;
  parent.rot = Math.PI / 2;
  syncAfterMove(state, [parent]);
  // cadeira: 5 m a leste → 5 m ao norte; neto: 2 m a leste DA CADEIRA → 2 m ao norte dela
  assert.ok(approx(cadeira.cy, CY + 5 / METERS_PER_DEG_LAT, 1e-9));
  assert.ok(approx(neto.cx, CX + 10 / METERS_PER_DEG_LON, 1e-9), `neto cx=${neto.cx}`);
  assert.ok(approx(neto.cy, CY + 7 / METERS_PER_DEG_LAT, 1e-9), `neto cy=${neto.cy}`);
  assert.ok(approx(neto.lx, 2), "a local do neto não muda");
});

test("seguir: muro filho acompanha o pai (pts intactos)", () => {
  const state = { drawings: [sanitizeObject({ ...house, children: [wallChild] }, 0)] };
  const parent = state.drawings[0];
  parent.cx += 10 / METERS_PER_DEG_LON;
  parent.rot = Math.PI / 2;
  syncAfterMove(state, [parent]);
  const [muro] = parent.children;
  // centro do muro: 4 m a leste → 4 m ao norte
  assert.ok(approx(muro.cx, CX + 10 / METERS_PER_DEG_LON, 1e-9));
  assert.ok(approx(muro.cy, CY + 4 / METERS_PER_DEG_LAT, 1e-9));
  assert.deepEqual(muro.pts, [[-2, 0], [2, 0]]);
});

test("seguir: token dentro NÃO se move com o pai (decisão — ver docs/PR25.md)", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  state.drawings.push(houseWithKids());
  state.tokens.push({ id: "tok-1", name: "Jotaro", type: "player", col: 10, row: 10 });
  const [col, row] = [state.tokens[0].col, state.tokens[0].row];
  const parent = state.drawings[0];
  parent.cx += 10 / METERS_PER_DEG_LON;
  syncAfterMove(state, [parent]);
  assert.equal(state.tokens[0].col, col);
  assert.equal(state.tokens[0].row, row);
  assert.equal(parent.children.length, 2, "só os desenhos filhos seguem");
});

test("seguir: findParentOf acha o pai imediato (filho e neto)", () => {
  const state = { drawings: [sanitizeObject({ ...house, children: [{ ...chair, children: [grandchild] }] }, 0)] };
  assert.equal(findParentOf(state, "obj-cadeira").id, "obj-casa");
  assert.equal(findParentOf(state, "obj-neto").id, "obj-cadeira");
  assert.equal(findParentOf(state, "obj-casa"), null);
  assert.equal(findParentOf(state, "obj-inexistente"), null);
});

test("seguir: resolveChildAbsolute se autocura quando o filho não tem locais", () => {
  const parent = { ...house };
  const raw = { ...chair };
  delete raw.lx; delete raw.ly; delete raw.lrot;
  const out = resolveChildAbsolute(parent, raw);
  assert.ok(approx(out.lx, 5), "derivou a local da absoluta");
  assert.ok(approx(out.cx, chair.cx, 1e-9), "a absoluta não mudou");
});

test("seguir: snapshot + escala proporcional no redimensionamento", () => {
  const parent = houseWithKids();
  const snap = snapshotChildrenLocal(parent);
  assert.equal(snap.length, 2);
  const [, cadeira] = parent.children;
  const hxBefore = cadeira.hx, hyBefore = cadeira.hy; // 0,75: o sanitize impõe MIN_HALF
  // a casa dobra de tamanho em x (7,5 → 15) e cresce 2x em y
  parent.hx = 15;
  parent.hy = 15;
  scaleChildrenFromSnapshot(parent, snap, 7.5, 7.5);
  assert.ok(approx(cadeira.lx, 10), `lx=${cadeira.lx} (5 m × 2)`);
  assert.ok(approx(cadeira.ly, 0));
  assert.ok(approx(cadeira.cx, CX + 10 / METERS_PER_DEG_LON, 1e-9));
  assert.equal(cadeira.hx, hxBefore, "o tamanho do filho NÃO muda");
  assert.equal(cadeira.hy, hyBefore);
  // escalar de novo a partir da MESMA foto não acumula
  parent.hx = 15;
  scaleChildrenFromSnapshot(parent, snap, 7.5, 7.5);
  assert.ok(approx(parent.children[1].lx, 10), "segunda escala a partir da foto não duplica");
});

// ---------------------------------------------------------------------------
// 5. Mesa real — build / gizmo / histórico
// ---------------------------------------------------------------------------

test("build: arrastar a casa A→B leva a mesa junto AO VIVO; Ctrl+Z volta as duas", () => {
  const ctx = makeInteriorCtx();
  const { state, build, gizmo, hist } = ctx;
  state.drawings.push(houseWithKids());
  gizmo.setObjSelection(["obj-casa"]);
  build.setDrawMode("select");
  const down = mapEvent({ point: { x: 145, y: 215 }, lngLat: { lng: CX, lat: CY } });
  assert.equal(build.beginDraw(down), true);
  build.updateDraw(mapEvent({ point: { x: 155, y: 215 }, lngLat: { lng: CX + 0.0001, lat: CY } }));
  const [mesa, cadeira] = state.drawings[0].children;
  assert.ok(approx(mesa.cx, CX + 0.0001, 1e-9), "a mesa já se moveu durante o arrasto");
  assert.ok(approx(cadeira.cx, chair.cx + 0.0001, 1e-9));
  assert.ok(approx(cadeira.lx, 5), "a local não muda no arrasto");
  build.finishDraw(mapEvent({}));
  assert.equal(state.history.length, 1, "o arrasto empilhou uma ação");
  hist.undoMove();
  const [mesaA, cadeiraA] = state.drawings[0].children;
  assert.ok(approx(state.drawings[0].cx, CX, 1e-9), "a casa voltou a A");
  assert.ok(approx(mesaA.cx, CX, 1e-9), "a mesa voltou a A junto");
  assert.ok(approx(cadeiraA.cx, chair.cx, 1e-9));
  hist.redoMove();
  assert.ok(approx(state.drawings[0].cx, CX + 0.0001, 1e-9), "refazer volta a B");
  assert.ok(approx(state.drawings[0].children[0].cx, CX + 0.0001, 1e-9));
});

test("gizmo: alça de borda escala os filhos proporcionalmente (tamanho do filho intacto)", () => {
  const ctx = makeCtx();
  const { state, gizmo, map } = ctx;
  map.pitch = 55;
  const parent = houseWithKids();
  state.drawings.push(parent);
  gizmo.selectObject("obj-casa");
  const edge = gizmo._debug.gizmo.find((g) => g.kind === "edge" && g.axis === "x" && g.side === 1);
  const el = edge.el;
  const cen = map.project([parent.cx, parent.cy]);
  el.fire("pointerdown", { button: 0, clientX: cen.x, clientY: cen.y, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  el.fire("pointermove", { clientX: cen.x + 10, clientY: cen.y, pointerId: 1 });
  const newHx = parent.hx;
  assert.ok(newHx > 7.5, "a casa cresceu");
  const [, cadeira] = parent.children;
  const hxBefore = 0.75; // o sanitize impõe MIN_HALF ao hx 0,5 da cadeira
  // a local escalou com a casa: 5 m × (hx novo / 7,5)
  assert.ok(approx(cadeira.lx, 5 * (newHx / 7.5), 1e-6), `lx=${cadeira.lx}, hx=${newHx}`);
  // e a absoluta é a local resolvida no pai novo
  const expect = toAbsoluteCoords(parent, cadeira.lx, cadeira.ly, cadeira.lrot);
  assert.ok(approx(cadeira.cx, expect.cx, 1e-9));
  assert.ok(approx(cadeira.cy, expect.cy, 1e-9));
  assert.equal(cadeira.hx, hxBefore, "a cadeira não cresceu junto");
  el.fire("pointerup", {});
});

test("gizmo: roda gira a casa 90° e a cadeira vai para o norte dela", () => {
  const ctx = makeCtx();
  const { state, gizmo, doc, map } = ctx;
  state.drawings.push(houseWithKids());
  gizmo.selectObject("obj-casa");
  gizmo.bindWheel();
  gizmo.openWheel();
  const hit = doc.getElementById("rw-hit");
  const cen = map.project([CX, CY]);
  hit.fire("pointerdown", { button: 0, clientX: cen.x + 10, clientY: cen.y, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  hit.fire("pointermove", { clientX: cen.x, clientY: cen.y - 10, pointerId: 1 });
  const parent = state.drawings[0];
  assert.ok(Math.abs(parent.rot - Math.PI / 2) < 0.05);
  const [, cadeira] = parent.children;
  assert.ok(approx(cadeira.cx, CX, 1e-6), `cx=${cadeira.cx}`);
  assert.ok(approx(cadeira.cy, CY + 5 / METERS_PER_DEG_LAT, 1e-6), `cy=${cadeira.cy}`);
  assert.ok(approx(cadeira.rot, Math.PI / 2 + 0.3, 0.05));
  assert.ok(approx(cadeira.lx, 5), "a local não muda no giro");
  hit.fire("pointerup", {});
});

test("gizmo: roda com pai + filho selecionados move o filho UMA vez (não duas)", () => {
  const ctx = makeCtx();
  const { state, gizmo, doc, map } = ctx;
  state.drawings.push(houseWithKids());
  gizmo.setObjSelection(["obj-casa", "obj-cadeira"]);
  gizmo.bindWheel();
  gizmo.openWheel();
  const hit = doc.getElementById("rw-hit");
  // o giro é ao redor do CENTRO DO GRUPO (casa + cadeira): os
  // eventos partem dele, não do centro da casa
  const groupCx = (CX + (CX + DX5)) / 2;
  const gcen = map.project([groupCx, CY]);
  hit.fire("pointerdown", { button: 0, clientX: gcen.x + 10, clientY: gcen.y, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  hit.fire("pointermove", { clientX: gcen.x, clientY: gcen.y - 10, pointerId: 1 });
  const parent = state.drawings[0];
  const [, cadeira] = parent.children;
  // giro de ~90° ao redor do centro do grupo: a cadeira gira UMA vez
  // (se o pai a arrastasse de novo, ela estaria ~5 m mais longe).
  const ox = (CX + DX5 - groupCx) * METERS_PER_DEG_LON; // +2,5 m
  const oy = 0;
  const delta = Math.PI / 2;
  const expectCx = groupCx + (ox * Math.cos(delta) - oy * Math.sin(delta)) / METERS_PER_DEG_LON;
  const expectCy = CY + (ox * Math.sin(delta) + oy * Math.cos(delta)) / METERS_PER_DEG_LAT;
  assert.ok(Math.abs(parent.rot - Math.PI / 2) < 0.05);
  assert.ok(Math.abs(cadeira.cx - expectCx) < 1e-4, `cx=${cadeira.cx} esperado ${expectCx}`);
  assert.ok(Math.abs(cadeira.cy - expectCy) < 1e-4, `cy=${cadeira.cy} esperado ${expectCy}`);
  // e a local da cadeira foi recalculada a partir da posição nova (não da antiga)
  const local = childLocalCoords(parent, cadeira);
  assert.ok(approx(cadeira.lx, local.lx, 1e-6));
  assert.ok(approx(cadeira.ly, local.ly, 1e-6));
  hit.fire("pointerup", {});
});

test("build: duplicar a casa leva os filhos para a posição relativa certa", () => {
  const ctx = makeInteriorCtx();
  const { state, build, gizmo } = ctx;
  state.drawings.push(houseWithKids());
  gizmo.selectObject("obj-casa");
  build.duplicateSelected();
  assert.equal(state.drawings.length, 2);
  const [orig, copy] = state.drawings;
  assert.equal(copy.children.length, 2);
  assert.notEqual(copy.children[1].id, "obj-cadeira", "ids novos");
  // locais preservadas; absolutas rederivadas no centro novo
  assert.ok(approx(copy.children[1].lx, 5));
  const expect = toAbsoluteCoords(copy, 5, 0, 0.3);
  assert.ok(approx(copy.children[1].cx, expect.cx, 1e-9));
  assert.ok(approx(copy.children[1].cy, expect.cy, 1e-9));
  // o original não se moveu
  assert.equal(orig.children[1].cx, chair.cx);
});

test("build: duplicar o filho dentro do interior acerta a local da cópia", () => {
  const ctx = makeInteriorCtx();
  const { state, build, gizmo, interiors } = ctx;
  state.drawings.push(houseWithKids());
  interiors.enterInterior("obj-casa");
  gizmo.selectObject("obj-cadeira");
  build.duplicateSelected();
  const kids = state.drawings[0].children;
  assert.equal(kids.length, 3, "a cópia virou filha da casa");
  assert.equal(state.drawings.length, 1, "nada foi para a cidade");
  const copy = kids.find((c) => c.id !== "obj-mesa" && c.id !== "obj-cadeira");
  assert.ok(copy, "a cópia existe");
  // a cópia foi deslocada (dx, dy) da original e a local foi recalculada
  assert.ok(copy.cx !== chair.cx || copy.cy !== chair.cy, "a cópia mudou de lugar");
  const local = childLocalCoords(state.drawings[0], copy);
  assert.ok(approx(copy.lx, local.lx, 1e-6), `lx=${copy.lx} esperado ${local.lx}`);
  assert.ok(approx(copy.ly, local.ly, 1e-6));
  // e a cópia está no lugar certo: absoluta = original + deslocamento da duplicação
  const expect = toAbsoluteCoords(state.drawings[0], copy.lx, copy.ly, copy.lrot);
  assert.ok(approx(copy.cx, expect.cx, 1e-9));
  assert.ok(approx(copy.cy, expect.cy, 1e-9));
});

test("build: girar a casa pelo campo do painel leva os filhos junto", () => {
  const ctx = makeInteriorCtx();
  const { state, build, gizmo, doc } = ctx;
  state.drawings.push(houseWithKids());
  gizmo.selectObject("obj-casa");
  build.bindBuildEvents();
  const rotEl = doc.getElementById("obj-rot");
  rotEl.value = "90";
  rotEl.fire("change", {});
  const parent = state.drawings[0];
  assert.ok(approx(parent.rot, Math.PI / 2, 1e-9));
  const [, cadeira] = parent.children;
  assert.ok(approx(cadeira.cx, CX, 1e-9));
  assert.ok(approx(cadeira.cy, CY + 5 / METERS_PER_DEG_LAT, 1e-9));
  assert.ok(approx(cadeira.lx, 5), "a local não muda");
});

test("history: snapshot com filhos guarda locais; desfazer volta pai + filhos", () => {
  const region = getRegion("diadema");
  const state = createState(region, {});
  state.drawings.push(houseWithKids());
  const hist = createHistory({ state, hooks: {} });
  const before = JSON.parse(JSON.stringify(state.drawings));
  const parent = state.drawings[0];
  parent.cx += 10 / METERS_PER_DEG_LON;
  syncAfterMove(state, [parent]);
  const pushed = hist.pushDrawingsHistory(before);
  assert.equal(pushed, true);
  hist.undoMove();
  assert.ok(approx(state.drawings[0].cx, CX, 1e-9));
  assert.ok(approx(state.drawings[0].children[1].cx, chair.cx, 1e-9));
  assert.ok(approx(state.drawings[0].children[1].lx, 5), "a local voltou junto");
  hist.redoMove();
  assert.ok(approx(state.drawings[0].cx, CX + 10 / METERS_PER_DEG_LON, 1e-9));
  assert.ok(approx(state.drawings[0].children[1].cx, chair.cx + 10 / METERS_PER_DEG_LON, 1e-9));
});

test("render: visibleDrawings continua achando pai + filhos (sem regressão PR 21)", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  const runtime = createRuntime(region);
  state.drawings.push(houseWithKids());
  const interiors = createInteriors({ state, geo, region, runtime, hooks: {} });
  assert.equal(getObject(state, "obj-cadeira").id, "obj-cadeira");
  interiors.enterInterior("obj-casa");
  assert.deepEqual(interiors.visibleDrawings().map((d) => d.id), ["obj-casa", "obj-mesa", "obj-cadeira"]);
  assert.equal(findParent(state, "obj-casa").children.length, 2);
});
