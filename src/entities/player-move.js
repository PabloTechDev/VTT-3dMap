/**
 * Xandre — src/entities/player-move.js
 * PR 40 (movimentação individual dos personagens)
 *
 * O mestre vincula um token a um jogador da sala
 * (`token.ownerUid`, salvo na campanha — um token por jogador,
 * revincular substitui) e esse jogador movimenta só o token
 * dele: WASD/setas no computador, joystick virtual de quatro
 * direções no celular, arrastar o token (ou a fichinha dele no
 * veículo) e clicar no destino/veículo.
 *
 * Arquitetura (sem nó novo no Firebase, sem passo no console):
 * o jogador NÃO escreve o estado do mapa (a aba dele nunca
 * grava o save). Ele grava uma INTENÇÃO em
 * `chats/move_{uid}/intent` — a regra atual
 * (`chats/$c.contains(auth.uid)`) só deixa o dono escrever no
 * próprio nó, e a leitura da sala é de qualquer autenticado.
 * O mestre escuta a intenção de cada jogador, valida aqui
 * (token é dele? destino dentro da visão? é o piloto?) e
 * aplica no estado autoritativo, que volta para todos pelo
 * broadcast de sempre (`state`/`cars`). No aparelho do
 * jogador a mesma validação roda antes, otimista, para a
 * resposta ser imediata; a reconciliação (`reconcilePayload`)
 * segura a posição local enquanto o `moveSeq` confirmado pelo
 * mestre não alcança o último enviado — sem "borracha".
 *
 * Veículos: o primeiro jogador a entrar é o piloto (menor
 * `boardedAt` entre os ocupantes vinculados); os demais são
 * passageiros. Passageiro que tenta andar sai do veículo na
 * direção pedida. O piloto dirige como num automóvel real
 * (PR 41 + PR 55): W avança na frente atual, S recua sem
 * virar a frente, A/D giram a frente gradualmente avançando
 * em arco (toque = poucos graus, segurar acelera até o
 * teto; em ré, como volante) — nunca desliza de lado (ver
 * `driveCommand` e `vehicles.js`). Ele sai arrastando a
 * fichinha dele para fora ou clicando fora; o controle passa
 * na hora para o próximo ocupante vinculado. O mestre continua
 * podendo mover qualquer token e dirigir qualquer veículo
 * selecionado: enquanto ele dirige um veículo, as intenções
 * de direção do piloto daquele veículo são ignoradas (o
 * mestre manda), e voltam a valer quando ele solta.
 */

"use strict";

import { CELL_METERS, METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../config/constants.js";
import { tokenPosition } from "../core/geo.js";
import { isCellInFov } from "../map/vision-fog.js";
import { getObject, localToLngLat } from "./objects.js";
import { findParentOf, isPointInsideParent } from "./interiors.js";
import { isVehicle, VEHICLE_SPEC } from "./specs.js";

/** Tecla → direção (WASD e setas, os dois valem). */
export const MOVE_KEY_DIRS = {
  w: "up", arrowup: "up",
  s: "down", arrowdown: "down",
  a: "left", arrowleft: "left",
  d: "right", arrowright: "right",
};
/** Direção → passo no grid (a pé: norte é +row, como no WASD do mestre). */
export const DIR_STEPS = {
  up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0],
};
/** Direção do joystick/teclado → tecla de direção do veículo. */
export const DIR_DRIVE_KEYS = { up: "w", down: "s", left: "a", right: "d" };

/** Token vinculado a um jogador (ou null). Pura. */
export function linkedTokenFor(state, uid) {
  if (!uid) return null;
  return state.tokens.find((t) => t.ownerUid === uid) || null;
}

/**
 * Vincula `tokenId` ao jogador `uid` (ou desvincula com
 * `uid` vazio). Um token por jogador: qualquer outro token
 * do mesmo jogador perde o vínculo na hora. Devolve o token
 * ou null se ele não existe. Pura sobre o estado.
 */
export function assignTokenOwner(state, tokenId, uid) {
  const token = state.tokens.find((t) => t.id === tokenId);
  if (!token) return null;
  const owner = typeof uid === "string" && uid ? uid.slice(0, 128) : null;
  if (owner) {
    for (const t of state.tokens) {
      if (t !== token && t.ownerUid === owner) t.ownerUid = null;
    }
  }
  token.ownerUid = owner;
  return token;
}

