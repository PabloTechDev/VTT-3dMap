/**
 * Xandre — src/map/weather.js
 * PR 56 — chuva e tempestade locais à câmera, com performance.
 *
 * A tentativa antiga (chuva sobre o mapa inteiro) lagava porque
 * o custo crescia com a área. Aqui a chuva é ATMOSFERA DA TELA:
 * um único <canvas> sobre o mapa, gotas pré-alocadas recicladas
 * dentro do volume que a câmera está olhando (a viewport) —
 * custo fixo, independente do tamanho de Diadema, de quantas
 * estruturas existem e de onde a câmera está. Nada de GeoJSON,
 * nada de setData por frame, nada de alocação no tick: os
 * arrays de gotas/respingos nascem uma vez no teto máximo e o
 * tick só escreve números neles e desenha linhas num canvas.
 *
 * Densidade por zoom (pedido do Pablo): zoom de jogo = chuva
 * cheia e legível; afastando, a contagem cai drasticamente
 * (~90% menos no mapa todo, piso do mapa ~14,08) até quase
 * nada — vista do mapa inteiro não laga nem para o mestre nem
 * para os jogadores. Aba oculta: o rAF nem dispara no
 * navegador e o tick ainda retorna cedo com document.hidden
 * (padrão PR 42). Desligado: loop parado, canvas escondido,
 * custo zero.
 *
 * Tempestade: chuva mais densa e inclinada, véu escuro sobre a
 * cena (coerente com dia/entardecer/noite e com as paletas —
 * é um véu translúcido, não recolore o terreno), raios
 * ocasionais dentro da vista com clarão moderado de pulso
 * duplo. Frequência contida de propósito (intervalo mínimo
 * entre raios, clarão com teto de opacidade) para não virar
 * estroboscópio nem agredir fotossensibilidade. Sem som nesta
 * leva (documentado em docs/PR56.md).
 *
 * Interações: a chuva fica ENTRE o canvas do MapLibre e os
 * tokens (z-index baixo, pointer-events none) — atmosfera sem
 * poluir a leitura dos personagens e sem interceptar clique.
 * Não revela área oculta (é tela, não dado do mapa): névoa e
 * FOV continuam mandando no que se vê do terreno. Dentro de
 * interior a chuva não cai (teto existe) — o tick limpa e
 * espera; sair retoma. A foto da câmera do celular compõe o
 * canvas do MapLibre + tokens (PR 44) e não inclui a chuva:
 * foto sai limpa, documentado.
 *
 * PR 64 — neve ("snow") no mesmo controle e no mesmo canvas:
 * flocos pré-alocados caindo devagar com deriva e balanço,
 * tamanhos por camada de profundidade, mesma densidade por
 * zoom (mapa todo = quase nada), sem véu/raio/respingo e sem
 * tempestade de neve. Interior sem neve, aba oculta pausa e
 * foto do celular sem neve (como a chuva) — ver docs/PR64.md.
 *
 * Estado: `state.weather` ("off"|"rain"|"storm"|"snow") vive em
 * `settings` do save (store.js), viaja no broadcast para os
 * jogadores (sync.js reaplica) e na restauração da nuvem
 * (cloud.js). Só o mestre controla (botões em "Mapa e
 * iluminação", events.js); jogador só recebe.
 */

"use strict";

export const WEATHER_MODES = ["off", "rain", "storm", "snow"];

export function sanitizeWeather(value) {
  return WEATHER_MODES.includes(value) ? value : "off";
}

/** Teto absoluto de gotas pré-alocadas (tempestade, tela grande). */
export const MAX_DROPS = 360;
/** Teto de respingos (anéis no chão) pré-alocados. */
export const MAX_SPLASHES = 90;
/** PR 64: teto absoluto de flocos de neve pré-alocados. */
export const MAX_FLAKES = 220;
/** Intervalo mínimo entre raios (ms) — frequência contida. */
export const LIGHTNING_MIN_GAP_MS = 3500;
/** Teto de opacidade do clarão — moderado, não estroboscópio. */
export const LIGHTNING_MAX_ALPHA = 0.26;