/**
 * Piloto de um veículo: o ocupante VINCULADO que entrou
 * primeiro (menor `boardedAt`; saves antigos sem o campo
 * valem 0 e desempatam pela ordem dos tokens). Sem ocupante
 * vinculado, ninguém pilota pelo jogador — o mestre dirige
 * selecionando o veículo, como sempre. Pura.
 */
export function vehicleDriver(state, car) {
  if (!car) return null;
  let best = null;
  for (const t of state.tokens) {
    if (t.inCar !== car.id || !t.ownerUid) continue;
    const at = Number.isFinite(Number(t.boardedAt)) ? Number(t.boardedAt) : 0;
    if (!best || at < best.at) best = { token: t, at };
  }
  return best ? best.token : null;
}

export function isVehicleDriver(state, token) {
  if (!token || !token.inCar) return false;
  const car = getObject(state, token.inCar);
  const driver = vehicleDriver(state, car);
  return !!driver && driver.id === token.id;
}

/** Normaliza um ângulo para [-π, π]. Pura. */
export function normalizeAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * Comando de direção de um veículo funcional (PR 41 + PR 55),
 * como num automóvel real: `steer` é o lado do volante
 * (+1 = esquerda, -1 = direita, 0 = manter) e `throttle` é
 * o deslocamento longitudinal (+1 avança na frente atual,
 * -1 recua). A/D sozinhos também avançam; A+D se cancelam
 * no giro e avançam reto; S tem prioridade de ré quando
 * combinado com A/D (volante em ré: o arco sai ao contrário,
 * ver `vehicles.js`); W+S sem giro não anda. Não há vetor
 * lateral: quem gira (gradual, PR 55) e desloca é
 * `vehicles.js`, em arco, usando `spec.speed`. Pura.
 */
export function driveCommand(keys) {
  const set = new Set(keys || []);
  const steer = set.has("a") === set.has("d") ? 0 : set.has("a") ? 1 : -1;
  const throttle = set.has("s")
    ? set.has("w") && !steer
      ? 0
      : -1
    : set.has("w") || steer || (set.has("a") && set.has("d"))
      ? 1
      : 0;
  return { steer, throttle };
}

/**
 * O jogador vê esta célula agora? Mesma regra da visão dele
 * (PRs 19/22): FOV dinâmico atual ou poste aceso; com o FOV
 * dinâmico desligado (opt-out), a névoa de exploração antiga.
 * Vale igual no cliente do jogador e na validação do mestre
 * (por isso não depende de `state.viewMode`). Pura.
 */
export function canPlayerSeeCell(state, geo, col, row, poleLit) {
  if (col < 0 || row < 0 || col >= geo.cols || row >= geo.rows) return false;
  if (poleLit && poleLit[geo.cellIndex(col, row)] === 1) return true;
  if (!state.visionFog || state.visionFog.dynamicFov !== false) {
    return isCellInFov(state, geo, col, row);
  }
  return state.explored[geo.cellIndex(col, row)] === 1;
}

const INTENT_KINDS = new Set(["step", "drag", "board", "exit", "drive"]);

/** Saneia uma intenção vinda da rede (nunca confia no cliente). */
export function sanitizeMoveIntent(raw) {
  if (!raw || typeof raw !== "object" || !INTENT_KINDS.has(raw.kind)) return null;
  const seq = Number(raw.seq);
  if (!Number.isFinite(seq) || seq <= 0) return null;
  const out = { kind: raw.kind, seq: Math.floor(seq) };
  // PR 55: interior onde a câmera do jogador está (id do pai)
  // — é o que deixa o MESTRE validar embarque/desembarque lá
  // dentro e recusar dirigir/andar, sem depender da câmera
  // dele. Cliente antigo sem o campo: `null`, como antes.
  if (typeof raw.interior === "string" && raw.interior)
    out.interior = raw.interior.slice(0, 128);
  if (raw.kind === "step") {
    const dx = Math.sign(Number(raw.dx) || 0);
    const dy = Math.sign(Number(raw.dy) || 0);
    if (Math.abs(dx) + Math.abs(dy) !== 1) return null;
    out.dx = dx;
    out.dy = dy;
  } else if (raw.kind === "drag" || raw.kind === "exit") {
    const col = Number(raw.col), row = Number(raw.row);
    if (!Number.isFinite(col) || !Number.isFinite(row)) return null;
    out.col = Math.floor(col);
    out.row = Math.floor(row);
    if (Number.isFinite(Number(raw.lng)) && Number.isFinite(Number(raw.lat))) {
      out.lng = Number(raw.lng);
      out.lat = Number(raw.lat);
    }
  } else if (raw.kind === "board") {
    if (typeof raw.carId !== "string" || !raw.carId) return null;
    out.carId = raw.carId.slice(0, 128);
  } else if (raw.kind === "drive") {
    const keys = Array.isArray(raw.keys) ? raw.keys.filter((k) => ["w", "a", "s", "d"].includes(k)) : [];
    out.keys = [...new Set(keys)];
  }
  return out;
}

export function createPlayerMove({ state, geo, runtime = {}, env = {}, hooks = {}, deps = {} } = {}) {
  if (!state || !geo) throw new Error("createPlayerMove({ state, geo }): state e geo são obrigatórios.");
  const doc = hooks.document !== undefined ? hooks.document : typeof document !== "undefined" ? document : null;
  const win = hooks.window !== undefined ? hooks.window : typeof window !== "undefined" ? window : null;
  const getEl = hooks.getEl || ((id) => (doc ? doc.getElementById(id) : null));
  const nowFn = hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const setTimeoutFn = hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutFn = hooks.clearTimeout || ((id) => clearTimeout(id));
  const setIntervalFn = hooks.setInterval || ((fn, ms) => setInterval(fn, ms));
  const clearIntervalFn = hooks.clearInterval || ((id) => clearInterval(id));
  const notify = hooks.notify || (() => {});
  const vehicles = () => deps.vehicles || null;
  const cloud = () => hooks.cloud || null;
  const poleLit = () => runtime.poleLit || null;

  let seq = 0;
  let pendingSeq = 0; // último seq enviado e ainda não confirmado pelo mestre
  let pendingTokenId = null;
  const heldDirs = new Set();
  let repeatTimer = null;
  let driveHeartbeat = null;
  let bound = false;
  let drag = null; // { tokenId, startX, startY, moved, chip }
  let statusTimer = null;

  const myUid = () => {
    const c = cloud();
    return c && c.uid ? c.uid : null;
  };
  const myToken = () => linkedTokenFor(state, myUid());
  const isMyToken = (id) => {
    const t = myToken();
    return !!t && t.id === id;
  };

  function roleOf(token) {
    if (!token) return null;
    if (token.inPortal) return "portal";
    if (!token.inCar) return "foot";
    return isVehicleDriver(state, token) ? "driver" : "passenger";
  }

  /**
   * PR 41: sem dica permanente acima do joystick (atrapalhava
   * ver o token). O status só aparece para uma recusa/motivo
   * pontual e some sozinho em 2,5 s.
   */
  function setStatus(text) {
    const el = getEl("move-status");
    if (statusTimer) clearTimeoutFn(statusTimer);
    statusTimer = null;
    if (el) el.textContent = text || "";
    if (text) {
      statusTimer = setTimeoutFn(() => {
        statusTimer = null;
        const current = getEl("move-status");
        if (current) current.textContent = "";
      }, 2500);
    }
  }

  /** Joystick: só na visão do jogador com token vinculado. */
  function refreshUI() {
    const box = getEl("move-joystick");
    if (!box) return;
    const token = env.playersMode ? myToken() : null;
    box.hidden = !token;
    if (!token) return;
    box.querySelectorAll("[data-move-dir]").forEach((b) => {
      b.classList.toggle("held", heldDirs.has(b.dataset.moveDir));
    });
  }

  function refreshAfterMove() {
    if (typeof hooks.syncTokenMarkers === "function") hooks.syncTokenMarkers();
    const v = vehicles();
    if (v && typeof v.syncCarBadges === "function") v.syncCarBadges();
    if (v && typeof v.refreshCars === "function") v.refreshCars();
    if (typeof hooks.drawVisionFogSoon === "function") hooks.drawVisionFogSoon();
    refreshUI();
  }

  function persist() {
    if (typeof hooks.persistState === "function") hooks.persistState();
  }

  // ---------- aplicação de uma intenção (jogador otimista / mestre autoritativo) ----------
  function moveFootTo(token, col, row, lngLat) {
    const c = geo.clampCell(col, row);
    if (state.snapToGrid) {
      if (typeof hooks.moveTokenToCell === "function") {
        return !!hooks.moveTokenToCell(token, c.col, c.row, { quiet: true });
      }
      token.col = c.col;
      token.row = c.row;
      token.freeCoords = null;
      return true;
    }
    const target = lngLat
      ? geo.clampLngLat(lngLat.lng, lngLat.lat)
      : geo.cellToCenter(c.col, c.row);
    token.freeCoords = target;
    const cell = geo.lngLatToCell(target[0], target[1]);
    if (cell) {
      token.col = cell.col;
      token.row = cell.row;
    }
    return true;
  }

  function exitTo(token, col, row, lngLat) {
    const v = vehicles();
    const c = geo.clampCell(col, row);
    const center = geo.cellToCenter(c.col, c.row);
    const ll = lngLat || { lng: center[0], lat: center[1] };
    if (token.inCar && v && typeof v.exitCar === "function") {
      v.exitCar([token], c, ll, { quiet: true, keepSelection: true });
      return true;
    }
    token.inCar = null;
    token.inPortal = null;
    token.boardedAt = null;
    return moveFootTo(token, c.col, c.row, ll);
  }

  /**
   * Valida e aplica a intenção no estado local. Devolve
   * `{ ok }` ou `{ ok: false, reason }` com motivo legível.
   * Quem chama decide persistir/broadcast (mestre) ou só
   * redesenhar (jogador otimista — persist dele é no-op).
   */
  /** O desenho `id` está dentro do interior `ancestorId` (filho ou neto)? */
  function isInsideAncestor(id, ancestorId) {
    let cur = id;
    for (let depth = 0; depth < 4 && cur; depth++) {
      const parent = findParentOf(state, cur);
      if (!parent) return false;
      if (parent.id === ancestorId) return true;
      cur = parent.id;
    }
    return false;
  }

  function applyIntent(token, intent) {
    if (!token) return { ok: false, reason: "Nenhum token vinculado a você. Peça ao mestre para vincular." };
    // PR 55 — interior: embarcar/desembarcar no veículo
    // guardado lá dentro PODE; dirigir e andar a pé NÃO (a
    // recusa de sempre, agora só para movimento). No aparelho
    // do jogador o interior vem da câmera dele; no mestre,
    // do campo `interior` da intenção (a câmera do mestre
    // não manda na validação do jogador).
    const localInside =
      env.playersMode &&
      typeof hooks.isInsideInterior === "function" &&
      hooks.isInsideInterior();
    const localParent =
      localInside && typeof hooks.interiorParent === "function"
        ? hooks.interiorParent()
        : null;
    const interiorId = env.playersMode
      ? localParent
        ? localParent.id
        : localInside
          ? "__inside__"
          : null
      : intent.interior || null;
    const interiorParent = interiorId && interiorId !== "__inside__"
      ? getObject(state, interiorId)
      : localParent;
    if (interiorId && intent.kind !== "board" && intent.kind !== "exit") {
      return {
        ok: false,
        reason:
          "Você está vendo um interior — dá para embarcar/desembarcar no veículo guardado, mas não dirigir nem andar aqui dentro. A movimentação volta na cidade.",
      };
    }
    const role = roleOf(token);

    if (intent.kind === "drive") {
      if (role !== "driver") return { ok: false, reason: "Só o piloto dirige. O primeiro a entrar no veículo é o piloto." };
      const car = getObject(state, token.inCar);
      if (!isVehicle(car)) return { ok: false, reason: "Veículo não encontrado." };
      if (findParentOf(state, car.id) && intent.keys.length) {
        return {
          ok: false,
          reason: `${VEHICLE_SPEC[car.type].label} está guardado num interior: dá para desembarcar, mas não dirigir lá dentro.`,
        };
      }
      if (car.faulty && intent.keys.length) {
        return { ok: false, reason: `${VEHICLE_SPEC[car.type].label} com defeito: não anda.` };
      }
      const v = vehicles();
      if (!v || typeof v.setDriveKeys !== "function") return { ok: false, reason: "Direção indisponível." };
      const ok = v.setDriveKeys(car.id, intent.keys, { source: token.ownerUid });
      return ok ? { ok: true } : { ok: false, reason: "O mestre está dirigindo este veículo agora." };
    }

    if (intent.kind === "board") {
      if (role !== "foot") return { ok: false, reason: "Saia do veículo/portal antes de entrar em outro." };
      const car = getObject(state, intent.carId);
      if (!isVehicle(car)) return { ok: false, reason: "Isso não é um veículo funcional." };
      const carParent = findParentOf(state, car.id);
      if (interiorId) {
        // Embarque lá dentro: só no veículo guardado NESTE
        // interior, e sem FOV (a visão lá dentro é total).
        const here =
          interiorId === "__inside__"
            ? !!carParent
            : isInsideAncestor(car.id, interiorId);
        if (!here)
          return { ok: false, reason: "Esse veículo não está neste interior." };
      } else if (carParent) {
        return {
          ok: false,
          reason: `${VEHICLE_SPEC[car.type].label} está guardado num interior — embarque lá dentro.`,
        };
      }
      // O centro pode cair fora do FOV mesmo com a pegada do
      // veículo visível/encostada no token (ônibus/metrô são
      // longos): basta ver centro, bordas da pegada ou estar
      // ao lado da célula central para embarcar.
      const centerCell = geo.lngLatToCell(car.cx, car.cy);
      const sampleCells = [[0, 0], [car.hx, 0], [-car.hx, 0], [0, car.hy], [0, -car.hy]]
        .map(([u, v]) => {
          const [lng, lat] = localToLngLat(car, u, v);
          return geo.lngLatToCell(lng, lat);
        })
        .filter(Boolean);
      const adjacent = centerCell &&
        Math.max(Math.abs(centerCell.col - token.col), Math.abs(centerCell.row - token.row)) <= 1;
      if (!interiorId && !adjacent && !sampleCells.some((cell) => canPlayerSeeCell(state, geo, cell.col, cell.row, poleLit()))) {
        return { ok: false, reason: "Esse veículo está fora da sua visão." };
      }
      const v = vehicles();
      if (!v || typeof v.boardCar !== "function") return { ok: false, reason: "Embarque indisponível." };
      const before = token.inCar;
      v.boardCar([token], car, { quiet: true, keepSelection: true });
      if (token.inCar === before) {
        return { ok: false, reason: `${VEHICLE_SPEC[car.type].label}: lotação máxima de ${VEHICLE_SPEC[car.type].cap}.` };
      }
      return { ok: true };
    }

    if (intent.kind === "step") {
      const [dx, dy] = [intent.dx, intent.dy];
      if (role === "driver") {
        return { ok: false, reason: "Você é o piloto: WASD/joystick dirige; arraste sua fichinha para fora para sair." };
      }
      let baseCol = token.col, baseRow = token.row;
      if (role === "passenger") {
        const car = getObject(state, token.inCar);
        const cell = car ? geo.lngLatToCell(car.cx, car.cy) : null;
        if (cell) { baseCol = cell.col; baseRow = cell.row; }
      }
      const col = baseCol + dx, row = baseRow + dy;
      if (!canPlayerSeeCell(state, geo, col, row, poleLit())) {
        return { ok: false, reason: "Fora da sua área de visão." };
      }
      if (role === "passenger" || role === "portal") {
        exitTo(token, col, row, null);
        return { ok: true };
      }
      if (!state.snapToGrid) {
        const [lng, lat] = tokenPosition(geo, token, {
          getObject: (id) => getObject(state, id),
          snapToGrid: false,
        });
        const target = geo.clampLngLat(
          lng + (dx * CELL_METERS) / METERS_PER_DEG_LON,
          lat + (dy * CELL_METERS) / METERS_PER_DEG_LAT,
        );
        token.freeCoords = target;
        const cell = geo.lngLatToCell(target[0], target[1]);
        if (cell) { token.col = cell.col; token.row = cell.row; }
        return { ok: true };
      }
      return moveFootTo(token, col, row, null)
        ? { ok: true }
        : { ok: false, reason: "Não deu para andar para aí." };
    }

    if (intent.kind === "drag" || intent.kind === "exit") {
      const lngLat = intent.lng !== undefined ? { lng: intent.lng, lat: intent.lat } : null;
      if (interiorId) {
        // Desembarque lá dentro: o destino precisa ficar
        // dentro da pegada do pai (sem FOV — visão total lá
        // dentro). Clicar fora do galpão não teleporta o
        // token para a rua.
        const center = geo.cellToCenter(intent.col, intent.row);
        const dest = lngLat || { lng: center[0], lat: center[1] };
        if (interiorParent && !isPointInsideParent(interiorParent, dest.lng, dest.lat)) {
          return {
            ok: false,
            reason: "Desembarque dentro do interior — clique num ponto lá dentro, fora do veículo.",
          };
        }
      } else {
        const curCar = token.inCar ? getObject(state, token.inCar) : null;
        if (curCar && findParentOf(state, curCar.id)) {
          return {
            ok: false,
            reason: "Esse veículo está guardado num interior — desembarque lá dentro.",
          };
        }
        if (!canPlayerSeeCell(state, geo, intent.col, intent.row, poleLit())) {
          return { ok: false, reason: "Fora da sua área de visão — o token fica onde está." };
        }
      }
      if (role === "passenger" || role === "driver" || role === "portal") {
        exitTo(token, intent.col, intent.row, lngLat);
        return { ok: true };
      }
      return moveFootTo(token, intent.col, intent.row, lngLat)
        ? { ok: true }
        : { ok: false, reason: "Não deu para mover para aí." };
    }

    return { ok: false, reason: "Movimento desconhecido." };
  }

  // ---------- jogador: enviar intenção (otimista + rede) ----------
  function sendIntent(kind, data = {}) {
    const token = myToken();
    if (!token) {
      setStatus("Nenhum token vinculado a você. Peça ao mestre para vincular.");
      return false;
    }
    // PR 41: `seq` não pode reiniciar em 1 a cada reload — o
    // token guarda o último `moveSeq` confirmado pelo mestre e
    // o listener dele ignora intenções com seq menor/igual.
    // Sem isto, embarcar depois de recarregar era otimista no
    // aparelho e sumia no broadcast seguinte (sem chip/piloto).
    seq = Math.max(seq, Number(token.moveSeq) || 0);
    // PR 55: a intenção carrega o interior da câmera do
    // jogador (se houver) para o mestre validar igual.
    const parent =
      typeof hooks.isInsideInterior === "function" &&
      hooks.isInsideInterior() &&
      typeof hooks.interiorParent === "function"
        ? hooks.interiorParent()
        : null;
    const intent = sanitizeMoveIntent({
      kind,
      seq: seq + 1,
      interior: parent ? parent.id : null,
      ...data,
    });
    if (!intent) return false;
    const res = applyIntent(token, intent);
    if (!res.ok) {
      setStatus(res.reason);
      refreshAfterMove();
      return false;
    }
    seq = intent.seq;
    pendingSeq = intent.seq;
    pendingTokenId = token.id;
    const c = cloud();
    if (c && typeof c.sendMoveIntent === "function") {
      const sent = c.sendMoveIntent(intent);
      if (sent && typeof sent.catch === "function") {
        sent.catch((err) => {
          setStatus(`Movimento não enviado (${err && err.message ? err.message : err}).`);
        });
      }
    }
    refreshAfterMove();
    return true;
  }

  function driveKeysFromHeld() {
    return [...heldDirs].map((d) => DIR_DRIVE_KEYS[d]).filter(Boolean);
  }

  function syncDrive() {
    const token = myToken();
    if (!token || roleOf(token) !== "driver") return;
    sendIntent("drive", { keys: driveKeysFromHeld() });
    // Heartbeat enquanto segura: se o mestre (re)entrar no meio,
    // a próxima batida reativa a direção; se o jogador sumir, a
    // sessão remota expira sozinha no mestre (vehicles.js).
    if (heldDirs.size && !driveHeartbeat) {
      driveHeartbeat = setIntervalFn(() => {
        if (heldDirs.size) sendIntent("drive", { keys: driveKeysFromHeld() });
      }, 500);
    } else if (!heldDirs.size && driveHeartbeat) {
      clearIntervalFn(driveHeartbeat);
      driveHeartbeat = null;
    }
  }

  function pressDir(dir) {
    if (!DIR_STEPS[dir] || heldDirs.has(dir)) return;
    heldDirs.add(dir);
    const token = myToken();
    if (token && roleOf(token) === "driver") {
      syncDrive();
      refreshUI();
      return;
    }
    const [dx, dy] = DIR_STEPS[dir];
    sendIntent("step", { dx, dy });
    if (!repeatTimer) {
      repeatTimer = setIntervalFn(() => {
        const t = myToken();
        if (!t || roleOf(t) === "driver") return;
        for (const d of heldDirs) {
          const [sx, sy] = DIR_STEPS[d];
          sendIntent("step", { dx: sx, dy: sy });
        }
      }, 280);
    }
    refreshUI();
  }

  function releaseDir(dir) {
    if (!heldDirs.delete(dir)) return;
    const token = myToken();
    if (token && roleOf(token) === "driver") syncDrive();
    if (!heldDirs.size && repeatTimer) {
      clearIntervalFn(repeatTimer);
      repeatTimer = null;
    }
    refreshUI();
  }

  function releaseAll() {
    const wasDriving = (() => {
      const t = myToken();
      return t && roleOf(t) === "driver" && heldDirs.size > 0;
    })();
    heldDirs.clear();
    if (repeatTimer) { clearIntervalFn(repeatTimer); repeatTimer = null; }
    if (driveHeartbeat) { clearIntervalFn(driveHeartbeat); driveHeartbeat = null; }
    if (wasDriving) sendIntent("drive", { keys: [] });
    refreshUI();
  }

  // ---------- jogador: clique e arrastar ----------
  function handlePlayerMapClick(e) {
    if (!env.playersMode) return false;
    const token = myToken();
    if (!token || !e || !e.lngLat) return false;
    const v = vehicles();
    const car = v && typeof v.pickCar === "function" ? v.pickCar(e.point, e.lngLat) : null;
    if (car) {
      if (token.inCar === car.id) return true; // já está dentro: sem dica na tela
      return sendIntent("board", { carId: car.id });
    }
    const cell = geo.lngLatToCell(e.lngLat.lng, e.lngLat.lat);
    if (!cell) return false;
    return sendIntent(token.inCar || token.inPortal ? "exit" : "drag", {
      col: cell.col, row: cell.row, lng: e.lngLat.lng, lat: e.lngLat.lat,
    });
  }

  function pointerLngLat(e) {
    const map = hooks.map || runtime.map;
    if (!map || typeof map.unproject !== "function") return null;
    const canvas = typeof map.getCanvas === "function" ? map.getCanvas() : null;
    const rect = canvas && typeof canvas.getBoundingClientRect === "function"
      ? canvas.getBoundingClientRect()
      : { left: 0, top: 0 };
    const p = map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
    return p ? { lng: p.lng, lat: p.lat } : null;
  }

  function beginDrag(tokenId, e, chip) {
    if (!env.playersMode || !isMyToken(tokenId)) return false;
    drag = { tokenId, startX: e.clientX, startY: e.clientY, moved: false, chip: !!chip };
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    if (e && typeof e.stopPropagation === "function") e.stopPropagation();
    return true;
  }

  function dragMove(e) {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6) drag.moved = true;
    if (!drag.moved || drag.chip) return;
    const ll = pointerLngLat(e);
    const entry = (runtime.tokenMarkers || new Map()).get(drag.tokenId);
    if (ll && entry) entry.marker.setLngLat([ll.lng, ll.lat]);
  }

  function dragEnd(e) {
    if (!drag) return;
    const { moved } = drag;
    drag = null;
    if (!moved) return; // foi clique: seleção continua como antes
    const ll = pointerLngLat(e);
    if (!ll) { refreshAfterMove(); return; }
    const token = myToken();
    const v = vehicles();
    const map = hooks.map || runtime.map;
    const canvas = map && typeof map.getCanvas === "function" ? map.getCanvas() : null;
    const rect = canvas && typeof canvas.getBoundingClientRect === "function"
      ? canvas.getBoundingClientRect()
      : { left: 0, top: 0 };
    const car = v && typeof v.pickCar === "function"
      ? v.pickCar({ x: e.clientX - rect.left, y: e.clientY - rect.top }, ll)
      : null;
    if (car && token && token.inCar !== car.id) {
      sendIntent("board", { carId: car.id });
      return;
    }
    const cell = geo.lngLatToCell(ll.lng, ll.lat);
    if (!cell) { refreshAfterMove(); return; }
    sendIntent(token && (token.inCar || token.inPortal) ? "exit" : "drag", {
      col: cell.col, row: cell.row, lng: ll.lng, lat: ll.lat,
    });
  }

  // ---------- mestre: aplicar intenção recebida ----------
  function applyRemoteIntent(uid, raw) {
    const intent = sanitizeMoveIntent(raw);
    if (!intent || !uid) return { ok: false, reason: "intenção inválida" };
    const token = linkedTokenFor(state, uid);
    if (!token) return { ok: false, reason: "jogador sem token vinculado" };
    const res = applyIntent(token, intent);
    if (!res.ok) return res;
    token.moveSeq = intent.seq;
    persist(); // salva + broadcast para todos (store.onBroadcast)
    refreshAfterMove();
    return { ok: true, token, intent };
  }

  /**
   * Reconciliação no cliente do jogador: enquanto o mestre não
   * confirma o último movimento enviado (`moveSeq` do payload
   * menor que o pendente), a posição local otimista vence —
   * senão cada broadcast atrasado puxaria o token para trás.
   */
  function reconcilePayload(payload) {
    if (!payload || !Array.isArray(payload.tokens) || !pendingSeq) return payload;
    const remote = payload.tokens.find((t) => t.id === pendingTokenId);
    if (!remote) return payload;
    if ((Number(remote.moveSeq) || 0) >= pendingSeq) {
      pendingSeq = 0;
      return payload;
    }
    const local = state.tokens.find((t) => t.id === pendingTokenId);
    if (!local) return payload;
    remote.col = local.col;
    remote.row = local.row;
    remote.freeCoords = local.freeCoords ? local.freeCoords.slice() : null;
    remote.inCar = local.inCar || null;
    remote.inPortal = local.inPortal || null;
    remote.boardedAt = local.boardedAt ?? null;
    return payload;
  }

  function isLocallyDriving(carId) {
    if (!env.playersMode) return false;
    const token = myToken();
    if (!token || token.inCar !== carId || roleOf(token) !== "driver") return false;
    if (heldDirs.size > 0) return true;
    const v = vehicles();
    return !!(v && typeof v.hasPendingTurn === "function" && v.hasPendingTurn(carId));
  }

  // ---------- ligação dos controles do jogador ----------
  function bindPlayerControls() {
    if (bound || !env.playersMode) return;
    bound = true;
    if (win && typeof win.addEventListener === "function") {
      win.addEventListener("keydown", (e) => {
        const tag = doc && doc.activeElement ? doc.activeElement.tagName : "";
        if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
        if (doc && typeof doc.querySelector === "function" && doc.querySelector("dialog[open]")) return;
        const dir = MOVE_KEY_DIRS[String(e.key || "").toLowerCase()];
        if (!dir || e.ctrlKey || e.metaKey || e.altKey) return;
        if (!myToken()) return;
        if (typeof e.preventDefault === "function") e.preventDefault();
        if (!e.repeat) pressDir(dir);
      });
      win.addEventListener("keyup", (e) => {
        const dir = MOVE_KEY_DIRS[String(e.key || "").toLowerCase()];
        if (dir) releaseDir(dir);
      });
      win.addEventListener("blur", releaseAll);
      win.addEventListener("pointermove", dragMove);
      win.addEventListener("pointerup", dragEnd);
      win.addEventListener("pointercancel", () => { drag = null; refreshAfterMove(); });
    }
    const box = getEl("move-joystick");
    if (box && typeof box.querySelectorAll === "function") {
      box.querySelectorAll("[data-move-dir]").forEach((btn) => {
        const dir = btn.dataset.moveDir;
        const down = (e) => {
          if (typeof e.preventDefault === "function") e.preventDefault();
          pressDir(dir);
        };
        const up = () => releaseDir(dir);
        btn.addEventListener("pointerdown", down);
        btn.addEventListener("pointerup", up);
        btn.addEventListener("pointerleave", up);
        btn.addEventListener("pointercancel", up);
        btn.addEventListener("contextmenu", (e) => {
          if (typeof e.preventDefault === "function") e.preventDefault();
        });
      });
    }
    refreshUI();
  }

  return {
    myUid,
    myToken,
    isMyToken,
    roleOf,
    refreshUI,
    bindPlayerControls,
    pressDir,
    releaseDir,
    releaseAll,
    sendIntent,
    handlePlayerMapClick,
    beginDrag,
    applyIntent,
    applyRemoteIntent,
    reconcilePayload,
    isLocallyDriving,
    assignOwner: (tokenId, uid) => assignTokenOwner(state, tokenId, uid),
    _debug: {
      get seq() { return seq; },
      get pendingSeq() { return pendingSeq; },
      get heldDirs() { return heldDirs; },
      get drag() { return drag; },
    },
  };
}

export default createPlayerMove;