/**
 * Fator de densidade por zoom: 1 no zoom de jogo (≥17), caindo
 * até ~0,08 no piso do mapa (~14,08) — ou seja, ~92% menos
 * gotas com o mapa todo na tela. Interpolação linear entre os
 * pontos; fora da faixa, clampa.
 */
const ZOOM_DENSITY = [
  [14.0, 0.08],
  [14.6, 0.16], // zoom inicial: só um véu de chuva
  [15.5, 0.42],
  [16.5, 0.78],
  [17.0, 1.0],
  [19.0, 1.0],
];

export function rainDensityForZoom(zoom) {
  const z = Number.isFinite(zoom) ? zoom : 17;
  if (z <= ZOOM_DENSITY[0][0]) return ZOOM_DENSITY[0][1];
  for (let i = 1; i < ZOOM_DENSITY.length; i++) {
    const [z1, d1] = ZOOM_DENSITY[i];
    if (z <= z1) {
      const [z0, d0] = ZOOM_DENSITY[i - 1];
      return d0 + ((d1 - d0) * (z - z0)) / (z1 - z0);
    }
  }
  return 1;
}

/**
 * Quantas gotas desenhar: base pela área da tela (celular
 * pequeno = menos gotas, teto mobile-first), tempestade 1,55×,
 * vezes a densidade do zoom. Puro e testável — é o número que
 * o docs/PR56.md reporta por zoom.
 */
export function rainCountFor(mode, zoom, width, height) {
  if (mode !== "rain" && mode !== "storm") return 0;
  const area = Math.max(0, (width || 0) * (height || 0));
  const base = Math.min(240, Math.max(90, Math.round(area / 9000)));
  const full = mode === "storm" ? Math.min(MAX_DROPS, Math.round(base * 1.55)) : base;
  return Math.round(full * rainDensityForZoom(zoom));
}

/**
 * PR 64 — quantos flocos desenhar: mesma densidade por zoom
 * da chuva (mapa todo ≈ 8% do zoom de jogo), base menor que a
 * chuva (floco é maior e mais lento que gota — menos, mais
 * legível, sem poluir a leitura dos tokens). Puro/testável.
 */
export function snowCountFor(zoom, width, height) {
  const area = Math.max(0, (width || 0) * (height || 0));
  const base = Math.min(180, Math.max(60, Math.round(area / 12000)));
  return Math.min(MAX_FLAKES, Math.round(base * rainDensityForZoom(zoom)));
}

/** Véu escuro da tempestade por horário (não recolore paleta). */
export const STORM_VEIL_ALPHA = { day: 0.2, dusk: 0.14, night: 0.06 };

export function createWeather({ state, runtime, hooks = {} }) {
  const doc = hooks.document || (typeof document !== "undefined" ? document : null);
  const getEl =
    hooks.getEl || ((id) => (doc && typeof doc.getElementById === "function" ? doc.getElementById(id) : null));
  const raf =
    hooks.requestAnimationFrame ||
    (typeof requestAnimationFrame !== "undefined" ? requestAnimationFrame : null);
  const random = typeof hooks.random === "function" ? hooks.random : Math.random;
  const nowFn = typeof hooks.now === "function" ? hooks.now : () => performance.now();

  // Pré-alocação única: [x, y, velocidade, comprimento, camada]
  // por gota; [x, y, idade, vida] por respingo. O tick não aloca.
  const drops = new Float32Array(MAX_DROPS * 5);
  const splashes = new Float32Array(MAX_SPLASHES * 4);
  // PR 64: [x, y, velocidade, raio, camada, fase, balanço] por floco.
  const flakes = new Float32Array(MAX_FLAKES * 7);
  const bolt = new Float32Array(24); // 12 pontos do raio
  let dropsSeeded = false;
  let flakesSeeded = false;

  let canvas = null;
  let ctx = null;
  let running = false;
  let lastT = 0;
  let activeDrops = 0;
  let activeFlakes = 0;
  let strikes = 0;
  let nextStrikeAt = 0;
  let strikeStart = -1e9;
  let boltX = 0;
  let cleared = true;

  function ensureCanvas() {
    if (canvas) return canvas;
    const host = getEl("map");
    if (!host || !doc || typeof doc.createElement !== "function") return null;
    canvas = doc.createElement("canvas");
    canvas.className = "weather-canvas";
    canvas.setAttribute?.("aria-hidden", "true");
    if (typeof host.appendChild === "function") host.appendChild(canvas);
    ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    return canvas;
  }

  function viewport() {
    const host = getEl("map");
    const w = (host && (host.clientWidth || host.offsetWidth)) || 0;
    const h = (host && (host.clientHeight || host.offsetHeight)) || 0;
    return { w, h };
  }

  function seedDrops(w, h) {
    for (let i = 0; i < MAX_DROPS; i++) {
      const o = i * 5;
      const layer = i % 3; // 0 longe, 1 meio, 2 perto
      drops[o] = random() * (w + 80) - 40;
      drops[o + 1] = random() * (h + 60) - 60;
      drops[o + 2] = 620 + layer * 340 + random() * 220; // px/s
      drops[o + 3] = 11 + layer * 8 + random() * 7; // comprimento
      drops[o + 4] = layer;
    }
    for (let i = 0; i < MAX_SPLASHES; i++) {
      const o = i * 4;
      splashes[o] = random() * w;
      splashes[o + 1] = h * (0.35 + random() * 0.65);
      splashes[o + 2] = random() * 0.5;
      splashes[o + 3] = 0.35 + random() * 0.3;
    }
    dropsSeeded = true;
  }

  function seedFlakes(w, h) {
    for (let i = 0; i < MAX_FLAKES; i++) {
      const o = i * 7;
      const layer = i % 3; // 0 longe (pequeno/lento), 2 perto
      flakes[o] = random() * (w + 60) - 30;
      flakes[o + 1] = random() * (h + 40) - 20;
      flakes[o + 2] = 24 + layer * 17 + random() * 18; // px/s: neve cai devagar
      flakes[o + 3] = 0.9 + layer * 0.85 + random() * 1.1; // raio px
      flakes[o + 4] = layer;
      flakes[o + 5] = random() * Math.PI * 2; // fase do balanço
      flakes[o + 6] = 6 + layer * 5 + random() * 8; // amplitude da deriva (px)
    }
    flakesSeeded = true;
  }

  function zoomNow() {
    const m = runtime && runtime.map;
    return m && typeof m.getZoom === "function" ? m.getZoom() : 17;
  }

  function insideInterior() {
    return typeof hooks.isInsideInterior === "function" && hooks.isInsideInterior();
  }

  /** Clarão do raio: pulso duplo curto, teto moderado. */
  function flashAlpha(t) {
    const dt = t - strikeStart;
    if (dt < 0 || dt > 340) return 0;
    const pulse = (center, width) => Math.max(0, 1 - Math.abs(dt - center) / width);
    return LIGHTNING_MAX_ALPHA * Math.max(pulse(45, 55), 0.72 * pulse(185, 75));
  }

  function startStrike(t, w, h) {
    strikes++;
    strikeStart = t;
    boltX = w * (0.12 + random() * 0.76);
    let x = boltX;
    const topY = -10;
    const bottomY = h * (0.42 + random() * 0.22);
    for (let i = 0; i < 12; i++) {
      const f = i / 11;
      bolt[i * 2] = x;
      bolt[i * 2 + 1] = topY + (bottomY - topY) * f;
      x += (random() - 0.5) * 46 * (1 - f * 0.4);
    }
    // Próximo raio: 3,5–9 s depois — ocasional, nunca metralhadora.
    nextStrikeAt = t + LIGHTNING_MIN_GAP_MS + random() * 5500;
  }

  /**
   * Um frame. Chamado pelo rAF exatamente como o navegador
   * chama (timestamp); testes chamam tickWeather(t) direto.
   */
  function tickWeather(t) {
    const mode = sanitizeWeather(state.weather);
    if (mode === "off" || (doc && doc.hidden) || insideInterior()) {
      activeDrops = 0;
      activeFlakes = 0;
      if (ctx && canvas && !cleared) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        cleared = true;
      }
      lastT = t;
      return;
    }
    if (!ensureCanvas() || !ctx) return;
    const { w, h } = viewport();
    if (!w || !h) return;
    // Canvas na resolução da tela com teto de DPR 1,5 (mesmo
    // espírito do pixelRatio do mapa): nítido sem custo de retina cheia.
    const dpr = Math.min(1.5, (hooks.devicePixelRatio || 1) || 1);
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
      dropsSeeded = false;
      flakesSeeded = false;
    }
    if (!dropsSeeded) seedDrops(w, h);
    if (!flakesSeeded) seedFlakes(w, h);

    const dt = Math.min(0.05, Math.max(0.001, (t - lastT) / 1000 || 0.016));
    lastT = t;
    if (mode === "snow") {
      // PR 64 — neve: flocos reciclados no volume da tela,
      // 3 camadas (longe pequeno/translúcido, perto maior),
      // queda lenta com deriva de vento leve e balanço
      // senoidal por floco. Um path de círculos por camada:
      // 3 fills + 3 strokes finos por frame, custo fixo.
      // O contorno azul-acinzentado mantém o floco legível
      // sobre a paleta Inverno bizarro (chão claro) e à noite.
      const count = snowCountFor(zoomNow(), w, h);
      activeFlakes = count;
      activeDrops = 0;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      cleared = false;
      const alphas = state.lightPreset === "night" ? [0.5, 0.72, 0.92] : [0.62, 0.82, 0.96];
      const time = t / 1000;
      for (let layer = 0; layer < 3; layer++) {
        ctx.beginPath();
        for (let i = layer; i < count; i += 3) {
          const o = i * 7;
          let x = flakes[o];
          let y = flakes[o + 1];
          const phase = flakes[o + 5];
          const sway = flakes[o + 6];
          // balanço: velocidade lateral = derivada do seno
          x += (6 + Math.cos(time * 0.9 + phase) * sway * 0.9) * dt;
          y += flakes[o + 2] * dt;
          if (y > h + 12) {
            y = -12 - random() * 24;
            x = random() * (w + 60) - 30;
          }
          if (x > w + 30) x -= w + 60;
          flakes[o] = x;
          flakes[o + 1] = y;
          const drawX = x + Math.sin(time * 0.9 + phase) * sway;
          ctx.moveTo(drawX + flakes[o + 3], y);
          ctx.arc?.(drawX, y, flakes[o + 3], 0, Math.PI * 2);
        }
        ctx.fillStyle = `rgba(255, 255, 255, ${alphas[layer]})`;
        ctx.fill();
        ctx.strokeStyle = "rgba(150, 180, 215, 0.35)";
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
      return;
    }
    activeFlakes = 0;
    const storm = mode === "storm";
    const count = rainCountFor(mode, zoomNow(), w, h);
    activeDrops = count;
    const slant = storm ? 0.34 : 0.16; // vento inclinando a chuva
    const speedMul = storm ? 1.35 : 1;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    cleared = false;

    if (storm) {
      const veil = STORM_VEIL_ALPHA[state.lightPreset] ?? STORM_VEIL_ALPHA.day;
      ctx.fillStyle = `rgba(16, 22, 38, ${veil})`;
      ctx.fillRect(0, 0, w, h);
      if (nextStrikeAt === 0) nextStrikeAt = t + 1200 + random() * 2500;
      if (t >= nextStrikeAt && count > 0) startStrike(t, w, h);
      const flash = flashAlpha(t);
      if (flash > 0.003) {
        ctx.fillStyle = `rgba(214, 228, 255, ${flash.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
        // Feixe do raio: brilho largo + núcleo fino, some com o clarão.
        const boltAlpha = Math.min(0.9, flash / LIGHTNING_MAX_ALPHA);
        for (const [width, alpha] of [[5, 0.18], [1.8, 0.85]]) {
          ctx.beginPath();
          ctx.moveTo(bolt[0], bolt[1]);
          for (let i = 1; i < 12; i++) ctx.lineTo(bolt[i * 2], bolt[i * 2 + 1]);
          ctx.strokeStyle = `rgba(235, 242, 255, ${(alpha * boltAlpha).toFixed(3)})`;
          ctx.lineWidth = width;
          ctx.stroke();
        }
      }
    } else {
      nextStrikeAt = 0;
    }

    // Gotas em 3 camadas de profundidade (longe = fina e
    // translúcida, perto = mais longa e presente). Um path por
    // camada: 3 strokes por frame, não um por gota.
    const night = state.lightPreset === "night";
    const alphas = night ? [0.16, 0.26, 0.4] : [0.2, 0.32, 0.48];
    ctx.lineCap = "round";
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      for (let i = layer; i < count; i += 3) {
        const o = i * 5;
        let x = drops[o];
        let y = drops[o + 1];
        const len = drops[o + 3] * (storm ? 1.25 : 1);
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * slant, y - len);
        y += drops[o + 2] * speedMul * dt;
        x += drops[o + 2] * speedMul * slant * dt;
        if (y > h + 30) {
          // Recicla no topo do volume da câmera — custo fixo.
          y = -30 - random() * 40;
          x = random() * (w + 80) - 40;
        }
        if (x > w + 50) x -= w + 100;
        drops[o] = x;
        drops[o + 1] = y;
      }
      ctx.strokeStyle = `rgba(196, 220, 245, ${alphas[layer]})`;
      ctx.lineWidth = layer === 2 ? 1.6 : 1.1;
      ctx.stroke();
    }

    // Respingos: anéis achatados no chão, só no zoom de jogo
    // (afastado seriam subpixel e custo à toa).
    if (count >= 60) {
      const splashCount = Math.min(MAX_SPLASHES, Math.round(count / 3));
      ctx.beginPath();
      for (let i = 0; i < splashCount; i++) {
        const o = i * 4;
        splashes[o + 2] += dt;
        if (splashes[o + 2] > splashes[o + 3]) {
          splashes[o] = random() * w;
          splashes[o + 1] = h * (0.35 + random() * 0.65);
          splashes[o + 2] = 0;
          splashes[o + 3] = 0.35 + random() * 0.3;
        }
        const f = splashes[o + 2] / splashes[o + 3];
        const rx = 2 + f * 7;
        ctx.moveTo(splashes[o] + rx, splashes[o + 1]);
        ctx.ellipse?.(splashes[o], splashes[o + 1], rx, rx * 0.32, 0, 0, Math.PI * 2);
      }
      ctx.strokeStyle = `rgba(200, 224, 248, ${night ? 0.22 : 0.3})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function frame(t) {
    if (!running) return;
    tickWeather(typeof t === "number" ? t : nowFn());
    if (sanitizeWeather(state.weather) === "off") {
      running = false;
      return;
    }
    if (raf) raf(frame);
  }

  /** Liga/desliga conforme state.weather e reflete nos botões. */
  function applyWeather() {
    const mode = sanitizeWeather(state.weather);
    state.weather = mode;
    if (doc && typeof doc.querySelectorAll === "function") {
      doc.querySelectorAll("[data-weather]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.weather === mode)),
      );
    }
    const c = ensureCanvas();
    if (c && c.style) c.style.display = mode === "off" ? "none" : "";
    if (mode !== "off" && !running && raf) {
      running = true;
      lastT = nowFn();
      raf(frame);
    }
    if (mode === "off") {
      activeDrops = 0;
      activeFlakes = 0;
      if (ctx && canvas && !cleared) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        cleared = true;
      }
    }
    return mode;
  }

  return {
    applyWeather,
    tickWeather,
    _debug: {
      get running() { return running; },
      get activeDrops() { return activeDrops; },
      get activeFlakes() { return activeFlakes; },
      get strikes() { return strikes; },
      get canvas() { return canvas; },
      get nextStrikeAt() { return nextStrikeAt; },
    },
  };
}

export default createWeather;
