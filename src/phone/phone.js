/**
 * Xandre — src/phone/phone.js
 * PR 8 (Celular do jogador — seção 12c de `mapa3d.js`, linhas 5894–6459)
 *
 * O celular dos jogadores, extraído VERBATIM da seção 12c: HTML/CSS
 * por cima do mapa, minimizado no canto; o botão do canto superior
 * esquerdo amplia como modal central. Online (Firebase): cada
 * jogador tem o próprio celular (número fictício, galeria, contatos,
 * bateria/quebra pelo mestre). Local: dados só desta aba
 * (localStorage próprio, nunca o save).
 *
 * Injeção (padrão dos PRs 1–7): `document`, `window`, `localStorage`,
 * `setTimeout`/`clearTimeout`/`setInterval`/`clearInterval`,
 * `Audio`, o player do YouTube (`window.YT`) e o mapa
 * (`hooks.map` ou `runtime.map`) vêm de `hooks` (e, sem eles, dos
 * globais do navegador). Em Node sem injeção, as funções que
 * precisam do DOM saem sem efeito em vez de lançar — mesma
 * divergência intencional do PR 1 com `saveInfoEl`.
 *
 * O que AINDA NÃO está ligado (hooks, ver docs/PR8.md):
 * - 12e online/Firebase: `hooks.cloud` — objeto com `number`,
 *   `uid` e os métodos `savePhone`, `lookupNumber`, `playerName`,
 *   `sendRequest`, `listenChat`, `watchRequest`, `sendChat`,
 *   `callStart`, `callAccept`, `callEnd`, `onRequestAccepted`,
 *   `onRequestDeclined`. Sem ele, o celular funciona em modo
 *   local (offline): `phoneNumber()` usa `phone.data.number`,
 *   `phoneSave()` grava no `PHONE_KEY`, e as ações online
 *   viram no-op ou erro "Número não encontrado." — como no
 *   original quando não há Firebase.
 * - `phoneAcceptRequest` / `phoneDeclineRequest` (seção 12e,
 *   linhas 7057–7095) aqui fazem só a parte do estado do celular
 *   (contatos, `requests`, `phoneSave`, `phoneRender`); o PR 12e
 *   acrescenta a parte do Firebase (`rref(...).update(...)` e
 *   `cloudListenChat`) via `hooks.cloud.onRequestAccepted` /
 *   `onRequestDeclined`.
 * - 12d névoa de visão e 12e online continuam fora deste PR.
 *
 * `initPhone` só roda na visão do jogador: o `bootstrapPlayers`
 * (seção 13, PR 7) é quem o chama, e a factory ainda guarda
 * `env.playersMode` — com `env` presente e `playersMode` falso,
 * `initPhone` não faz nada.
 *
 * PR 35 — toque de quem RECEBE: quem liga dispara o ringtone
 * dentro do clique (gesto do usuário), mas quem recebe dispara
 * num callback assíncrono do Firebase; navegadores móveis
 * podem bloquear esse `play()` por autoplay e o erro era
 * engolido em silêncio. Agora o primeiro gesto na página
 * pré-carrega o MESMO elemento de áudio (mudo), a chamada
 * recebida reusa esse elemento já liberado e, se um `play()`
 * ainda for bloqueado, o próximo gesto tenta de novo enquanto
 * a ligação estiver tocando. Quem recebe também vibra, quando
 * o aparelho suporta.
 *
 * PR 36 — grupos do LilZap + preservação dos dados: grupo é
 * uma conversa em `chats/g_{uids ordenados}` (sem nó novo no
 * Firebase; ver `cloud.js`), com metadados em
 * `phone.data.groups[gid]` e convite pelo `inbox`. Membros
 * são fixos na criação (o gid os codifica): adicionar ou
 * remover membro fica para depois. Quem mandou aparece pelo
 * nome que EU salvei na minha agenda; desconhecido aparece
 * pelo número, tocável para salvar com nome personalizado
 * (vale só para mim, pelo fluxo de pedido existente).
 * `phoneFill` também passou a preservar `groups`, `settings`
 * e qualquer campo desconhecido de topo — antes, campo novo
 * era descartado no load e apagado no save online, o que
 * violaria a regra de nunca prejudicar dados existentes.
 *
 * PR 36 — InstaGrão, galeria com importação e Ajustes: o feed
 * online não cria nó novo no Firebase; cada jogador publica,
 * curte e comenta no próprio `chats/feed_{uid}` (ver
 * `src/online/cloud.js`), e o app agrega os nós de todos os
 * jogadores da sala. Posts-semente de NPCs são conteúdo
 * estático (nada é gravado), como as conversas falsas. Offline,
 * meus posts/curtidas/comentários vivem em `phone.data.feedLocal`
 * e os ajustes em `phone.data.settings`, persistidos pelo
 * `phoneSave()` de sempre (local ou `phoneData/{uid}`).
 *
 * Tempos originais, sem arredondar: debounce do save online
 * 400 ms, `phonePlaceMusic` 300 ms após abrir, rerender da foto
 * 250 ms, ligação falsa "não atende" 3.500 ms + limpar 2.500 ms,
 * tick da ligação 1.000 ms, relógio 20.000 ms.
 *
 * PR 36 (frente 4, implementador 3) — Mapinha + marca do
 * aparelho + aplicativos extras: o Mapinha sai do `soon` e
 * vira um segundo mapa MapLibre/OpenFreeMap (a mesma fonte
 * gratuita do mapa principal, sem chave nova), preguiçoso e
 * persistente no `#ph-map-host`, no mesmo padrão do host do
 * Spotifai; a logo do Xandre entra na tela inicial como
 * marca do aparelho (e no queixo da moldura, no HTML); e
 * quatro aplicativos locais de `extras.js` (Gazeta Bizarra,
 * Horóscopo Bizarro, Clima Bizarro, Relógio) entram na
 * grade. Ícones dos apps em tons de cinza (identidade P&B).
 * Nada disso lê ou grava os dados existentes do celular.
 *
 * PR 37 — NPC administrado pelo mestre: o contato chega
 * pelo inbox e aparece como contato normal (sem selo
 * nenhum); a conversa é o 1:1 de sempre. Aqui só duas
 * guardas pelo uid derivado (`isNpcUid`, via `hooks.cloud`):
 * ligar para o NPC segue o fluxo dos contatos falsos ("não
 * atende", nenhuma chamada gravada) e o NPC não entra na
 * seleção de grupo (a administração é 1:1 por celular).
 *
 * PR 41 — clima em tempo real: até a PR 40 o app era só a
 * previsão fictícia determinística por data (nenhum fetch).
 * Agora ele busca o clima real de Diadema na Open-Meteo
 * (gratuita, sem chave), atualiza sozinho a cada 15 min e,
 * offline, mostra o último dado real ou a reserva fictícia
 * rotulada. O cache vive numa chave própria do aparelho —
 * nunca em `phone.data`, para não poluir/sincronizar os
 * dados do celular. LilZap: as ações (adicionar contato /
 * novo grupo) ganham respiro e hierarquia antes da lista.
 *
 * PR 45 — banco do celular: app "Banco" com saldo, extrato e
 * transferência pelo número de celular. A tela só lê o
 * livro-razão do mestre via `hooks.cloud.bankState()` e pede
 * transferência via `hooks.cloud.bankTransfer()` (intenção
 * validada pelo mestre — ver `src/phone/bank.js` e o
 * cabeçalho de `src/online/cloud.js`). Nada do banco entra em
 * `phone.data`: saldo não é dado do aparelho, é da mesa, e os
 * dados existentes do celular ficam intocados. Offline, o
 * app mostra saldo R$ 0 e pede sala online (sem fingir
 * transferência local).
 *
 * PR 65 — papel de parede próprio + adicionar pessoa ao grupo:
 * em Ajustes, além de preto/grafite/branco, o jogador importa
 * uma foto do aparelho real (mesmo seletor da galeria), vê a
 * prévia e só então aplica; a imagem reduzida vive em
 * `settings.wallpaperImage` do PRÓPRIO celular (phoneData dele
 * online, localStorage local) — o mestre não a vê e nenhum
 * outro dado do celular é tocado. No LilZap, qualquer membro
 * adiciona um contato aceito da própria agenda a um grupo
 * existente: como o gid codifica os membros, nasce um gid novo
 * e os metadados carregam `prevGids`/`replaces` para quem já
 * estava ver o histórico inteiro mesclado, enquanto quem entra
 * não recebe os gids antigos (não vê conversa anterior à
 * entrada). NPC continua fora de grupo (PR 37). Ver
 * `docs/PR65.md` e o cabeçalho de `src/online/cloud.js`.
 *
 * PR 44 — câmera fiel à tela: `captureScene` compõe o canvas do
 * mapa com os elementos HTML da cena nos retângulos reais da
 * tela (recorte em pé do PR 43 sem clip circular, sombra, base,
 * rótulo, inicial, pins e fichinhas de ocupante), respeitando
 * ocultos (FOV/interior/veículo/portal) e a ordem vertical.
 * Limites da foto e fluxo galeria/InstaGrão intactos.
 */

"use strict";

import { $, ic, escapeHTML, initials } from "../core/utils.js";
import {
  createStopwatch,
  formatStopwatch,
  renderGazeta,
  renderHoroscopo,
  renderClima,
  renderRelogio,
  OPEN_METEO_URL,
  WEATHER_REFRESH_MS,
  parseOpenMeteoWeather,
  sanitizeWeatherData,
} from "./extras.js";
import { bankBalanceOf, bankStatement, formatBRL } from "./bank.js";

/** Chave do localStorage do celular (nunca o save do mapa). */
export const PHONE_KEY = "jojo_vtt_phone_v1";
/** Cache do clima real (PR 41): chave própria, fora dos dados do celular. */
export const WEATHER_CACHE_KEY = "xandre_weather_diadema_v1";
/** Toque de ligação (o arquivo já existe no repo, em `audio/`). */
export const RINGTONE_SRC = "audio/ringtone.mp4";
// PR 36: ícones em tons de cinza distinguíveis entre si
// (identidade preto e branco; o emoji continua dando a cor
// de cada app). Mapinha sai do `soon` e os extras entram.
export const PHONE_APPS = [
  { id: "cam", name: "Câmera", ico: "📷", bg: "linear-gradient(135deg,#737373,#262626)" },
  { id: "gallery", name: "Galeria", ico: "🖼️", bg: "linear-gradient(135deg,#f5f5f5,#a3a3a3)" },
  { id: "zap", name: "LilZap", ico: "💬", bg: "linear-gradient(135deg,#404040,#0a0a0a)" },
  { id: "insta", name: "InstaGrão", ico: "📸", bg: "linear-gradient(135deg,#d4d4d4,#737373)" },
  { id: "maps", name: "Mapinha", ico: "🗺️", bg: "linear-gradient(135deg,#e5e5e5,#525252)" },
  { id: "notes", name: "Anotaê", ico: "📝", bg: "linear-gradient(135deg,#fafafa,#d4d4d4)" },
  { id: "music", name: "Spotifai", ico: "🎧", bg: "linear-gradient(135deg,#262626,#000000)" },
  { id: "set", name: "Ajustes", ico: "⚙️", bg: "linear-gradient(45deg,#a3a3a3,#404040)" },
  { id: "gazeta", name: "Gazeta", ico: "🗞️", bg: "linear-gradient(135deg,#ffffff,#e5e5e5)" },
  { id: "horoscopo", name: "Horóscopo", ico: "🔮", bg: "linear-gradient(45deg,#171717,#525252)" },
  { id: "clima", name: "Clima", ico: "🌦️", bg: "linear-gradient(45deg,#e5e5e5,#a3a3a3)" },
  { id: "relogio", name: "Relógio", ico: "⏱️", bg: "linear-gradient(135deg,#525252,#171717)" },
  // PR 45: banco da mesa (saldo/extrato/transferência pelo número).
  { id: "banco", name: "Banco", ico: "🏦", bg: "linear-gradient(135deg,#404040,#000000)" },
];
/** Estilo do Mapinha: o mesmo OpenFreeMap gratuito do mapa principal. */
export const PHONE_MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
/** Centro padrão do Mapinha (Diadema, o INITIAL_VIEW da região). */
export const PHONE_MAP_CENTER = [-46.62, -23.6575];
export const PHONE_MAP_ZOOM = 14;
export const PHONE_CONTACTS = [
  { id: "mae", name: "Mãe", last: "Filho, já almoçou?", msgs: [["in", "Filho, já almoçou?"], ["in", "Leva casaco, tá frio 🧥"]] },
  { id: "firma", name: "Grupo da Firma 🏢", last: "Reunião amanhã às 8h (obrigatória)", msgs: [["in", "Pessoal, reunião amanhã às 8h"], ["in", "Reunião amanhã às 8h (obrigatória)"]] },
  { id: "tio", name: "Tio do Pavê", last: "Bom dia 🌞🙏 corrente abençoada", msgs: [["in", "Bom dia 🌞🙏"], ["in", "Corrente abençoada, repasse pra 10 pessoas"]] },
  { id: "zé", name: "Delivery do Seu Zé", last: "Seu pedido saiu pra entrega!", msgs: [["in", "Seu pedido saiu pra entrega!"], ["in", "Se não atender o interfone eu deixo com o porteiro"]] },
  { id: "ex", name: "Não Atender", last: "Visualizado", msgs: [["out", "oi"], ["out", "sei que você viu"]] },
];

/**
 * PR 36 — posts-semente do InstaGrão: NPCs postando memes de
 * Diadema. PR 38 (feedback do Pablo): sai a publicação da Mãe
 * (o contato falso "Mãe" do LilZap fica). PR 40 (feedback do
 * Pablo): sai também o post do Marcelinho Mete Bala — ele não
 * gostou e vai criar o dele pela área do mestre; nenhuma
 * semente menciona Stand. Conteúdo estático,
 * renderizado nos dois modos (online e local) sem gravar nada
 * no Firebase — mesmo padrão das conversas falsas. Os tempos
 * são relativos à abertura do app para as sementes nascerem
 * logo abaixo dos posts novos da mesa, sem fingir data fixa.
 * Curtir/comentar uma semente fica só neste aparelho
 * (`feedLocal`), porque não há nó de NPC para escrever.
 */
export const FEED_SEEDS = [
  { id: "seed:ze", authorName: "Delivery do Seu Zé", t: Date.now() - 5 * 60 * 60 * 1000, text: "Promoção bizarra da semana 🥟✨ Pastel de vento + suco de tamarindo com gosto de limão + uma pitada do nosso tempero misterioso (ninguém sabe o que é, nem eu). Quem pedir pelo Instagram da casa, o InstaGrão, ganha a pitada por conta da casa! 📲" },
  { id: "seed:tio", authorName: "Tio do Pavê", t: Date.now() - 9 * 60 * 60 * 1000, text: "BOM DIA 🌞🙏🕊️ Acordei, o pavê acordou, e a sombra do vizinho chegou em casa antes dele de novo 😱 Repasse pra 10 pessoas ou a geladeira faz barulho misterioso de madrugada 🍮✨" },
];

/** PR 36 — papéis de parede dos Ajustes (preto e branco, sóbrios). */
export const PHONE_WALLPAPERS = [
  { id: "preto", name: "Preto" },
  { id: "grafite", name: "Grafite" },
  { id: "branco", name: "Branco" },
];
/** PR 65 — papel de parede com foto do próprio aparelho. */
export const PHONE_WALLPAPER_CUSTOM = "proprio";
/**
 * Teto da foto de papel de parede guardada (dataURL), no mesmo
 * espírito do teto de 350 mil caracteres do token-imagem
 * (PR 43): cabe no `phoneData` online e no localStorage local
 * sem estourar junto da galeria. A importação reduz em degraus
 * de maior lado até caber (ver `phoneImportWallpaper`).
 */
export const PHONE_WALLPAPER_IMG_MAX = 350000;
export const PHONE_WALLPAPER_SIDES = [720, 600, 480, 384];
const wallpaperImgOk = (img) =>
  typeof img === "string" &&
  img.length <= PHONE_WALLPAPER_IMG_MAX &&
  /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img);

/** Piso do brilho da tela: abaixo disso o celular fica ilegível. */
export const PHONE_MIN_BRIGHTNESS = 0.4;
/** Teto do texto de um post/comentário do InstaGrão. */
export const FEED_TEXT_MAX = 500;
export const FEED_COMMENT_MAX = 200;
/** Teto da imagem de um post (dataURL já reduzida p/ 520px). */
export const FEED_IMG_MAX = 600000;
/** Teto do nome da persona num post do mestre (PR 38). */
export const FEED_AUTHOR_MAX = 40;
/** Teto de registros locais do feed guardados no aparelho. */
export const FEED_LOCAL_MAX = 300;

const feedImgOk = (img) => typeof img === "string" && img.startsWith("data:image/") && img.length <= FEED_IMG_MAX;
const feedTimeOk = (t) => typeof t === "number" && Number.isFinite(t) && t > 0;

/**
 * Ajustes saneados: brilho com piso, papel de parede conhecido.
 * PR 65: `wallpaper: "proprio"` só vale com `wallpaperImage`
 * bem-formada e dentro do teto; imagem inválida/grande demais
 * sai (e o papel volta ao preto) sem tocar no resto dos
 * ajustes. Sem foto própria, o campo nem aparece — save antigo
 * continua idêntico.
 */
export function sanitizePhoneSettings(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const b = Number(r.brightness);
  // Chaves desconhecidas são preservadas: outro ajuste futuro
  // não pode ser apagado pelo saneamento destes.
  const out = {
    ...r,
    brightness: Number.isFinite(b) ? Math.min(1, Math.max(PHONE_MIN_BRIGHTNESS, b)) : 1,
    wallpaper: PHONE_WALLPAPERS.some((w) => w.id === r.wallpaper) ? r.wallpaper : "preto",
  };
  if (wallpaperImgOk(r.wallpaperImage)) {
    out.wallpaperImage = r.wallpaperImage;
    if (r.wallpaper === PHONE_WALLPAPER_CUSTOM) out.wallpaper = PHONE_WALLPAPER_CUSTOM;
  } else {
    delete out.wallpaperImage;
  }
  return out;
}

/**
 * Registros locais do feed saneados (posts/curtidas/comentários
 * deste aparelho). Entrada inválida é descartada, nunca quebra
 * o resto — mesma postura do `phoneFill` com a galeria.
 */
export function sanitizeFeedLocal(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const e of raw) {
    if (!e || typeof e !== "object" || !feedTimeOk(e.t)) continue;
    if (e.kind === "post" && typeof e.id === "string" && e.id && typeof e.text === "string") {
      const post = { id: e.id.slice(0, 80), kind: "post", from: "local", t: e.t, text: e.text.slice(0, FEED_TEXT_MAX) };
      if (feedImgOk(e.img)) post.img = e.img;
      if (post.text || post.img) out.push(post);
    } else if (e.kind === "like" && typeof e.post === "string" && e.post && typeof e.on === "boolean") {
      out.push({ kind: "like", from: "local", t: e.t, post: e.post.slice(0, 160), on: e.on });
    } else if (e.kind === "comment" && typeof e.post === "string" && e.post && typeof e.text === "string" && e.text.trim()) {
      out.push({ kind: "comment", from: "local", t: e.t, post: e.post.slice(0, 160), text: e.text.slice(0, FEED_COMMENT_MAX) });
    }
  }
  return out.slice(-FEED_LOCAL_MAX);
}

/**
 * PR 36 — agrega o feed: posts de todos os jogadores (cada um
 * no seu `chats/feed_{uid}`), registros locais e sementes,
 * com curtidas (vale o ÚLTIMO like/unlike de cada usuário por
 * post) e comentários. Quem assina um registro é o DONO do nó
 * onde ele está, não o campo `from` — ninguém curte "em nome"
 * de outro escrevendo no próprio nó. Autor: agenda quando o
 * contato é conhecido, senão nome do jogador, senão o número.
 * PR 38: o mestre publica como persona (NPC/personagem) no
 * PRÓPRIO nó, com `authorName` no registro — mas a persona só
 * é aceita quando o dono do nó é o mestre conhecido
 * (`masterUid`, vindo de `meta/master`); jogador que escreve
 * `authorName` no próprio nó é ignorado (não forja NPC).
 * Pura, para testar sem Firebase nem DOM.
 */
export function aggregateFeed({ entriesByUid = {}, players = {}, contacts = {}, myUid = "", masterUid = "", localEntries = [], seeds = FEED_SEEDS } = {}) {
  const fmt = (d) => {
    d = String(d || "").replace(/\D/g, "");
    return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d;
  };
  const nameFor = (uid) => {
    if (!uid || uid === "local" || (myUid && uid === myUid)) return "Você";
    const known = Object.values(contacts || {}).find((c) => c && c.uid === uid);
    if (known && known.name) return String(known.name).slice(0, 30);
    const p = (players || {})[uid];
    if (p && p.name) return String(p.name).slice(0, 30);
    if (p && p.number) return fmt(p.number);
    return "Jogador";
  };
  const posts = new Map();
  const likes = new Map(); // postId -> Map(uid -> {on, t})
  const comments = new Map(); // postId -> [{...}]
  const addPost = (id, authorUid, authorName, t, text, img, flags = {}) => {
    if (!id || posts.has(id)) return;
    const post = { id, authorUid, authorName, t, text: String(text || "").slice(0, FEED_TEXT_MAX), likes: 0, likedByMe: false, comments: [], ...flags };
    if (feedImgOk(img)) post.img = img;
    if (post.text || post.img) posts.set(id, post);
  };
  for (const seed of seeds || []) {
    if (seed && seed.id) addPost(seed.id, "", seed.authorName || "NPC", seed.t, seed.text, null, { seed: true });
  }
  const addEntry = (actorUid, key, e, local) => {
    if (!e || typeof e !== "object" || !feedTimeOk(e.t)) return;
    if (e.kind === "post" && typeof e.text === "string") {
      const id = local ? (typeof e.id === "string" && e.id ? e.id : "") : `${actorUid}/${key}`;
      // PR 38: persona só no nó do mestre conhecido. Sem
      // `masterUid` (ou dono diferente), `authorName` é
      // ignorado e vale a identidade do dono do nó.
      const persona =
        !local && masterUid && actorUid === masterUid && typeof e.authorName === "string"
          ? e.authorName.replace(/\s+/g, " ").trim().slice(0, FEED_AUTHOR_MAX)
          : "";
      addPost(
        id,
        actorUid,
        persona || nameFor(actorUid),
        e.t,
        e.text,
        e.img,
        local ? { local: true } : persona ? { persona: true } : {},
      );
    } else if (e.kind === "like" && typeof e.post === "string" && e.post && typeof e.on === "boolean") {
      if (!likes.has(e.post)) likes.set(e.post, new Map());
      const byUser = likes.get(e.post);
      const prev = byUser.get(actorUid);
      if (!prev || e.t >= prev.t) byUser.set(actorUid, { on: e.on, t: e.t });
    } else if (e.kind === "comment" && typeof e.post === "string" && e.post && typeof e.text === "string" && e.text.trim()) {
      if (!comments.has(e.post)) comments.set(e.post, []);
      comments.get(e.post).push({
        id: local ? `local-comment-${e.t}-${comments.get(e.post).length}` : `${actorUid}/${key}`,
        authorUid: actorUid,
        authorName: nameFor(actorUid),
        t: e.t,
        text: e.text.slice(0, FEED_COMMENT_MAX),
      });
    }
  };
  for (const [uid, entries] of Object.entries(entriesByUid || {})) {
    if (!entries || typeof entries !== "object") continue;
    for (const [key, e] of Object.entries(entries)) addEntry(uid, key, e, false);
  }
  for (const e of sanitizeFeedLocal(localEntries)) addEntry(myUid || "local", e.id || "", e, true);
  const me = myUid || "local";
  for (const post of posts.values()) {
    const byUser = likes.get(post.id);
    if (byUser) {
      post.likes = [...byUser.values()].filter((l) => l.on).length;
      post.likedByMe = !!(byUser.get(me) && byUser.get(me).on);
    }
    post.comments = (comments.get(post.id) || []).sort((a, b) => a.t - b.t);
  }
  return [...posts.values()].sort((a, b) => b.t - a.t || String(a.id).localeCompare(String(b.id)));
}

/** Debounce do save online (original: 400 ms). */
export const PHONE_CLOUD_SAVE_MS = 400;
/** Espera antes de reposicionar o vídeo do Spotifai ao abrir (original: 300 ms). */
export const PHONE_MUSIC_PLACE_MS = 300;
/** Espera antes de rerenderizar após tirar a foto (original: 250 ms). */
export const PHONE_SHOOT_RERENDER_MS = 250;
/** Ligação falsa: tempo até virar "não atende" (original: 3500 ms). */
export const PHONE_FAKE_NOPE_MS = 3500;
/** Ligação falsa: tempo até limpar a tela após "não atende" (original: 2500 ms). */
export const PHONE_FAKE_CLEAR_MS = 2500;
/** Tick do relógio da ligação (original: 1000 ms). */
export const PHONE_CALL_TICK_MS = 1000;
/** Intervalo do relógio do celular (original: 20000 ms). */
export const PHONE_CLOCK_MS = 20000;
/** Tick do cronômetro do Relógio (PR 36: décimos de segundo). */
export const PHONE_SW_TICK_MS = 100;

/** Storage em memória (fallback para Node/testes; o navegador usa o localStorage real). */
function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
}

export function createPhone({ state, runtime = {}, env = null, hooks = {}, storage = null } = {}) {
  if (!state) {
    throw new Error("createPhone({ state }): state é obrigatório.");
  }

  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const win =
    hooks.window !== undefined
      ? hooks.window
      : typeof window !== "undefined"
        ? window
        : null;
  const getEl = hooks.getEl || $;
  const setTimeoutFn =
    hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutFn =
    hooks.clearTimeout || ((id) => clearTimeout(id));
  const setIntervalFn =
    hooks.setInterval ||
    (win && typeof win.setInterval === "function"
      ? (fn, ms) => win.setInterval(fn, ms)
      : (fn, ms) => setInterval(fn, ms));
  const clearIntervalFn =
    hooks.clearInterval ||
    (win && typeof win.clearInterval === "function"
      ? (id) => win.clearInterval(id)
      : (id) => clearInterval(id));
  const warn = hooks.warn || ((...args) => console.warn(...args));
  const notify =
    hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const phoneStorage =
    storage ||
    hooks.storage ||
    (typeof globalThis !== "undefined" && globalThis.localStorage
      ? globalThis.localStorage
      : memoryStorage());
  // `Audio` injetável (o original usa `new Audio(...)` direto).
  // Resolvido na hora do uso (PR 35): capturar o construtor na
  // criação do módulo deixava o ringtone mudo para sempre se o
  // `Audio` só aparecesse depois do `createPhone`.
  const createAudio = (src) => {
    if (typeof hooks.createAudio === "function") return hooks.createAudio(src);
    if (win && win.Audio) return new win.Audio(src);
    if (typeof Audio !== "undefined") return new Audio(src);
    return null;
  };
  // `document.createElement("canvas")` injetável (o original usa o
  // `document` direto; o fake de `document` dos testes não cria
  // canvas de verdade, então os testes passam um aqui).
  const createCanvasEl =
    hooks.createCanvas ||
    (doc ? (tag) => doc.createElement(tag) : null);

  const isOnline = () => !!(env && env.playersOnline);
  const getCloud = () => hooks.cloud || null;
  const cloudNumber = () => {
    const c = getCloud();
    return c && typeof c.number === "string" ? c.number : "";
  };
  const cloudUid = () => {
    const c = getCloud();
    return c && typeof c.uid === "string" ? c.uid : "";
  };
  const getMap = () => hooks.map || runtime.map || null;
  // PR 36 (Mapinha): o MapLibre chega por `hooks.mapLib`
  // (ligado no main.js desde o PR 11) ou pelo global do CDN.
  // Sem nenhum dos dois (Node/testes), a tela mostra o
  // estado vazio em vez de lançar.
  const getMapLib = () =>
    hooks.mapLib || (win && win.maplibregl) || null;
  // Relógio monotônico do app para o cronômetro (o
  // `hooks.now` do main.js é performance.now; sem ele,
  // Date.now basta para um cronômetro de sessão).
  const nowFn = () => (typeof hooks.now === "function" ? hooks.now() : Date.now());
  const tokenMarkers = () => runtime.tokenMarkers || new Map();

  // --- adaptadores do cloud (12e): no-op / null sem Firebase --------
  const cloudSavePhone = () => {
    const c = getCloud();
    if (c && typeof c.savePhone === "function") return c.savePhone();
  };
  const cloudLookupNumber = async (digits) => {
    const c = getCloud();
    return c && typeof c.lookupNumber === "function" ? c.lookupNumber(digits) : null;
  };
  const cloudPlayerName = async (uid) => {
    const c = getCloud();
    return c && typeof c.playerName === "function" ? c.playerName(uid) : null;
  };
  const cloudSendRequest = async (uid) => {
    const c = getCloud();
    return c && typeof c.sendRequest === "function" ? c.sendRequest(uid) : null;
  };
  const cloudListenChat = (digits, uid) => {
    const c = getCloud();
    if (c && typeof c.listenChat === "function") c.listenChat(digits, uid);
  };
  const cloudWatchRequest = (digits, uid) => {
    const c = getCloud();
    if (c && typeof c.watchRequest === "function") c.watchRequest(digits, uid);
  };
  const cloudSendChat = (uid, text) => {
    const c = getCloud();
    if (c && typeof c.sendChat === "function") c.sendChat(uid, text);
  };
  // PR 36 — grupos do LilZap (adaptadores, no-op sem cloud):
  // criar devolve `{ gid, name, members, createdBy, t }` (ou
  // null offline); escutar/enviar usam o gid da conversa.
  const cloudCreateGroup = async (name, members) => {
    const c = getCloud();
    return c && typeof c.createGroup === "function" ? c.createGroup(name, members) : null;
  };
  const cloudListenGroup = (gid) => {
    const c = getCloud();
    if (c && typeof c.listenGroup === "function") c.listenGroup(gid);
  };
  const cloudSendGroupChat = (gid, text) => {
    const c = getCloud();
    if (c && typeof c.sendGroupChat === "function") c.sendGroupChat(gid, text);
  };
  // PR 65 — adicionar pessoa a grupo existente: o cloud monta
  // o gid novo, escreve os convites e devolve os metadados
  // (com `prevGids`/`replaces`) para este celular trocar a
  // entrada antiga pela nova sem perder o histórico.
  const cloudAddToGroup = async (gid, member) => {
    const c = getCloud();
    return c && typeof c.addToGroup === "function" ? c.addToGroup(gid, member) : null;
  };
  const cloudCallStart = (uid, name) => {
    const c = getCloud();
    if (c && typeof c.callStart === "function") c.callStart(uid, name);
  };
  // PR 37 — o contato é um NPC administrado pelo mestre? A
  // definição do uid derivado vive no cloud (`isNpcUid`);
  // sem cloud (local/teste isolado), o padrão do uid basta.
  const isNpcUid = (uid) => {
    const c = getCloud();
    return c && typeof c.isNpcUid === "function" ? c.isNpcUid(uid) : /^npc~[^~]+~\d{11}$/.test(String(uid || ""));
  };
  const cloudCallAccept = () => {
    const c = getCloud();
    if (c && typeof c.callAccept === "function") c.callAccept();
  };
  const cloudCallEnd = (status) => {
    const c = getCloud();
    if (c && typeof c.callEnd === "function") c.callEnd(status);
  };
  // PR 36 — InstaGrão: o cloud escuta `players` + o
  // `chats/feed_{uid}` de cada jogador e publica/curte/comenta
  // sempre no MEU nó. Sem cloud (local), o feed usa só
  // `phone.data.feedLocal` + sementes.
  const cloudListenFeed = () => {
    const c = getCloud();
    if (c && typeof c.listenFeed === "function") c.listenFeed();
  };
  const cloudFeedPublish = (entry) => {
    const c = getCloud();
    return c && typeof c.feedPublish === "function" ? c.feedPublish(entry) : null;
  };
  const cloudFeedLike = (postId, on) => {
    const c = getCloud();
    return c && typeof c.feedLike === "function" ? c.feedLike(postId, on) : null;
  };
  const cloudFeedComment = (postId, text) => {
    const c = getCloud();
    return c && typeof c.feedComment === "function" ? c.feedComment(postId, text) : null;
  };
  // PR 39 — Gazeta: o cloud escuta a notícia do dia do mestre
  // (`chats/gazeta_{uidDoMestre}/atual`) e guarda em
  // `cloud.gmNews`; a tela só lê daí. Sem cloud (local), a
  // Gazeta fica só com a edição automática.
  const cloudListenGazeta = () => {
    const c = getCloud();
    if (c && typeof c.listenGazeta === "function") c.listenGazeta();
  };
  const gmNews = () => {
    const c = getCloud();
    return (c && c.gmNews) || null;
  };
  // PR 45 — Banco: o cloud escuta o livro-razão do mestre
  // (`chats/bank_{mestre}/ledger` + `results`) e expõe o
  // estado saneado; transferir grava a intenção no meu nó e
  // o mestre valida/lança. Sem cloud, saldo é R$ 0 e a
  // transferência é recusada com aviso (nada fingido).
  const cloudListenBank = () => {
    const c = getCloud();
    if (c && typeof c.listenBank === "function") c.listenBank();
  };
  const bankState = () => {
    const c = getCloud();
    return c && typeof c.bankState === "function"
      ? c.bankState()
      : { entries: [], results: {}, loaded: false, online: false };
  };
  const cloudBankTransfer = async (payload) => {
    const c = getCloud();
    return c && typeof c.bankTransfer === "function"
      ? c.bankTransfer(payload)
      : { ok: false, error: "Entre numa sala online para usar o banco." };
  };
  // `FileReader`/`Image` resolvidos na hora do uso (como o
  // `Audio` da PR 35): no navegador vêm da janela; nos testes,
  // de `hooks`. Sem eles, importar foto avisa em vez de lançar.
  const fileReaderCtor = () =>
    hooks.FileReader || (win && win.FileReader) || (typeof FileReader !== "undefined" ? FileReader : null);
  const imageCtor = () =>
    hooks.Image || (win && win.Image) || (typeof Image !== "undefined" ? Image : null);

  const phone = {
    open: false,
    max: false,
    view: "home",
    arg: null,
    data: {
      gallery: [], chats: {}, notes: "", contacts: {}, number: "",
      // PR 36: grupos do LilZap, ajustes e registros locais do
      // InstaGrão. Saves antigos não têm os campos — os padrões
      // valem e nada do que já existia é apagado (ver
      // `phoneFill`).
      groups: {},
      settings: { brightness: 1, wallpaper: "preto" },
      feedLocal: [],
    },
    feedOpenComments: {},
    commentDrafts: {},
    postDraft: "",
    health: { battery: 100, broken: false },
    call: null,
    cloudChats: {},
    // PR 36: mensagens dos grupos por gid e rascunho da tela
    // "Novo grupo" (nome + contatos marcados), para o
    // rerender não perder a seleção.
    groupChats: {},
    groupDraft: { name: "", selected: {} },
    // PR 65: prévia do papel de parede importado (sessão apenas;
    // só entra em `phone.data.settings` ao confirmar em Ajustes).
    wallpaperPreview: null,
    requests: {},
    reqNames: {},
    // PR 45: rascunho/estado da tela do banco (sessão apenas;
    // nunca entra em `phone.data` nem no save do celular).
    bankDraft: { number: "", amount: "", desc: "" },
    bankError: "",
    bankNotice: "",
    bankPendingId: "",
  };
  const contactStatus = (c) => (c && c.status) || "accepted"; // contatos antigos (sem status) valem como aceitos
  const contactByUid = (uid) => Object.entries(phone.data.contacts || {}).find(([, c]) => c && c.uid === uid) || null;
  const pendingRequests = () => Object.entries(phone.requests || {}).filter(([, r]) => r && r.number && r.status === "pending");

  const fmtNumber = (d) => {
    d = String(d || "").replace(/\D/g, "");
    return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d;
  };
  const genNumber = () => "119" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
  const phoneNumber = () => (isOnline() ? cloudNumber() : phone.data.number);
  const phoneDead = () => phone.health.battery <= 0;

  // --- PR 41: clima real (Open-Meteo) -------------------------------
  // Estado só de sessão + cache local próprio. Nada entra em
  // `phone.data`: clima não é dado do personagem, não sincroniza
  // e não pode apagar contatos/mensagens em save nenhum.
  const fetchFn = () =>
    hooks.fetch ||
    (win && typeof win.fetch === "function" ? win.fetch.bind(win) : null) ||
    (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
  let weather = { status: "idle", data: null, fetchedAt: 0 };
  let weatherInFlight = null;
  let weatherTimer = 0;
  let weatherLastAttempt = 0;
  try {
    const cached = JSON.parse(phoneStorage.getItem(WEATHER_CACHE_KEY) || "null");
    const data = cached ? sanitizeWeatherData(cached.data) : null;
    if (data && Number.isFinite(Number(cached.fetchedAt))) {
      weather = { status: "stale", data, fetchedAt: Number(cached.fetchedAt) };
    }
  } catch (_) {}

  function weatherRenderIfOpen() {
    if (phone.view === "clima") phoneRender();
  }

  function fetchWeather(force = false) {
    if (weatherInFlight) return weatherInFlight;
    if (!force && weather.data && Date.now() - weather.fetchedAt < WEATHER_REFRESH_MS) {
      return Promise.resolve(weather);
    }
    // Sem isto, o rerender pós-falha chamaria ensureWeather de
    // novo e buscaria em loop apertado estando offline.
    if (!force && Date.now() - weatherLastAttempt < 60 * 1000) {
      return Promise.resolve(weather);
    }
    weatherLastAttempt = Date.now();
    const doFetch = fetchFn();
    if (!doFetch) {
      weather = { ...weather, status: weather.data ? "stale" : "offline" };
      weatherRenderIfOpen();
      return Promise.resolve(weather);
    }
    weather = { ...weather, status: weather.data ? "stale" : "loading" };
    let timeoutId = 0;
    const timeout = new Promise((_, reject) => {
      timeoutId = setTimeoutFn(() => reject(new Error("clima: tempo esgotado")), 8000);
    });
    weatherInFlight = Promise.race([doFetch(OPEN_METEO_URL), timeout])
      .then((res) => {
        if (!res || res.ok === false) throw new Error(`clima: HTTP ${res ? res.status : "sem resposta"}`);
        return res.json();
      })
      .then((payload) => {
        const data = parseOpenMeteoWeather(payload, Date.now());
        if (!data) throw new Error("clima: resposta inesperada");
        weather = { status: "ready", data, fetchedAt: data.fetchedAt };
        try {
          phoneStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({ data, fetchedAt: data.fetchedAt }));
        } catch (_) {}
      })
      .catch(() => {
        // Offline/sem rede: último dado real (stale) ou reserva
        // fictícia rotulada (offline) — o app nunca quebra.
        weather = { ...weather, status: weather.data ? "stale" : "offline" };
      })
      .finally(() => {
        if (timeoutId) clearTimeoutFn(timeoutId);
        weatherInFlight = null;
        weatherRenderIfOpen();
      });
    return weatherInFlight;
  }

  /** Abrir o app de clima: busca se vencido e agenda o auto-refresh. */
  function ensureWeather() {
    if (!weatherTimer) {
      weatherTimer = setIntervalFn(() => {
        if (!phoneDead()) fetchWeather(true);
      }, WEATHER_REFRESH_MS);
    }
    fetchWeather(false);
  }

  function phoneLoad() {
    try {
      const raw = JSON.parse(phoneStorage.getItem(PHONE_KEY) || "null");
      if (raw && typeof raw === "object") phoneFill(raw);
    } catch (_) {}
    if (!phone.data.number) {
      phone.data.number = genNumber();
      phoneSave();
    }
  }
  // PR 36 — metadados de grupo vindos do save/convite: só
  // entradas bem-formadas entram, mas campos extras dentro do
  // grupo são preservados (nunca descartar dado em silêncio).
  function sanitizeGroups(rawGroups) {
    const out = {};
    if (!rawGroups || typeof rawGroups !== "object" || Array.isArray(rawGroups)) return out;
    for (const [gid, g] of Object.entries(rawGroups)) {
      if (gid === "__proto__" || gid === "constructor" || gid === "prototype") continue;
      if (!g || typeof g !== "object" || Array.isArray(g)) continue;
      const seen = new Set();
      const members = (Array.isArray(g.members) ? g.members : [])
        .filter((m) => m && typeof m === "object" && typeof m.uid === "string" && m.uid && !seen.has(m.uid) && seen.add(m.uid))
        .map((m) => ({ ...m, uid: m.uid, number: typeof m.number === "string" ? m.number : "" }));
      const meta = {
        ...g,
        name: typeof g.name === "string" && g.name.trim() ? g.name.slice(0, 60) : "Grupo",
        members,
        createdBy: typeof g.createdBy === "string" ? g.createdBy : "",
        t: Number.isFinite(Number(g.t)) ? Number(g.t) : 0,
      };
      // PR 65: cadeia de gids anteriores (histórico de quem já
      // era membro) saneada; lixo sai, grupo antigo sem os
      // campos continua idêntico.
      const prev = [...new Set(Array.isArray(g.prevGids) ? g.prevGids : [])]
        .filter((x) => typeof x === "string" && /^g_[^\s]+$/.test(x) && x !== gid)
        .slice(-20);
      if (prev.length) meta.prevGids = prev;
      else delete meta.prevGids;
      if (typeof g.replaces === "string" && /^g_[^\s]+$/.test(g.replaces) && g.replaces !== gid)
        meta.replaces = g.replaces;
      else delete meta.replaces;
      out[gid] = meta;
    }
    return out;
  }
  function phoneFill(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) raw = {};
    const d = phone.data;
    // PR 36 — preservação: campo desconhecido de topo (de um
    // app futuro, por exemplo) sobrevive ao round-trip em vez
    // de ser descartado aqui e apagado no próximo save. O que
    // já estava na memória e não veio no raw também fica: um
    // save online antigo não apaga dado local mais novo.
    const known = new Set(["gallery", "chats", "notes", "contacts", "number", "groups", "settings", "feedLocal"]);
    for (const [k, v] of Object.entries(raw)) {
      if (known.has(k)) continue;
      // `__proto__` como dado, nunca como protótipo do objeto.
      if (k === "__proto__")
        Object.defineProperty(d, k, { value: v, enumerable: true, writable: true, configurable: true });
      else d[k] = v;
    }
    d.gallery = Array.isArray(raw.gallery) ? raw.gallery.filter((x) => typeof x === "string" && x.startsWith("data:image/")).slice(0, 12) : [];
    d.chats = raw.chats && typeof raw.chats === "object" ? raw.chats : {};
    d.notes = typeof raw.notes === "string" ? raw.notes.slice(0, 4000) : "";
    d.contacts = raw.contacts && typeof raw.contacts === "object" ? raw.contacts : {};
    // groups/settings: lê do raw quando bem-formados; ausentes
    // ou inválidos NÃO zeram o que já existe (save antigo).
    if (raw.groups && typeof raw.groups === "object" && !Array.isArray(raw.groups)) d.groups = sanitizeGroups(raw.groups);
    else if (!d.groups || typeof d.groups !== "object") d.groups = {};
    if (raw.settings && typeof raw.settings === "object" && !Array.isArray(raw.settings)) d.settings = raw.settings;
    else if (!d.settings || typeof d.settings !== "object") d.settings = {};
    if (!isOnline() && typeof raw.number === "string") d.number = raw.number;
    // PR 36: save antigo (sem os campos) NÃO apaga ajustes nem
    // posts locais que já estão neste aparelho; campo presente
    // e bem-formado é saneado (brilho com piso, só registros
    // válidos, chaves desconhecidas de `settings` preservadas).
    // Tipo inválido também não zera o que existe na memória.
    if (raw.settings && typeof raw.settings === "object" && !Array.isArray(raw.settings))
      d.settings = sanitizePhoneSettings(raw.settings);
    if (Array.isArray(raw.feedLocal)) d.feedLocal = sanitizeFeedLocal(raw.feedLocal);
    phoneApplySettings();
  }
  let phoneSaveTimer = 0;
  function phoneSave() {
    if (isOnline()) {
      clearTimeoutFn(phoneSaveTimer);
      phoneSaveTimer = setTimeoutFn(cloudSavePhone, PHONE_CLOUD_SAVE_MS);
      return;
    }
    for (let tries = 0; tries < 6; tries++) {
      try {
        phoneStorage.setItem(PHONE_KEY, JSON.stringify(phone.data));
        return;
      } catch (_) {
        if (!phone.data.gallery.length) return;
        phone.data.gallery.pop(); // espaço cheio: descarta a foto mais antiga
      }
    }
  }

  // PR 36 — Ajustes: brilho (`filter` na tela, com piso para
  // não ficar ilegível) e papel de parede da tela inicial.
  // Reaplicado a cada render e ao carregar (`phoneFill`), para
  // sobreviver a reload e à troca de aparelho (online).
  function phoneApplySettings() {
    if (!doc) return;
    const scr = getEl("ph-screen");
    if (!scr) return;
    const settings = sanitizePhoneSettings(phone.data.settings);
    phone.data.settings = settings;
    scr.style.filter = `brightness(${settings.brightness})`;
    scr.dataset.wallpaper = settings.wallpaper;
    // PR 65: a foto própria vai numa variável CSS; a regra da
    // home (`[data-wallpaper="proprio"][data-view="home"]`) é
    // quem a mostra — nas outras telas (câmera inclusa) nada
    // muda. Sem foto, `none` limpa qualquer resíduo.
    if (scr.style && typeof scr.style.setProperty === "function")
      scr.style.setProperty(
        "--ph-wall-img",
        settings.wallpaper === PHONE_WALLPAPER_CUSTOM && settings.wallpaperImage
          ? `url("${settings.wallpaperImage}")`
          : "none",
      );
  }
  function phoneSetBrightness(value) {
    const settings = sanitizePhoneSettings({ ...phone.data.settings, brightness: Number(value) });
    phone.data.settings = settings;
    phoneApplySettings();
    return settings.brightness;
  }
  function phoneSetWallpaper(id) {
    // PR 65: "proprio" sem foto guardada não troca nada (o
    // saneamento também barraria, voltando ao preto e
    // apagando a escolha de cor atual sem o jogador pedir).
    const current = sanitizePhoneSettings(phone.data.settings);
    if (id === PHONE_WALLPAPER_CUSTOM && !current.wallpaperImage) return current.wallpaper;
    const settings = sanitizePhoneSettings({ ...phone.data.settings, wallpaper: id });
    phone.data.settings = settings;
    phoneApplySettings();
    phoneSave();
    if (phone.open) phoneRender();
    return settings.wallpaper;
  }
  /** PR 65 — confirma a prévia importada como papel de parede. */
  function phoneApplyWallpaperPreview() {
    if (!wallpaperImgOk(phone.wallpaperPreview)) return false;
    phone.data.settings = sanitizePhoneSettings({
      ...phone.data.settings,
      wallpaper: PHONE_WALLPAPER_CUSTOM,
      wallpaperImage: phone.wallpaperPreview,
    });
    phone.wallpaperPreview = null;
    phoneApplySettings();
    phoneSave();
    if (phone.open) phoneRender();
    return true;
  }
  /** PR 65 — descarta a prévia; o papel atual não muda. */
  function phoneCancelWallpaperPreview() {
    phone.wallpaperPreview = null;
    if (phone.open) phoneRender();
  }
  /**
   * PR 65 — remove a foto própria guardada. Se ela era o papel
   * atual, volta ao preto; cores e o resto dos ajustes ficam.
   */
  function phoneRemoveWallpaperImage() {
    const settings = { ...sanitizePhoneSettings(phone.data.settings) };
    delete settings.wallpaperImage;
    if (settings.wallpaper === PHONE_WALLPAPER_CUSTOM) settings.wallpaper = "preto";
    phone.data.settings = sanitizePhoneSettings(settings);
    phone.wallpaperPreview = null;
    phoneApplySettings();
    phoneSave();
    if (phone.open) phoneRender();
    return phone.data.settings.wallpaper;
  }

  function phoneToggle() {
    phone.open = !phone.open;
    if (!phone.open) phone.max = false;
    phoneApplyShell();
  }
  function phoneEscape() {
    if (phone.max) phone.max = false;
    else phone.open = false;
    phoneApplyShell();
  }
  function phoneApplyShell() {
    if (!doc) return;
    getEl("phone").hidden = !phone.open;
    getEl("phone").classList.toggle("is-max", phone.max);
    getEl("phone-fab").hidden = phone.open;
    if (phone.open) getEl("phone-fab").classList.remove("has-new");
    getEl("ph-expand").title = phone.max ? "Reduzir celular" : "Ampliar celular";
    getEl("ph-expand").innerHTML = ic(phone.max ? "shrink" : "expand");
    if (phone.open) phoneRender();
    // Após a transição de abrir/ampliar (300 ms), os hosts
    // persistentes (vídeo e Mapinha) são reposicionados.
    setTimeoutFn(() => {
      phonePlaceMusic();
      phonePlaceMap();
    }, PHONE_MUSIC_PLACE_MS);
  }
  function phoneGo(view, arg = null) {
    phone.view = view;
    phone.arg = arg;
    phoneRender();
  }
  function phoneClock() {
    const el = getEl("ph-clock");
    if (el) el.textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  function phoneApplyHealth() {
    if (!doc) return;
    const scr = getEl("ph-screen");
    if (!scr) return;
    scr.classList.toggle("is-dead", phoneDead());
    scr.classList.toggle("is-broken", !!phone.health.broken && !phoneDead());
    const b = getEl("ph-bat");
    if (b) b.textContent = `5G ${phone.health.battery}%`;
    if (phone.open) phoneRender();
  }
  function phoneNotify() {
    if (!doc) return;
    if (!phone.open) getEl("phone-fab").classList.add("has-new");
    try {
      const AC = win && (win.AudioContext || win.webkitAudioContext);
      if (!AC) return;
      const ctx = new AC();
      const o = ctx.createOscillator(),
        g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.value = 0.05;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.12);
    } catch (_) {}
  }

  // ---------- YouTube (Spotifai) ----------
  let ytPlayer = null,
    ytApi = null;
  const ytId = (u) => {
    const m = String(u || "").match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  };
  function ytLoadApi() {
    if (win && win.YT && win.YT.Player) return Promise.resolve();
    if (ytApi) return ytApi;
    // Sem navegador não há API do YouTube para carregar.
    if (!win || !doc) return Promise.resolve();
    ytApi = new Promise((res) => {
      win.onYouTubeIframeAPIReady = res;
      const sc = doc.createElement("script");
      sc.src = "https://www.youtube.com/iframe_api";
      doc.head.appendChild(sc);
    });
    return ytApi;
  }
  async function ytPlay(url) {
    const id = ytId(url);
    if (!id) return notify("Link do YouTube inválido.", "warn");
    await ytLoadApi();
    if (!win || !win.YT || !win.YT.Player) return;
    if (ytPlayer && ytPlayer.loadVideoById) {
      ytPlayer.loadVideoById(id);
      return;
    }
    ytPlayer = new win.YT.Player("ph-yt", {
      videoId: id,
      playerVars: { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1 },
      events: { onReady: (e) => e.target.playVideo() },
    });
    phoneMusicNow(id);
  }
  function phoneMusicNow(id) {
    phone.music = id;
    if (!doc) return;
    getEl("ph-music-host").classList.add("has-video");
    phonePlaceMusic();
  }
  function ytCmd(cmd) {
    if (!ytPlayer || !ytPlayer.getPlayerState) return;
    if (cmd === "toggle") (ytPlayer.getPlayerState() === 1 ? ytPlayer.pauseVideo() : ytPlayer.playVideo());
    else if (cmd === "back") ytPlayer.seekTo(Math.max(0, ytPlayer.getCurrentTime() - 10), true);
    else if (cmd === "fwd") ytPlayer.seekTo(ytPlayer.getCurrentTime() + 10, true);
  }
  /** O vídeo vive fora da lista de telas (para não parar ao trocar de app) e é posicionado sobre o "slot". */
  function phonePlaceMusic() {
    const host = getEl("ph-music-host"),
      scr = getEl("ph-screen");
    if (!host || !scr) return;
    const slot = scr.querySelector(".ph-yt-slot");
    if (phone.view !== "music" || !slot || phoneDead()) {
      host.classList.add("is-away");
      return;
    }
    host.classList.remove("is-away");
    const a = scr.getBoundingClientRect(),
      b = slot.getBoundingClientRect();
    host.style.left = `${b.left - a.left}px`;
    host.style.top = `${b.top - a.top}px`;
    host.style.width = `${b.width}px`;
    host.style.height = `${b.height}px`;
  }

  // ---------- PR 36: grupos do LilZap (telas e agenda própria) ----------
  function groupMeta(gid) {
    const g = (phone.data.groups || {})[gid];
    return g && typeof g === "object" ? g : null;
  }
  /**
   * Nome de quem mandou, na MINHA agenda: contato salvo mostra
   * o nome que eu dei (mesmo pendente); desconhecido mostra o
   * número dos metadados do grupo, tocável para salvar.
   */
  function phoneGroupSender(gid, uid) {
    if (uid && uid === cloudUid()) return { label: "Você", known: true, number: cloudNumber() };
    const known = uid ? contactByUid(uid) : null;
    if (known) return { label: known[1].name || fmtNumber(known[0]), known: true, number: known[0] };
    const meta = groupMeta(gid);
    const member = meta && (meta.members || []).find((m) => m && m.uid === uid);
    const number = member && typeof member.number === "string" ? member.number : "";
    return { label: number ? fmtNumber(number) : "Participante", known: false, number };
  }
  /**
   * PR 65 — mensagens visíveis do grupo: as do gid atual mais
   * as dos gids anteriores (`prevGids`) dos quais eu já era
   * membro, mescladas por tempo. Quem acabou de entrar não tem
   * `prevGids`, então não vê conversa anterior à entrada; quem
   * já estava não perde nada quando o gid muda ao adicionar
   * alguém. Nada é copiado/apagado no Firebase: cada gid
   * continua com as suas mensagens.
   */
  function groupMessages(gid) {
    const meta = groupMeta(gid);
    const gids = [...((meta && meta.prevGids) || []), gid];
    const out = [];
    for (const g of gids) for (const m of phone.groupChats[g] || []) out.push(m);
    return out
      .map((m, i) => [m, i])
      .sort((a, b) => ((a[0].t || 0) - (b[0].t || 0)) || a[1] - b[1])
      .map(([m]) => m);
  }
  function lastGroupMsg(gid) {
    const a = groupMessages(gid);
    return a.length ? a[a.length - 1] : null;
  }
  function groupListHTML() {
    const groups = Object.entries(phone.data.groups || {})
      .filter(([, g]) => g && typeof g === "object")
      .sort(([ga, a], [gb, b]) => ((lastGroupMsg(gb) || {}).t || b.t || 0) - ((lastGroupMsg(ga) || {}).t || a.t || 0));
    return groups
      .map(([gid, g]) => {
        const last = lastGroupMsg(gid);
        const sub = last
          ? `${phoneGroupSender(gid, last.from).label}: ${last.text}`
          : `${(g.members || []).length} participantes`;
        return `<button type="button" class="ph-contact ph-group-item" data-act="open-group" data-group="${escapeHTML(gid)}"><span class="ph-av ph-group-av">${escapeHTML(initials(g.name))}</span><span class="ph-cinfo"><b>${escapeHTML(g.name)}</b><small>${escapeHTML(sub)}</small></span></button>`;
      })
      .join("");
  }
  function renderNewGroup(v) {
    // PR 37: NPC administrado pelo mestre não entra em grupo
    // (a administração é 1:1 por celular; o convite iria
    // para um inbox que ninguém lê).
    const eligible = Object.entries(phone.data.contacts || {}).filter(
      ([, c]) => c && c.uid && contactStatus(c) === "accepted" && !isNpcUid(c.uid),
    );
    const draft = phone.groupDraft;
    v.innerHTML = `<div class="ph-page"><h4>Novo grupo</h4>
      <form id="ph-group-form" class="ph-form" autocomplete="off">
        <input id="ph-group-name" type="text" maxlength="60" placeholder="Nome do grupo" value="${escapeHTML(draft.name || "")}" />
        <p class="ph-empty ph-group-hint">Escolha quem entra no grupo:</p>
        <div class="ph-group-picks">${
          eligible.length
            ? eligible
                .map(
                  ([n, c]) => `<label class="ph-group-check-row"><input type="checkbox" class="ph-group-check" data-uid="${escapeHTML(c.uid)}" data-number="${escapeHTML(n)}" ${draft.selected[c.uid] ? "checked" : ""} /><span class="ph-av">${escapeHTML(initials(c.name))}</span><span class="ph-cinfo"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(fmtNumber(n))}</small></span></label>`,
                )
                .join("")
            : '<p class="ph-empty">Nenhum contato aceito ainda. Adicione contatos para criar um grupo.</p>'
        }</div>
        <p class="ph-empty" id="ph-group-err"></p>
        <button type="submit" class="ph-btn">Criar grupo</button>
        <p class="ph-empty">Depois dá para adicionar mais pessoas no grupo.</p>
      </form></div>`;
  }
  function renderGroupChat(v) {
    const gid = phone.arg;
    const meta = groupMeta(gid);
    if (!meta) return phoneGo("zap");
    const msgs = groupMessages(gid);
    const keep = getEl("ph-msg-input") ? getEl("ph-msg-input").value : "";
    const membersLabel = (meta.members || []).map((m) => phoneGroupSender(gid, m.uid).label).join(", ");
    v.innerHTML = `<div class="ph-page ph-chat"><h4>${escapeHTML(meta.name)}</h4>
      <p class="ph-group-members">${escapeHTML(membersLabel)}</p>
      <button type="button" class="ph-btn ph-group-add-btn" data-act="add-to-group">+ Adicionar pessoa</button>
      <div class="ph-msgs" id="ph-msgs">${msgs
        .map((m) => {
          const mine = m.from === cloudUid();
          const sender = mine ? null : phoneGroupSender(gid, m.from);
          const head = mine
            ? ""
            : sender.known
              ? `<span class="ph-group-sender">${escapeHTML(sender.label)}</span>`
              : sender.number
                ? `<button type="button" class="ph-group-sender is-unknown" data-act="save-unknown" data-number="${escapeHTML(sender.number)}" aria-label="Salvar contato ${escapeHTML(sender.label)}">${escapeHTML(sender.label)}</button>`
                : `<span class="ph-group-sender">${escapeHTML(sender.label)}</span>`;
          return `<div class="ph-msg ph-group-msg ${mine ? "out" : "in"}">${head}<span class="ph-group-text">${escapeHTML(m.text)}</span></div>`;
        })
        .join("")}</div>
      <form class="ph-compose" id="ph-compose"><input id="ph-msg-input" type="text" maxlength="200" placeholder="Mensagem" autocomplete="off" /><button type="submit" class="ph-send" aria-label="Enviar">➤</button></form></div>`;
    getEl("ph-msg-input").value = keep;
    const box = getEl("ph-msgs");
    box.scrollTop = box.scrollHeight;
  }

  /**
   * PR 65 — tela "Adicionar pessoa": só contatos aceitos da
   * MINHA agenda, com conta (uid), fora do grupo e que não
   * sejam NPC do mestre (PR 37). Tocar adiciona na hora.
   */
  function renderGroupAdd(v) {
    const gid = phone.arg;
    const meta = groupMeta(gid);
    if (!meta) return phoneGo("zap");
    const memberUids = new Set((meta.members || []).map((m) => m.uid));
    const eligible = Object.entries(phone.data.contacts || {}).filter(
      ([, c]) => c && c.uid && contactStatus(c) === "accepted" && !isNpcUid(c.uid) && !memberUids.has(c.uid),
    );
    v.innerHTML = `<div class="ph-page"><h4>Adicionar pessoa</h4>
      <p class="ph-empty ph-group-hint">Quem você adicionar entra em “${escapeHTML(meta.name)}” a partir de agora, sem ver as mensagens anteriores.</p>
      <div class="ph-group-picks">${
        eligible.length
          ? eligible
              .map(
                ([n, c]) => `<button type="button" class="ph-group-add-row" data-act="add-person" data-uid="${escapeHTML(c.uid)}" data-number="${escapeHTML(n)}"><span class="ph-av">${escapeHTML(initials(c.name))}</span><span class="ph-cinfo"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(fmtNumber(n))}</small></span></button>`,
              )
              .join("")
          : '<p class="ph-empty">Nenhum contato aceito fora do grupo. Adicione a pessoa aos seus contatos primeiro.</p>'
      }</div>
      <p class="ph-empty" id="ph-group-add-err"></p>
    </div>`;
  }

  // ---------- PR 36: InstaGrão / Ajustes (telas) ----------
  /** Feed agregado agora: jogadores da sala + locais + sementes. */
  function feedPosts() {
    const c = getCloud();
    return aggregateFeed({
      entriesByUid: (c && c.feedByUid) || {},
      players: (c && c.players) || {},
      contacts: phone.data.contacts,
      myUid: cloudUid(),
      // PR 38: uid do mestre (meta/master) — só o nó dele
      // pode assinar post como persona.
      masterUid: (c && c.masterUid) || "",
      localEntries: phone.data.feedLocal,
    });
  }
  const feedTime = (t) => {
    try {
      return new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    } catch (_) {
      return "";
    }
  };
  function renderFeed(v) {
    // Online, garante os listeners (idempotente no cloud); o
    // `cloudJoin` já liga, isto cobre abrir o app antes da sala.
    if (isOnline()) cloudListenFeed();
    const posts = feedPosts();
    const scroll = v.scrollTop || 0;
    const invite = posts.some((post) => !post.seed)
      ? ""
      : '<p class="ph-empty">Ainda ninguém da mesa postou por aqui. Seja o primeiro a largar um meme! 📸</p>';
    v.innerHTML = `<div class="ph-page"><h4>InstaGrão</h4>
      <button type="button" class="ph-btn ph-feed-new" data-act="feed-new">+ Novo post</button>
      ${invite}
      <div class="ph-feed">${posts.map((post) => {
        const open = !!phone.feedOpenComments[post.id];
        const comments = open
          ? `<div class="ph-comments">${post.comments.map((c) => `<p class="ph-comment"><b>${escapeHTML(c.authorName)}</b> ${escapeHTML(c.text)}</p>`).join("")}
              <form class="ph-comment-form" data-post="${escapeHTML(post.id)}" autocomplete="off">
                <input class="ph-comment-input" data-post="${escapeHTML(post.id)}" type="text" maxlength="${FEED_COMMENT_MAX}" placeholder="Comentar..." value="${escapeHTML(phone.commentDrafts[post.id] || "")}" />
                <button type="submit" class="ph-send" aria-label="Enviar comentário">➤</button>
              </form></div>`
          : "";
        return `<article class="ph-post" data-post-id="${escapeHTML(post.id)}">
          <div class="ph-post-head"><span class="ph-av">${escapeHTML(initials(post.authorName))}</span>
            <span class="ph-cinfo"><b>${escapeHTML(post.authorName)}</b><small>${escapeHTML(feedTime(post.t))}${post.seed || post.persona ? " · NPC" : ""}${post.local && isOnline() ? " · só neste aparelho" : ""}</small></span></div>
          ${post.img ? `<img class="ph-post-img" src="${post.img}" alt="Foto do post de ${escapeHTML(post.authorName)}" />` : ""}
          ${post.text ? `<p class="ph-post-text">${escapeHTML(post.text)}</p>` : ""}
          <div class="ph-post-actions">
            <button type="button" class="ph-like${post.likedByMe ? " is-liked" : ""}" data-act="feed-like" data-post="${escapeHTML(post.id)}" aria-pressed="${post.likedByMe ? "true" : "false"}" aria-label="Curtir">${post.likedByMe ? "❤️" : "🤍"} ${post.likes}</button>
            <button type="button" class="ph-like" data-act="feed-comments" data-post="${escapeHTML(post.id)}" aria-expanded="${open ? "true" : "false"}">💬 ${post.comments.length}</button>
          </div>${comments}</article>`;
      }).join("")}</div></div>`;
    if (scroll) v.scrollTop = scroll;
  }
  function renderFeedComposer(v) {
    const g = phone.data.gallery;
    const sel = typeof phone.arg === "number" && g[phone.arg] ? phone.arg : null;
    v.innerHTML = `<div class="ph-page"><h4>Novo post</h4>
      <form id="ph-post-form" class="ph-form" autocomplete="off">
        <textarea id="ph-post-text" class="ph-post-input" maxlength="${FEED_TEXT_MAX}" placeholder="Conta o meme...">${escapeHTML(phone.postDraft || "")}</textarea>
        ${sel !== null ? `<img class="ph-post-img" src="${g[sel]}" alt="Foto escolhida" />` : ""}
        ${g.length ? `<p class="ph-set-label">Foto da galeria (opcional)</p><div class="ph-pick">
          <button type="button" class="ph-pick-btn${sel === null ? " is-sel" : ""}" data-act="feed-pick" data-idx="-1">Sem foto</button>
          ${g.map((src, i) => `<button type="button" class="ph-pick-btn${sel === i ? " is-sel" : ""}" data-act="feed-pick" data-idx="${i}" aria-label="Usar foto ${i + 1}"><img src="${src}" alt="" /></button>`).join("")}
        </div>` : '<p class="ph-empty">Sem fotos na galeria ainda — poste só o texto ou importe uma foto na Galeria.</p>'}
        <button type="submit" class="ph-btn">Publicar no InstaGrão</button>
        <p class="ph-empty">${isOnline() ? "Todo mundo da mesa vai ver." : "Você está offline: o post fica neste aparelho."}</p>
      </form></div>`;
  }
  function renderSettings(v) {
    const settings = sanitizePhoneSettings(phone.data.settings);
    const pct = Math.round(settings.brightness * 100);
    // PR 65: foto própria (guardada ou em prévia) ao lado das
    // cores. A prévia NÃO aplica nada até confirmar.
    const preview = wallpaperImgOk(phone.wallpaperPreview) ? phone.wallpaperPreview : null;
    const customOpt = settings.wallpaperImage
      ? `<button type="button" class="ph-wall-opt${settings.wallpaper === PHONE_WALLPAPER_CUSTOM ? " is-sel" : ""}" data-act="set-wallpaper" data-wallpaper="${PHONE_WALLPAPER_CUSTOM}" aria-pressed="${settings.wallpaper === PHONE_WALLPAPER_CUSTOM ? "true" : "false"}"><span class="ph-wall-swatch is-proprio"><img src="${settings.wallpaperImage}" alt="" /></span>Minha foto</button>`
      : "";
    const wallExtra = preview
      ? `<div class="ph-wall-preview"><img src="${preview}" alt="Prévia do papel de parede" />
          <div class="ph-row"><button type="button" class="ph-btn" data-act="wallpaper-cancel">Cancelar</button><button type="button" class="ph-btn ok" data-act="wallpaper-apply">Usar esta foto</button></div>
        </div>`
      : `<label class="ph-btn ph-import ph-wall-import">${settings.wallpaperImage ? "Trocar foto própria" : "Usar foto do meu aparelho"}<input id="ph-wallpaper-file" class="ph-import-input" type="file" accept="image/*" /></label>
        ${settings.wallpaperImage ? '<button type="button" class="ph-btn danger ph-wall-remove" data-act="wallpaper-remove">Remover foto própria</button>' : ""}
        <p class="ph-empty">A foto fica só no seu celular — ninguém mais vê.</p>`;
    v.innerHTML = `<div class="ph-page"><h4>Ajustes</h4>
      <p class="ph-set-label">Brilho da tela <span id="ph-brightness-val">${pct}%</span></p>
      <input id="ph-brightness" class="ph-slider" type="range" min="${Math.round(PHONE_MIN_BRIGHTNESS * 100)}" max="100" step="1" value="${pct}" aria-label="Brilho da tela" />
      <p class="ph-set-label">Papel de parede</p>
      <div class="ph-wall-opts">${PHONE_WALLPAPERS.map((w) => `<button type="button" class="ph-wall-opt${settings.wallpaper === w.id ? " is-sel" : ""}" data-act="set-wallpaper" data-wallpaper="${w.id}" aria-pressed="${settings.wallpaper === w.id ? "true" : "false"}"><span class="ph-wall-swatch is-${w.id}"></span>${w.name}</button>`).join("")}${customOpt}</div>
      ${wallExtra}
      <p class="ph-empty" id="ph-wall-err"></p>
      <p class="ph-set-label">Meu número</p>
      <p class="ph-set-value">${escapeHTML(fmtNumber(phoneNumber()) || "—")}</p>
      <p class="ph-set-label">Aparelho</p>
      <p class="ph-set-value">Xandre Phone 1</p>
      <button type="button" class="ph-btn ph-feed-new" data-act="open-about">Sobre</button>
    </div>`;
  }
  function renderAbout(v) {
    // Logo: tinta preta sobre fundo escuro — altura em px
    // explícita + aspect-ratio + invert(1) (lição da PR 28).
    v.innerHTML = `<div class="ph-page ph-about"><h4>Sobre</h4>
      <img class="ph-about-logo" src="assets/logo.svg" alt="Xandre" draggable="false" />
      <p class="ph-set-value">Xandre Phone 1</p>
      <p class="ph-empty">Meu número: ${escapeHTML(fmtNumber(phoneNumber()) || "—")}<br />InstaGrão, LilZap e companhia, direto de Diadema.<br />Criado por Pablo Vasconcelos</p>
    </div>`;
  }

  // ---------- Mapinha (PR 36) ----------
  // Segundo mapa MapLibre dentro do celular, reusando a
  // fonte gratuita do mapa principal (OpenFreeMap, sem
  // chave nova). Como o vídeo do Spotifai, ele vive num
  // host persistente (`#ph-map-host`, fora da lista de
  // telas) posicionado sobre o slot da tela: trocar de app
  // só esconde o host, o mapa não é destruído nem recriado.
  // Nasce preguiçosamente na primeira abertura.
  let miniMap = null;
  let miniMapSize = "";
  const phoneMapCenter = () => {
    const main = getMap();
    try {
      const c = main && typeof main.getCenter === "function" ? main.getCenter() : null;
      if (c && Number.isFinite(c.lng) && Number.isFinite(c.lat)) return [c.lng, c.lat];
    } catch (_) {}
    return [...PHONE_MAP_CENTER];
  };
  const phoneMapZoom0 = () => {
    const main = getMap();
    try {
      const z = main && typeof main.getZoom === "function" ? main.getZoom() : NaN;
      if (Number.isFinite(z)) return Math.min(17, Math.max(12, z));
    } catch (_) {}
    return PHONE_MAP_ZOOM;
  };
  function ensurePhoneMap() {
    if (miniMap) return miniMap;
    const lib = getMapLib();
    if (!lib || typeof lib.Map !== "function" || !doc) return null;
    try {
      miniMap = new lib.Map({
        container: "ph-map",
        style: PHONE_MAP_STYLE,
        center: phoneMapCenter(),
        zoom: phoneMapZoom0(),
        pitch: 0,
        bearing: 0,
        minZoom: 10,
        maxZoom: 19,
        // 2D navegável: pan/zoom por mouse e toque (padrão
        // do MapLibre), sem girar/inclinar dentro do celular.
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        boxZoom: false,
        keyboard: false,
        // A atribuição é a linha própria da tela: o controle
        // padrão do MapLibre some na visão dos jogadores
        // (`body.players-only .maplibregl-control-container`).
        attributionControl: false,
      });
    } catch (err) {
      warn("Não foi possível abrir o Mapinha:", err);
      miniMap = null;
    }
    return miniMap;
  }
  /** Posiciona o host do Mapinha sobre o slot (padrão do `phonePlaceMusic`). */
  function phonePlaceMap() {
    const host = getEl("ph-map-host"),
      scr = getEl("ph-screen");
    if (!host || !scr) return;
    const slot =
      typeof scr.querySelector === "function" ? scr.querySelector(".ph-map-slot") : null;
    if (phone.view !== "maps" || !slot || phoneDead() || !phone.open || !getMapLib()) {
      host.classList.add("is-away");
      return;
    }
    if (!ensurePhoneMap()) {
      host.classList.add("is-away");
      return;
    }
    host.classList.remove("is-away");
    const a = scr.getBoundingClientRect(),
      b = slot.getBoundingClientRect();
    host.style.left = `${b.left - a.left}px`;
    host.style.top = `${b.top - a.top}px`;
    host.style.width = `${b.width}px`;
    host.style.height = `${b.height}px`;
    // O canvas do MapLibre precisa saber que o contêiner
    // mudou de tamanho (abrir/ampliar/girar o aparelho).
    const size = `${Math.round(b.width)}x${Math.round(b.height)}`;
    if (size !== miniMapSize) {
      miniMapSize = size;
      if (miniMap && typeof miniMap.resize === "function") miniMap.resize();
    }
  }
  function phoneMapZoom(dir) {
    if (!miniMap) return;
    if (dir > 0 && typeof miniMap.zoomIn === "function") miniMap.zoomIn();
    else if (dir < 0 && typeof miniMap.zoomOut === "function") miniMap.zoomOut();
    else if (typeof miniMap.setZoom === "function" && typeof miniMap.getZoom === "function")
      miniMap.setZoom(miniMap.getZoom() + dir);
  }
  function phoneMapRecenter() {
    if (!miniMap) return;
    const opts = { center: phoneMapCenter(), zoom: phoneMapZoom0() };
    if (typeof miniMap.easeTo === "function") miniMap.easeTo(opts);
    else if (typeof miniMap.flyTo === "function") miniMap.flyTo(opts);
    else if (typeof miniMap.jumpTo === "function") miniMap.jumpTo(opts);
  }

  // ---------- Relógio / cronômetro (PR 36) ----------
  // Estado só de sessão (nunca gravado): continua contando
  // ao trocar de app, como um cronômetro de verdade.
  const stopwatch = createStopwatch(nowFn);
  let swTick = 0;
  function swRenderTime() {
    if (phone.view !== "relogio") return;
    const el = getEl("ph-sw-time");
    if (el) el.textContent = formatStopwatch(stopwatch.elapsed());
  }
  function swSyncTick() {
    clearIntervalFn(swTick);
    swTick = 0;
    if (stopwatch.running()) swTick = setIntervalFn(swRenderTime, PHONE_SW_TICK_MS);
  }
  function phoneSwToggle() {
    stopwatch.toggle();
    swSyncTick();
    phoneRender();
  }
  function phoneSwReset() {
    stopwatch.reset();
    swSyncTick();
    phoneRender();
  }

  // ---------- telas ----------
  // PR 45 — tela do banco: saldo em destaque, transferir pelo
  // número e extrato (mais recente primeiro). Saldo/extrato
  // derivados do livro-razão do mestre; transferência pendente
  // e recusa aparecem com o motivo real.
  function renderBank(v) {
    if (isOnline()) cloudListenBank();
    const st = bankState();
    const me = cloudUid();
    const balance = me ? bankBalanceOf(st.entries, me) : 0;
    const rows = me ? bankStatement(st.entries, me) : [];
    const pending = phone.bankPendingId && !st.results[phone.bankPendingId];
    const fmtWhen = (t) => {
      const d = new Date(t);
      return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
    };
    v.innerHTML = `<div class="ph-page"><h4>Banco <small class="ph-num">${fmtNumber(phoneNumber())}</small></h4>
      <div class="ph-bank-balance"><small>Saldo atual</small><b>${escapeHTML(formatBRL(balance))}</b></div>
      ${!st.online ? '<p class="ph-empty">Entre numa sala online para movimentar a conta. Todo mundo começa com R$ 0,00.</p>' : ""}
      ${pending ? '<p class="ph-bank-pending">Transferência enviada — aguardando a confirmação do mestre…</p>' : ""}
      ${phone.bankError ? `<p class="ph-bank-err">${escapeHTML(phone.bankError)}</p>` : ""}
      ${phone.bankNotice ? `<p class="ph-bank-ok">${escapeHTML(phone.bankNotice)}</p>` : ""}
      <form id="ph-bank-form" class="ph-form" autocomplete="off">
        <input id="ph-bank-number" type="tel" maxlength="20" placeholder="Número de celular de quem recebe" value="${escapeHTML(phone.bankDraft.number)}" />
        <input id="ph-bank-amount" type="text" inputmode="decimal" maxlength="20" placeholder="Valor (ex.: 50,00)" value="${escapeHTML(phone.bankDraft.amount)}" />
        <input id="ph-bank-desc" type="text" maxlength="80" placeholder="Descrição (opcional)" value="${escapeHTML(phone.bankDraft.desc)}" />
        <button type="submit" class="ph-btn" ${pending ? "disabled" : ""}>Transferir</button>
      </form>
      <h5 class="ph-bank-title">Extrato</h5>
      ${rows.length
        ? `<div class="ph-bank-rows">${rows.map((r) => `<div class="ph-bank-row">
            <span class="ph-cinfo"><b>${escapeHTML(r.counterparty)}</b><small>${escapeHTML([fmtWhen(r.t), r.number ? fmtNumber(r.number) : "", r.desc].filter(Boolean).join(" · "))}</small></span>
            <b class="${r.deltaCents >= 0 ? "ph-bank-in" : "ph-bank-out"}">${r.deltaCents >= 0 ? "+" : "−"} ${escapeHTML(formatBRL(Math.abs(r.deltaCents)))}</b>
          </div>`).join("")}</div>`
        : '<p class="ph-empty">Nenhuma movimentação ainda.</p>'}
    </div>`;
  }

  /** Envia a intenção de transferência e acompanha o resultado. */
  async function phoneBankTransfer() {
    const draft = { ...phone.bankDraft };
    phone.bankError = "";
    phone.bankNotice = "";
    const r = await cloudBankTransfer(draft);
    if (!r || !r.ok) {
      phone.bankError = (r && r.error) || "Não foi possível transferir.";
      phoneRender();
      return r;
    }
    phone.bankPendingId = r.id;
    phone.bankDraft = { number: "", amount: "", desc: "" };
    phoneRender();
    // O resultado chega pelo listener do livro-razão/results;
    // aqui só conferimos o desfecho para avisar na tela.
    const started = Date.now();
    const check = () => {
      const res = bankState().results[r.id];
      if (res) {
        phone.bankPendingId = "";
        if (res.ok) phone.bankNotice = "Transferência confirmada. Já está no extrato dos dois.";
        else phone.bankError = res.error || "Transferência recusada pelo mestre.";
        if (phone.view === "banco") phoneRender();
        return;
      }
      if (Date.now() - started < 60000) setTimeoutFn(check, 800);
      else if (phone.view === "banco") phoneRender(); // segue pendente na tela
    };
    setTimeoutFn(check, 800);
    return r;
  }

  function phoneRender() {
    if (!doc) return;
    const v = getEl("ph-view");
    const scr = getEl("ph-screen");
    scr.dataset.view = phone.view;
    phoneApplySettings(); // PR 36: brilho/papel sempre reaplicados
    getEl("ph-back").disabled = phone.view === "home" || phoneDead();
    phoneClock();
    getEl("ph-bat").textContent = `5G ${phone.health.battery}%`;
    scr.classList.toggle("is-dead", phoneDead());
    scr.classList.toggle("is-broken", !!phone.health.broken && !phoneDead());
    if (phoneDead()) {
      v.innerHTML = '<div class="ph-dead"><div class="ph-dead-ico">🪫</div><p>Sem bateria</p><small>Carregue o celular.</small></div>';
      phonePlaceMusic();
      return phonePlaceMap();
    }
    const call = phone.call;
    if (call && phone.view !== "call") phone.view = "call";
    if (phone.view === "home") {
      v.innerHTML = `<div class="ph-wall"><div class="ph-date">${new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</div>
        <div class="ph-grid">${PHONE_APPS.map((a) => `<button type="button" class="ph-app" data-app="${a.id}"><span class="ph-ico" style="background:${a.bg}">${a.ico}</span>${a.id === "zap" && isOnline() && pendingRequests().length ? `<span class="ph-badge">${pendingRequests().length}</span>` : ""}<span class="ph-name">${a.name}</span></button>`).join("")}</div>
        <div class="ph-brand"><img src="assets/logo.svg" alt="Xandre" draggable="false"></div></div>`;
    } else if (phone.view === "cam") {
      const last = phone.data.gallery[0];
      v.innerHTML = `<div class="ph-cam"><div class="ph-cam-top">Câmera</div>
        <div class="ph-cam-hint">Enquadre a cena do mapa e toque no botão.</div>
        <div class="ph-cam-bar">
          <button type="button" class="ph-thumb" data-act="open-gallery" aria-label="Abrir galeria">${last ? `<img src="${last}" alt="" />` : ""}</button>
          <button type="button" class="ph-shutter" data-act="shoot" aria-label="Tirar foto"></button>
          <span class="ph-thumb ph-ghost"></span>
        </div></div>`;
    } else if (phone.view === "gallery") {
      const g = phone.data.gallery;
      v.innerHTML = `<div class="ph-page"><h4>Galeria</h4>
        <label class="ph-btn ph-import">Importar foto do aparelho<input id="ph-import-file" class="ph-import-input" type="file" accept="image/*" /></label>${
        g.length
          ? `<div class="ph-photos">${g.map((src, i) => `<button type="button" class="ph-photo" data-photo="${i}"><img src="${src}" alt="Foto ${i + 1}" /></button>`).join("")}</div>`
          : '<p class="ph-empty">Nenhuma foto ainda. Abra a Câmera e tire um print da cena, ou importe uma foto do seu aparelho.</p>'
      }</div>`;
    } else if (phone.view === "photo") {
      const src = phone.data.gallery[phone.arg];
      if (!src) return phoneGo("gallery");
      v.innerHTML = `<div class="ph-page"><img class="ph-bigphoto" src="${src}" alt="Foto" />
        <div class="ph-row"><button type="button" class="ph-btn" data-act="post-photo">Postar no InstaGrão</button></div>
        <div class="ph-row"><a class="ph-btn" href="${src}" download="foto-jojo-vtt-${Date.now()}.jpg">Baixar</a>
        <button type="button" class="ph-btn danger" data-act="del-photo">Apagar</button></div></div>`;
    } else if (phone.view === "zap") {
      const added = Object.entries(phone.data.contacts || {});
      const reqs = isOnline() ? pendingRequests() : [];
      const reqHTML = reqs.length
        ? `<div class="ph-reqs"><h5>Solicitações de contato (${reqs.length})</h5>${reqs
            .map(([uid, r]) => {
              const msgs = (phone.cloudChats[String(r.number)] || []).filter((m) => m.from !== cloudUid()).slice(-3);
              return `<div class="ph-req" data-req="${escapeHTML(uid)}"><div class="ph-req-num">📞 ${escapeHTML(fmtNumber(r.number))}</div><small>quer te adicionar</small>${
                msgs.length ? `<div class="ph-req-msgs">${msgs.map((m) => `<div class="ph-msg in">${escapeHTML(m.text)}</div>`).join("")}</div>` : ""
              }<input class="ph-req-name" type="text" maxlength="30" placeholder="Nome do contato (opcional)" value="${escapeHTML(phone.reqNames[uid] || "")}" /><div class="ph-row"><button type="button" class="ph-btn danger" data-act="req-decline">Recusar</button><button type="button" class="ph-btn ok" data-act="req-accept">Aceitar</button></div></div>`;
            })
            .join("")}</div>`
        : "";
      const stLabel = (c) => (contactStatus(c) === "pending" ? "Aguardando aceitar · " : contactStatus(c) === "declined" ? "Recusado · " : "");
      v.innerHTML = `<div class="ph-page"><h4>LilZap <small class="ph-num">${fmtNumber(phoneNumber())}</small></h4>
        ${isOnline() ? '<div class="ph-zap-actions"><button type="button" class="ph-btn ph-add-contact-btn" data-act="add-contact">+ Adicionar contato</button><button type="button" class="ph-btn ph-new-group-btn" data-act="new-group">+ Novo grupo</button></div>' : ""}
        ${reqHTML}
        <div class="ph-contacts">${isOnline() ? groupListHTML() : ""}${added
          .map(([n, c]) => `<button type="button" class="ph-contact" data-contact="${n}"><span class="ph-av">${escapeHTML(initials(c.name))}</span><span class="ph-cinfo"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(stLabel(c) + (lastCloudMsg(n) || fmtNumber(n)))}</small></span></button>`)
          .join("")}${PHONE_CONTACTS.map((c) => {
          const msgs = [...c.msgs, ...(phone.data.chats[c.id] || [])];
          const lastMsg = msgs.length ? msgs[msgs.length - 1][1] : c.last;
          return `<button type="button" class="ph-contact" data-contact="${c.id}"><span class="ph-av">${escapeHTML(initials(c.name))}</span><span class="ph-cinfo"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(lastMsg)}</small></span></button>`;
        }).join("")}</div></div>`;
    } else if (phone.view === "addcontact") {
      // PR 36: vindo do número desconhecido de um grupo, o
      // número já vem preenchido e o nome é personalizado.
      const prefill = phone.arg && typeof phone.arg === "object" ? phone.arg : {};
      v.innerHTML = `<div class="ph-page"><h4>Novo contato</h4>
        <form id="ph-add-form" class="ph-form" autocomplete="off">
          <input id="ph-add-name" type="text" maxlength="30" placeholder="Nome" />
          <input id="ph-add-num" type="tel" maxlength="20" placeholder="Número (ex.: 11 95555-1234)" value="${escapeHTML(prefill.number ? fmtNumber(prefill.number) : "")}" />
          <p class="ph-empty" id="ph-add-err"></p>
          <button type="submit" class="ph-btn">Enviar pedido</button>
          ${prefill.returnGroup ? '<p class="ph-empty">Esse nome vale só para você.</p>' : ""}
          <p class="ph-empty">A pessoa recebe uma solicitação e escolhe se aceita.</p>
        </form></div>`;
    } else if (phone.view === "chat") {
      const fake = PHONE_CONTACTS.find((x) => x.id === phone.arg);
      const cc = (phone.data.contacts || {})[phone.arg];
      if (!fake && !cc) return phoneGo("zap");
      const msgs = fake
        ? [...fake.msgs, ...(phone.data.chats[fake.id] || [])].map(([d, t]) => [d, t])
        : (phone.cloudChats[phone.arg] || []).map((m) => [m.from === cloudUid() ? "out" : "in", m.text]);
      const keep = getEl("ph-msg-input") ? getEl("ph-msg-input").value : "";
      const st = fake ? "accepted" : contactStatus(cc);
      const banner =
        st === "pending"
          ? '<div class="ph-banner">Aguardando a pessoa aceitar o seu contato. Você já pode mandar mensagem.</div>'
          : st === "declined"
            ? '<div class="ph-banner danger">A pessoa recusou o seu contato. Você não pode mais mandar mensagem.</div>'
            : "";
      v.innerHTML = `<div class="ph-page ph-chat"><h4>${escapeHTML(fake ? fake.name : cc.name)}${st === "accepted" || st === "pending" ? '<button type="button" class="ph-callbtn" data-act="call" aria-label="Ligar">📞</button>' : ""}</h4>${banner}
        <div class="ph-msgs" id="ph-msgs">${msgs.map(([d, t]) => `<div class="ph-msg ${d === "out" ? "out" : "in"}">${escapeHTML(t)}</div>`).join("")}</div>
        <form class="ph-compose" id="ph-compose"><input id="ph-msg-input" type="text" maxlength="200" placeholder="${st === "declined" ? "Conversa bloqueada" : "Mensagem"}" autocomplete="off" ${st === "declined" ? "disabled" : ""} /><button type="submit" class="ph-send" aria-label="Enviar" ${st === "declined" ? "disabled" : ""}>➤</button></form></div>`;
      getEl("ph-msg-input").value = keep;
      const box = getEl("ph-msgs");
      box.scrollTop = box.scrollHeight;
    } else if (phone.view === "newgroup") {
      renderNewGroup(v);
    } else if (phone.view === "groupchat") {
      renderGroupChat(v);
    } else if (phone.view === "groupadd") {
      renderGroupAdd(v);
    } else if (phone.view === "call") {
      if (!call) return phoneGo("home");
      const secs = call.startedAt ? Math.floor((Date.now() - call.startedAt) / 1000) : 0;
      const txt =
        call.status === "ringing" && call.role === "callee"
          ? "está ligando..."
          : call.status === "active"
            ? `Em ligação · ${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`
            : call.status === "nope"
              ? "Esse número não atende."
              : call.status === "busy"
                ? "Celular ocupado."
                : "Chamando...";
      v.innerHTML = `<div class="ph-call"><div class="ph-av big">${escapeHTML(initials(call.name))}</div><h4>${escapeHTML(call.name)}</h4><p id="ph-call-txt">${txt}</p>
        <div class="ph-row">${call.status === "ringing" && call.role === "callee" ? '<button type="button" class="ph-btn danger" data-act="call-reject">Recusar</button><button type="button" class="ph-btn ok" data-act="call-accept">Atender</button>' : '<button type="button" class="ph-btn danger" data-act="call-end">Desligar</button>'}</div></div>`;
    } else if (phone.view === "insta") {
      renderFeed(v);
    } else if (phone.view === "insta-new") {
      renderFeedComposer(v);
    } else if (phone.view === "set") {
      renderSettings(v);
    } else if (phone.view === "about") {
      renderAbout(v);
    } else if (phone.view === "notes") {
      v.innerHTML = `<div class="ph-page"><h4>Anotaê</h4><textarea id="ph-notes" class="ph-notes" maxlength="4000" placeholder="Escreva suas anotações...">${escapeHTML(phone.data.notes)}</textarea></div>`;
    } else if (phone.view === "music") {
      v.innerHTML = `<div class="ph-page"><h4>Spotifai</h4>
        <form id="ph-yt-form" class="ph-form" autocomplete="off"><input id="ph-yt-url" type="url" placeholder="Cole o link do YouTube" /><button type="submit" class="ph-btn">Tocar</button></form>
        <div class="ph-yt-slot">${phone.music ? "" : '<p class="ph-empty">Cole um link de música ou vídeo do YouTube.</p>'}</div>
        <div class="ph-row ph-ytc"><button type="button" class="ph-btn" data-act="yt-back">⏪ 10s</button><button type="button" class="ph-btn" data-act="yt-toggle">⏯</button><button type="button" class="ph-btn" data-act="yt-fwd">10s ⏩</button></div></div>`;
    } else if (phone.view === "maps") {
      // O mapa em si vive no host persistente sobre o slot
      // (ver `phonePlaceMap`); sem MapLibre, estado vazio.
      v.innerHTML = `<div class="ph-page ph-maps"><h4>Mapinha</h4>
        <div class="ph-map-slot">${getMapLib() ? "" : '<p class="ph-empty">O Mapinha está indisponível: o mapa não carregou.<br />Confira a conexão e reabra o celular.</p>'}</div>
        <div class="ph-row ph-map-bar">
          <button type="button" class="ph-btn ph-map-btn" data-act="map-zoom-out" aria-label="Diminuir zoom">−</button>
          <button type="button" class="ph-btn ph-map-btn" data-act="map-zoom-in" aria-label="Aumentar zoom">+</button>
          <button type="button" class="ph-btn ph-map-btn ph-map-recenter" data-act="map-recenter">⌖ Diadema</button>
        </div>
        <p class="ph-map-attrib">© OpenFreeMap © OpenStreetMap contributors</p></div>`;
    } else if (phone.view === "gazeta") {
      // PR 39: garante o listener da notícia do mestre
      // (idempotente no cloud, padrão do InstaGrão) e desenha
      // a manchete dele no topo da edição automática.
      if (isOnline()) cloudListenGazeta();
      v.innerHTML = renderGazeta(new Date(), gmNews());
    } else if (phone.view === "horoscopo") {
      v.innerHTML = renderHoroscopo(phone.arg || "aries");
    } else if (phone.view === "clima") {
      // PR 41: busca/atualiza o clima real ao abrir (cache de
      // 15 min) e agenda a atualização automática.
      ensureWeather();
      v.innerHTML = renderClima(new Date(), weather);
    } else if (phone.view === "banco") {
      renderBank(v);
    } else if (phone.view === "relogio") {
      v.innerHTML = renderRelogio({ elapsed: stopwatch.elapsed(), running: stopwatch.running() });
    } else {
      const a = PHONE_APPS.find((x) => x.id === phone.view);
      v.innerHTML = `<div class="ph-page ph-soon"><div class="ph-ico big" style="background:${a ? a.bg : "#444444"}">${a ? a.ico : "?"}</div><h4>${a ? a.name : "App"}</h4><p class="ph-empty">Esse app ainda está sendo instalado...<br />Em breve.</p></div>`;
    }
    phonePlaceMusic();
    phonePlaceMap();
  }
  const lastCloudMsg = (n) => {
    const a = phone.cloudChats[n];
    return a && a.length ? a[a.length - 1].text : "";
  };

  // PR 44 — foto fiel à tela. Até o PR 43 a câmera redesenhava
  // cada token como um círculo colorido com borda branca e
  // recortava a imagem do token DENTRO do círculo (arc+clip+
  // drawImage quadrado): réplica da era pré-Rota A, que achatava
  // o recorte em pé do PR 43 e ainda omitia nome e sombra. Agora
  // a foto compõe o canvas do mapa com os elementos HTML da cena
  // nos retângulos REAIS que eles ocupam na tela
  // (getBoundingClientRect): figura em pé com transparência
  // (object-fit: contain, pés embaixo, escala do PR 43 já
  // embutida no retângulo), sombra elíptica, base, rótulo de
  // nome, círculo de inicial de quem não tem imagem, pins e
  // fichinhas de ocupante (veículo/portal). O que está oculto na
  // tela (display:none — FOV, interior, dentro de veículo/portal)
  // fica fora da foto; painéis, celular e controles do MapLibre
  // NÃO entram: a foto é da cena, não da interface. A ordem de
  // desenho segue a posição vertical na tela (quem está mais
  // embaixo, mais perto da câmera, desenha por cima) e o canvas
  // recorta naturalmente o que passa das bordas da foto.
  function captureScene(maxW = 960, quality = 0.78) {
    const map = getMap();
    const cv = map.getCanvas();
    const k = Math.min(1, maxW / cv.width);
    const out = createCanvasEl("canvas");
    out.width = Math.max(1, Math.round(cv.width * k));
    out.height = Math.max(1, Math.round(cv.height * k));
    const g = out.getContext("2d");
    g.drawImage(cv, 0, 0, out.width, out.height);
    const cr = cv.getBoundingClientRect();
    if (!cr.width || !cr.height) return out.toDataURL("image/jpeg", quality);
    const sx = out.width / cr.width, sy = out.height / cr.height;
    const s = Math.min(sx, sy);

    const rectOf = (el) => {
      if (!el || typeof el.getBoundingClientRect !== "function") return null;
      const r = el.getBoundingClientRect();
      if (!r || !(r.width > 0) || !(r.height > 0)) return null;
      return {
        x: (r.left - cr.left) * sx,
        y: (r.top - cr.top) * sy,
        w: r.width * sx,
        h: r.height * sy,
      };
    };
    const onPhoto = (r) =>
      r && r.x < out.width && r.y < out.height && r.x + r.w > 0 && r.y + r.h > 0;
    const hasClass = (el, cls) =>
      !!el && String(el.className || "").split(/\s+/).includes(cls);
    // querySelector de verdade no navegador; a varredura dos
    // filhos cobre ambientes cujo querySelector não desce na
    // árvore (fakes de teste) sem mudar o caminho real.
    const findByClass = (el, cls) => {
      if (!el) return null;
      if (typeof el.querySelector === "function") {
        const hit = el.querySelector(`.${cls}`);
        if (hit) return hit;
      }
      for (const child of el.children || []) {
        if (hasClass(child, cls)) return child;
        const deep = findByClass(child, cls);
        if (deep) return deep;
      }
      return null;
    };
    const findAllByClass = (el, cls, acc = []) => {
      if (!el) return acc;
      if (typeof el.querySelectorAll === "function") {
        const hits = el.querySelectorAll(`.${cls}`);
        if (hits && hits.length) return [...hits];
      }
      for (const child of el.children || []) {
        if (hasClass(child, cls)) acc.push(child);
        findAllByClass(child, cls, acc);
      }
      return acc;
    };
    const computed = (el) => {
      try {
        return win && typeof win.getComputedStyle === "function"
          ? win.getComputedStyle(el)
          : null;
      } catch (_) {
        return null;
      }
    };
    const styleProp = (el, prop) => {
      const cs = computed(el);
      const v = cs && cs[prop];
      // Só cor que o canvas aceita: computed pode devolver
      // color-mix()/var() não resolvidos em alguns navegadores,
      // e atribuir isso ao fillStyle é ignorado em silêncio
      // (a pílula sairia com a cor anterior, texto ilegível).
      if (typeof v !== "string") return "";
      // color-mix resolvido pelo Chrome vira color(srgb r g b / a),
      // que o canvas nem sempre aceita: converte para rgba().
      const cm = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/.exec(v);
      if (cm) {
        const a = cm[4] === undefined ? 1 : Number(cm[4]);
        if (!(a > 0)) return "";
        const ch = (n) => Math.round(Math.min(1, Math.max(0, Number(n))) * 255);
        return `rgba(${ch(cm[1])}, ${ch(cm[2])}, ${ch(cm[3])}, ${a})`;
      }
      return /^(#|rgba?\(|hsla?\()/.test(v) && v !== "rgba(0, 0, 0, 0)" ? v : "";
    };
    // Fundo de pílula quando o computed não resolve: contrasta
    // com a cor do texto (tema claro = texto escuro = pílula
    // clara; tema escuro = o inverso), como o CSS faz via --bg.
    const pillBg = (el) => {
      const bg = styleProp(el, "backgroundColor");
      if (bg) return bg;
      const m = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(styleProp(el, "color"));
      const lum = m ? (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) / 255 : 1;
      return lum < 0.4 ? "rgba(243, 244, 246, 0.92)" : "rgba(16, 16, 16, 0.92)";
    };
    const isShown = (el) => {
      if (!el || el.hidden) return false;
      if (hasClass(el, "behind-camera")) return false; // PR 60
      if (el.style && el.style.display === "none") return false;
      const cs = computed(el);
      if (cs && (cs.display === "none" || cs.visibility === "hidden")) return false;
      return true;
    };
    const opacityOf = (el) => {
      const cs = computed(el);
      const v = Number(cs && cs.opacity !== undefined ? cs.opacity : el.style && el.style.opacity);
      return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
    };
    const roundRectPath = (r, radius) => {
      const rad = Math.max(0, Math.min(radius, r.w / 2, r.h / 2));
      g.beginPath();
      if (typeof g.roundRect === "function") {
        g.roundRect(r.x, r.y, r.w, r.h, rad);
        return;
      }
      g.moveTo(r.x + rad, r.y);
      g.lineTo(r.x + r.w - rad, r.y);
      g.arc(r.x + r.w - rad, r.y + rad, rad, -Math.PI / 2, 0);
      g.lineTo(r.x + r.w, r.y + r.h - rad);
      g.arc(r.x + r.w - rad, r.y + r.h - rad, rad, 0, Math.PI / 2);
      g.lineTo(r.x + rad, r.y + r.h);
      g.arc(r.x + rad, r.y + r.h - rad, rad, Math.PI / 2, Math.PI);
      g.lineTo(r.x, r.y + rad);
      g.arc(r.x + rad, r.y + rad, rad, Math.PI, Math.PI * 1.5);
      g.closePath();
    };
    const ellipsePath = (cx, cy, rx, ry) => {
      g.beginPath();
      if (typeof g.ellipse === "function") {
        g.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
        return;
      }
      g.save();
      g.translate(cx, cy);
      g.scale(Math.max(0.1, rx), Math.max(0.1, ry));
      g.arc(0, 0, 1, 0, Math.PI * 2);
      g.restore();
    };
    const fitText = (text, maxW) => {
      let t = String(text || "");
      if (typeof g.measureText !== "function" || g.measureText(t).width <= maxW) return t;
      while (t.length > 1 && g.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
      return `${t}…`;
    };
    // Pílula de texto (rótulo do token, pin, selo de névoa):
    // fundo/borda/cor/fonte do estilo computado quando existe,
    // senão o visual do CSS (fundo escuro translúcido, texto
    // claro, borda na cor do dono).
    const drawPill = (el, r, text, borderColor, radiusCss = 4) => {
      if (!onPhoto(r) || !text) return;
      g.save();
      roundRectPath(r, radiusCss * s);
      g.fillStyle = pillBg(el);
      g.fill();
      g.lineWidth = Math.max(1, s);
      g.strokeStyle = styleProp(el, "borderTopColor") || borderColor || "#ffffff";
      g.stroke();
      const cs = computed(el);
      const fontPx = cs && parseFloat(cs.fontSize) > 0
        ? parseFloat(cs.fontSize) * sy
        : Math.max(7, r.h * 0.62);
      const weight = (cs && cs.fontWeight) || "600";
      g.font = `${weight} ${fontPx}px Inter, sans-serif`;
      g.fillStyle = styleProp(el, "color") || "#f5f5f5";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(fitText(text, Math.max(4, r.w - 10 * sx)), r.x + r.w / 2, r.y + r.h / 2 + fontPx * 0.04);
      g.restore();
    };
    // Imagem decodificada e segura para o canvas: data:/blob:
    // não mancham o canvas; https: de outra origem sem CORS
    // mancharia e o toDataURL lançaria, derrubando a foto
    // inteira — por isso continua fora (limitação documentada).
    const findImg = (el) => {
      if (!el) return null;
      if (typeof el.querySelector === "function") {
        const hit = el.querySelector("img");
        if (hit) return hit;
      }
      for (const child of el.children || []) {
        if (String(child.tagName || "").toUpperCase() === "IMG") return child;
        const deep = findImg(child);
        if (deep) return deep;
      }
      return null;
    };
    const drawableImg = (img) =>
      img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0 &&
      /^(data:|blob:)/.test(String(img.src || ""))
        ? img
        : null;
    // object-fit: contain + object-position: bottom, SEM recorte
    // circular: o recorte em pé inteiro, com a transparência.
    const drawContainBottom = (img, r) => {
      const scale = Math.min(r.w / img.naturalWidth, r.h / img.naturalHeight);
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      try {
        g.drawImage(img, r.x + (r.w - dw) / 2, r.y + r.h - dh, dw, dh);
      } catch (_) {}
    };

    const items = []; // { bottom, draw } — ordenados no fim

    // --- tokens (marcadores HTML do runtime) ---
    for (const [id, entry] of tokenMarkers()) {
      const t = state.tokens.find((x) => x.id === id);
      const el = entry && entry.el;
      if (!t || !el || !isShown(el)) continue;
      const figure = findByClass(el, "tk-figure");
      const figureRect = rectOf(figure);
      const baseRect = rectOf(findByClass(el, "tk-base"));
      const anchor = baseRect || figureRect || rectOf(el);
      if (!onPhoto(anchor) && !onPhoto(figureRect)) continue;
      items.push({
        bottom: anchor ? anchor.y + anchor.h : 0,
        draw: () => {
          g.save();
          g.globalAlpha = opacityOf(el);
          // Sombra elíptica macia no chão (gradiente do CSS).
          const shadowRect = rectOf(findByClass(el, "tk-shadow"));
          if (onPhoto(shadowRect)) {
            const cx = shadowRect.x + shadowRect.w / 2;
            const cy = shadowRect.y + shadowRect.h / 2;
            const rx = shadowRect.w / 2, ry = shadowRect.h / 2;
            if (typeof g.createRadialGradient === "function") {
              g.save();
              g.translate(cx, cy);
              g.scale(Math.max(0.1, rx), Math.max(0.1, ry));
              const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
              grad.addColorStop(0, "rgba(0, 0, 0, 0.55)");
              grad.addColorStop(0.55, "rgba(0, 0, 0, 0.28)");
              grad.addColorStop(0.72, "rgba(0, 0, 0, 0)");
              grad.addColorStop(1, "rgba(0, 0, 0, 0)");
              g.beginPath();
              g.arc(0, 0, 1, 0, Math.PI * 2);
              g.fillStyle = grad;
              g.fill();
              g.restore();
            } else {
              ellipsePath(cx, cy, rx, ry);
              g.fillStyle = "rgba(0, 0, 0, 0.4)";
              g.fill();
            }
          }
          // Base elíptica colorida (identidade/seleção).
          if (onPhoto(baseRect)) {
            const cx = baseRect.x + baseRect.w / 2;
            const cy = baseRect.y + baseRect.h / 2;
            ellipsePath(cx, cy, baseRect.w / 2, baseRect.h / 2);
            g.save();
            g.globalAlpha *= 0.3;
            g.fillStyle = t.color;
            g.fill();
            g.restore();
            ellipsePath(cx, cy, baseRect.w / 2, baseRect.h / 2);
            g.lineWidth = Math.max(1, 2 * s);
            g.strokeStyle = t.color;
            g.stroke();
          }
          // Figura: recorte em pé OU círculo de inicial, como na tela.
          const img = figure ? drawableImg(findImg(figure)) : null;
          const initialEl = findByClass(el, "tk-initial");
          if (img && onPhoto(figureRect)) {
            g.save();
            // drop-shadow(0 2px 3px rgba(0,0,0,.7)) do CSS.
            g.shadowColor = "rgba(0, 0, 0, 0.7)";
            g.shadowBlur = 3 * s;
            g.shadowOffsetY = 2 * s;
            drawContainBottom(img, figureRect);
            g.restore();
          } else if (initialEl) {
            const r = rectOf(initialEl) || figureRect;
            if (onPhoto(r)) {
              const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
              const rad = Math.min(r.w, r.h) / 2;
              g.beginPath();
              g.arc(cx, cy, rad, 0, Math.PI * 2);
              g.fillStyle = styleProp(initialEl, "backgroundColor") || t.color;
              g.fill();
              g.lineWidth = Math.max(1, 2 * s);
              g.strokeStyle = "rgba(0, 0, 0, 0.55)";
              g.stroke();
              g.fillStyle = styleProp(initialEl, "color") || "#111111";
              g.font = `700 ${Math.max(7, rad * 0.82)}px Inter, sans-serif`;
              g.textAlign = "center";
              g.textBaseline = "middle";
              g.fillText(initials(t.name), cx, cy + rad * 0.04);
            }
          }
          // Rótulo de nome (some no zoom afastado via CSS — o
          // retângulo/estilo computado já reflete isso).
          const label = findByClass(el, "tk-label");
          if (label && isShown(label)) {
            drawPill(label, rectOf(label), label.textContent || t.name, t.color, 4);
          }
          const fog = findByClass(el, "tk-fog");
          if (fog && isShown(fog)) {
            drawPill(fog, rectOf(fog), fog.textContent || "Névoa", "#888888", 3);
          }
          g.restore();
        },
      });
    }

    // --- pins (marcadores HTML do runtime) ---
    const pinMarkers = runtime.pinMarkers || new Map();
    for (const [id, entry] of pinMarkers) {
      const pin = (state.pins || []).find((p) => p.id === id);
      const el = entry && entry.el;
      if (!pin || !el || !isShown(el)) continue;
      const r = rectOf(el);
      if (!onPhoto(r)) continue;
      items.push({
        bottom: r.y + r.h,
        draw: () => {
          g.save();
          g.globalAlpha = opacityOf(el);
          roundRectPath(r, 4 * s);
          g.fillStyle = pillBg(el);
          g.fill();
          g.lineWidth = Math.max(1, s);
          g.strokeStyle = pin.color || "#ffffff";
          g.stroke();
          // O ícone é um <svg><use> do sprite: na foto vira um
          // ponto na cor do pin (limitação documentada no PR 44).
          const dotR = Math.max(2, Math.min(r.h * 0.22, 5 * s));
          g.beginPath();
          g.arc(r.x + 9 * sx + dotR * 0.4, r.y + r.h / 2, dotR, 0, Math.PI * 2);
          g.fillStyle = pin.color || "#ffffff";
          g.fill();
          const cs = computed(el);
          const fontPx = cs && parseFloat(cs.fontSize) > 0
            ? parseFloat(cs.fontSize) * sy
            : Math.max(7, r.h * 0.58);
          g.font = `${(cs && cs.fontWeight) || "600"} ${fontPx}px Inter, sans-serif`;
          g.fillStyle = styleProp(el, "color") || "#f5f5f5";
          g.textAlign = "left";
          g.textBaseline = "middle";
          const tx = r.x + 9 * sx + dotR * 2 + 5 * sx;
          g.fillText(fitText(pin.name, Math.max(4, r.x + r.w - tx - 6 * sx)), tx, r.y + r.h / 2 + fontPx * 0.04);
          g.restore();
        },
      });
    }

    // --- fichinhas de ocupante (veículo/portal) ---
    // Vivem só no DOM do mapa (.car-badge > .cb-chip); a busca é
    // restrita ao contêiner do mapa para painel/celular nunca
    // entrarem na foto.
    let badgeRoot = null;
    try {
      badgeRoot =
        (typeof map.getContainer === "function" && map.getContainer()) ||
        (doc && typeof doc.getElementById === "function" && doc.getElementById("map")) ||
        doc;
    } catch (_) {
      badgeRoot = doc;
    }
    for (const badge of findAllByClass(badgeRoot, "car-badge")) {
      if (!isShown(badge)) continue;
      const badgeRect = rectOf(badge);
      if (!onPhoto(badgeRect)) continue;
      const chips = findAllByClass(badge, "cb-chip");
      items.push({
        bottom: badgeRect.y + badgeRect.h,
        draw: () => {
          g.save();
          g.globalAlpha = opacityOf(badge);
          roundRectPath(badgeRect, 12 * s);
          g.fillStyle = styleProp(badge, "backgroundColor") || "rgba(24, 24, 24, 0.95)";
          g.fill();
          g.lineWidth = Math.max(1, s);
          g.strokeStyle = styleProp(badge, "borderTopColor") || "rgba(255, 255, 255, 0.35)";
          g.stroke();
          for (const chip of chips) {
            if (!isShown(chip)) continue;
            const r = rectOf(chip);
            if (!onPhoto(r)) continue;
            const tokenId = chip.dataset && chip.dataset.tk;
            const t = state.tokens.find((x) => x.id === tokenId);
            const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
            const rad = Math.min(r.w, r.h) / 2;
            g.save();
            g.beginPath();
            g.arc(cx, cy, rad, 0, Math.PI * 2);
            g.fillStyle = (t && t.color) || styleProp(chip, "backgroundColor") || "#888888";
            g.fill();
            // Na bicicleta (photo) o chip mostra o recorte
            // inteiro dentro do círculo — aqui o recorte
            // circular É o visual da tela, então clip é fiel.
            // A imagem decodificada vem do marcador do token
            // (oculto dentro do veículo, mas já decodificado).
            if (hasClass(chip, "has-img") && t) {
              const entry = tokenMarkers().get(t.id);
              const markerImg = entry && entry.el
                ? findByClass(entry.el, "tk-figure")
                : null;
              const img = drawableImg(findImg(markerImg));
              if (img) {
                g.beginPath();
                g.arc(cx, cy, rad, 0, Math.PI * 2);
                g.clip();
                drawContainBottom(img, r);
              }
            } else if (t) {
              g.fillStyle = "#ffffff";
              g.font = `700 ${Math.max(7, rad * 0.85)}px Inter, sans-serif`;
              g.textAlign = "center";
              g.textBaseline = "middle";
              g.fillText(initials(t.name), cx, cy + rad * 0.04);
            }
            g.restore();
            g.beginPath();
            g.arc(cx, cy, rad, 0, Math.PI * 2);
            g.lineWidth = Math.max(1, 2 * s);
            g.strokeStyle = "#ffffff";
            g.stroke();
            if (hasClass(chip, "selected")) {
              g.beginPath();
              g.arc(cx, cy, rad + Math.max(1.5, 2 * s), 0, Math.PI * 2);
              g.lineWidth = Math.max(1, 2 * s);
              g.strokeStyle = "#ffffff";
              g.stroke();
            }
          }
          g.restore();
        },
      });
    }

    // Mais perto da câmera (mais embaixo na tela) por cima.
    items.sort((a, b) => a.bottom - b.bottom);
    for (const item of items) item.draw();
    return out.toDataURL("image/jpeg", quality);
  }
  function phoneShoot() {
    try {
      const data = isOnline() ? captureScene(520, 0.6) : captureScene();
      const max = isOnline() ? 6 : 12;
      phone.data.gallery.unshift(data);
      phone.data.gallery = phone.data.gallery.slice(0, max);
      phoneSave();
      const f = getEl("ph-flash");
      f.classList.remove("go");
      void f.offsetWidth;
      f.classList.add("go");
      setTimeoutFn(() => phone.view === "cam" && phoneRender(), PHONE_SHOOT_RERENDER_MS);
    } catch (err) {
      warn("Não foi possível tirar a foto:", err);
      notify("A câmera do celular falhou.", "warn");
    }
  }

  // ---------- PR 36: InstaGrão (ações) e importação de foto ----------
  /**
   * Reduz uma dataURL via canvas (maior lado `maxSide`, JPEG) —
   * o mesmo padrão da câmera: post 520px q0.6, galeria online
   * 520px q0.6 / local 960px q0.78. Fundo branco antes de
   * desenhar, para PNG transparente não virar preto no JPEG.
   */
  function compressImageDataURL(src, maxSide, quality) {
    const ImageCtor = imageCtor();
    if (!ImageCtor || !createCanvasEl) return Promise.reject(new Error("Este navegador não conseguiu processar a imagem."));
    return new Promise((resolve, reject) => {
      const img = new ImageCtor();
      img.onerror = () => reject(new Error("Não consegui abrir essa imagem (formato não suportado pelo navegador?)."));
      img.onload = () => {
        try {
          const w0 = img.naturalWidth || img.width || 0;
          const h0 = img.naturalHeight || img.height || 0;
          if (!w0 || !h0) return reject(new Error("Não consegui abrir essa imagem."));
          const k = Math.min(1, maxSide / Math.max(w0, h0));
          const out = createCanvasEl("canvas");
          out.width = Math.max(1, Math.round(w0 * k));
          out.height = Math.max(1, Math.round(h0 * k));
          const g = out.getContext("2d");
          g.fillStyle = "#fff";
          g.fillRect(0, 0, out.width, out.height);
          g.drawImage(img, 0, 0, out.width, out.height);
          resolve(out.toDataURL("image/jpeg", quality));
        } catch (err) {
          reject(err);
        }
      };
      img.src = src;
    });
  }

  /**
   * Importa uma foto do aparelho real para a galeria: lê o
   * arquivo, reduz no padrão da câmera e respeita o teto
   * (online 6 / local 12, a mais antiga sai). Fotos da câmera e
   * importadas convivem na mesma lista; apagar continua igual.
   */
  /** Lê um arquivo de imagem do aparelho (galeria e papel de parede). */
  async function readImageFile(file) {
    if (file.type && !String(file.type).startsWith("image/"))
      throw new Error("Esse arquivo não é uma imagem.");
    if (file.size && file.size > 20 * 1024 * 1024)
      throw new Error("Essa imagem é grande demais (máx. 20 MB).");
    const Reader = fileReaderCtor();
    if (!Reader) throw new Error("Este navegador não conseguiu ler o arquivo.");
    const raw = await new Promise((resolve, reject) => {
      const reader = new Reader();
      reader.onerror = () => reject(new Error("Falha ao ler o arquivo da foto."));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(file);
    });
    if (!raw.startsWith("data:image/")) throw new Error("Esse arquivo não é uma imagem.");
    return raw;
  }

  async function phoneImportPhoto(file) {
    if (!file) return false;
    try {
      const raw = await readImageFile(file);
      const data = isOnline()
        ? await compressImageDataURL(raw, 520, 0.6)
        : await compressImageDataURL(raw, 960, 0.78);
      const max = isOnline() ? 6 : 12;
      phone.data.gallery.unshift(data);
      phone.data.gallery = phone.data.gallery.slice(0, max);
      phoneSave(); // local: o descarte por quota já existente protege o save
      if (phone.open) phoneRender();
      return true;
    } catch (err) {
      warn("Não foi possível importar a foto:", err);
      notify(err && err.message ? err.message : "Não foi possível importar a foto.", "warn");
      return false;
    }
  }

  /**
   * PR 65 — importa uma foto do aparelho real como papel de
   * parede: reduz em degraus (720 → 384px, JPEG) até caber no
   * teto guardado e deixa em PRÉVIA (`phone.wallpaperPreview`,
   * só sessão) para confirmar em Ajustes. Não toca na galeria
   * nem em nenhum outro dado do celular; erro mostra o motivo
   * real e o papel atual fica como está.
   */
  async function phoneImportWallpaper(file) {
    if (!file) return false;
    try {
      const raw = await readImageFile(file);
      let data = "";
      for (const side of PHONE_WALLPAPER_SIDES) {
        data = await compressImageDataURL(raw, side, side >= 720 ? 0.72 : 0.68);
        if (wallpaperImgOk(data)) break;
        data = "";
      }
      if (!data)
        throw new Error("Essa foto ficou grande demais mesmo reduzida. Tente outra imagem.");
      phone.wallpaperPreview = data;
      if (phone.open) phoneRender();
      return true;
    } catch (err) {
      warn("Não foi possível importar o papel de parede:", err);
      const msg = err && err.message ? err.message : "Não foi possível importar a foto.";
      const errEl = getEl("ph-wall-err");
      if (errEl) errEl.textContent = msg;
      notify(msg, "warn");
      return false;
    }
  }

  const feedLocalPush = (entry) => {
    phone.data.feedLocal = sanitizeFeedLocal([...(phone.data.feedLocal || []), entry]);
    phoneSave();
  };
  const isLocalPostId = (postId) => String(postId || "").startsWith("seed:") || String(postId || "").startsWith("local:");
  // Publicar/curtir/comentar online é otimista (como o chat):
  // grava no meu nó e o listener traz de volta; se o Firebase
  // recusar, o erro real aparece em vez de sumir em silêncio.
  const feedCloudSend = (result, what) => {
    if (!result) {
      notify(`Não consegui ${what}: sem conexão com a sala.`, "warn");
      return false;
    }
    if (typeof result.catch === "function")
      result.catch((err) => {
        warn(`InstaGrão (${what}):`, err);
        notify(`Não consegui ${what}: ${err && err.message ? err.message : "erro no Firebase."}`, "warn");
      });
    return true;
  };

  /**
   * Publica no InstaGrão. `img` já deve vir reduzida (o
   * compositor comprime p/ 520px q0.6); aqui só valida.
   * Online grava no meu `chats/feed_{uid}`; offline fica em
   * `feedLocal`, neste aparelho.
   */
  async function feedPublish(text, img) {
    const clean = String(text || "").trim().slice(0, FEED_TEXT_MAX);
    const image = img ? String(img) : "";
    if (image && !feedImgOk(image)) {
      notify("Essa foto não pôde ser postada (imagem inválida ou grande demais).", "warn");
      return false;
    }
    if (!clean && !image) {
      notify("Escreva alguma coisa ou escolha uma foto para postar.", "warn");
      return false;
    }
    if (isOnline()) {
      const entry = { text: clean };
      if (image) entry.img = image;
      if (!feedCloudSend(cloudFeedPublish(entry), "publicar")) return false;
    } else {
      const entry = { id: `local:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, kind: "post", from: "local", t: Date.now(), text: clean };
      if (image) entry.img = image;
      feedLocalPush(entry);
    }
    phone.postDraft = "";
    return true;
  }

  async function feedToggleLike(postId) {
    const post = feedPosts().find((x) => x.id === postId);
    if (!post) return false;
    const on = !post.likedByMe;
    if (isOnline() && !isLocalPostId(postId)) {
      if (!feedCloudSend(cloudFeedLike(postId, on), on ? "curtir" : "descurtir")) return false;
    } else {
      // Semente/post local: a curtida fica neste aparelho,
      // mesmo online (não há nó de NPC para escrever).
      feedLocalPush({ kind: "like", from: "local", t: Date.now(), post: postId, on });
      if (phone.open && phone.view === "insta") phoneRender();
    }
    return true;
  }

  async function feedComment(postId, text) {
    const clean = String(text || "").trim().slice(0, FEED_COMMENT_MAX);
    if (!clean) return false;
    if (!feedPosts().some((x) => x.id === postId)) return false;
    if (isOnline() && !isLocalPostId(postId)) {
      if (!feedCloudSend(cloudFeedComment(postId, clean), "comentar")) return false;
    } else {
      feedLocalPush({ kind: "comment", from: "local", t: Date.now(), post: postId, text: clean });
      if (phone.open && phone.view === "insta") phoneRender();
    }
    delete phone.commentDrafts[postId];
    return true;
  }

  /** Publicar pelo compositor: comprime a foto escolhida antes. */
  async function feedPublishFromComposer() {
    const textEl = getEl("ph-post-text");
    const text = textEl ? textEl.value : phone.postDraft;
    const src = typeof phone.arg === "number" ? phone.data.gallery[phone.arg] : null;
    let img = "";
    if (src) {
      try {
        img = await compressImageDataURL(src, 520, 0.6);
      } catch (err) {
        warn("InstaGrão (foto):", err);
        notify(err && err.message ? err.message : "Não consegui preparar essa foto.", "warn");
        return false;
      }
    }
    const ok = await feedPublish(text, img);
    if (ok) phoneGo("insta");
    return ok;
  }

  // ---------- contatos, mensagens e ligações ----------
  async function phoneAddContact(name, numRaw) {
    const err = getEl("ph-add-err");
    const digits = String(numRaw || "").replace(/\D/g, "");
    // PR 36: salvando o desconhecido de um grupo, volta para
    // o grupo (já mostrando o meu nome para a pessoa).
    const returnGroup =
      phone.view === "addcontact" && phone.arg && typeof phone.arg === "object" ? phone.arg.returnGroup : null;
    if (digits.length < 10) return (err.textContent = "Número inválido.");
    if (digits === cloudNumber()) return (err.textContent = "Esse é o seu número.");
    if (phone.data.contacts[digits]) return returnGroup ? phoneGo("groupchat", returnGroup) : phoneGo("chat", digits); // já está nos contatos
    try {
      const uid = await cloudLookupNumber(digits);
      if (!uid) return (err.textContent = "Número não encontrado.");
      const given = (name || "").trim();
      if (phone.requests[uid]) {
        // essa pessoa já tinha pedido para falar com você: adicionar de volta aceita o pedido
        phone.requests[uid].number = digits;
        phoneAcceptRequest(uid, given);
        return returnGroup ? phoneGo("groupchat", returnGroup) : phoneGo("zap");
      }
      const nm = given || (await cloudPlayerName(uid)) || fmtNumber(digits);
      const status = await cloudSendRequest(uid);
      phone.data.contacts[digits] = { name: nm.slice(0, 30), uid, status };
      phoneSave();
      cloudListenChat(digits, uid);
      if (status === "pending") cloudWatchRequest(digits, uid);
      if (returnGroup) phoneGo("groupchat", returnGroup);
      else phoneGo("chat", digits);
    } catch (e) {
      warn(e);
      err.textContent = "Falha ao enviar o pedido. Confira se as regras do Firebase foram atualizadas (guia, passo 4).";
    }
  }
  /**
   * PR 36 — cria o grupo com os contatos selecionados
   * (`members` sem mim; o cloud inclui quem cria, escreve os
   * convites no inbox e devolve os metadados). Sem cloud
   * (offline/local) não há grupo real: devolve null.
   */
  async function phoneCreateGroup(name, members) {
    const err = getEl("ph-group-err");
    const fail = (msg) => {
      if (err) err.textContent = msg;
      return null;
    };
    const groupName = String(name || "").trim().slice(0, 60);
    if (!groupName) return fail("Dê um nome ao grupo.");
    const selected = (Array.isArray(members) ? members : []).filter(
      (m) => m && typeof m.uid === "string" && m.uid && m.uid !== cloudUid(),
    );
    if (!selected.length) return fail("Escolha pelo menos um contato.");
    if (!isOnline()) return fail("Grupos só funcionam online.");
    try {
      const created = await cloudCreateGroup(groupName, selected);
      if (!created || !created.gid) return fail("Não foi possível criar o grupo.");
      const { gid, ...meta } = created;
      if (!phone.data.groups || typeof phone.data.groups !== "object") phone.data.groups = {};
      phone.data.groups[gid] = meta;
      phone.groupDraft = { name: "", selected: {} };
      phoneSave();
      cloudListenGroup(gid);
      phoneGo("groupchat", gid);
      return gid;
    } catch (e) {
      warn(e);
      return fail("Falha ao criar o grupo. Tente de novo.");
    }
  }
  /**
   * PR 65 — adiciona uma pessoa a um grupo existente. Qualquer
   * membro pode adicionar (não só quem criou: numa mesa, quem
   * está online resolve), mas só contato ACEITO da minha
   * agenda, com conta, que ainda não esteja no grupo — NPC do
   * mestre continua fora (PR 37) e número sem conta não entra.
   * O cloud monta o gid novo e os convites; aqui a entrada
   * antiga é trocada pela nova (o histórico antigo continua
   * visível para mim via `prevGids`, sem apagar mensagem
   * nenhuma) e a tela abre já no grupo novo.
   */
  async function phoneAddToGroup(gid, member) {
    const err = getEl("ph-group-add-err");
    const fail = (msg) => {
      if (err) err.textContent = msg;
      notify(msg, "warn");
      return null;
    };
    const meta = groupMeta(gid);
    if (!meta) return fail("Esse grupo não existe mais neste celular.");
    if (!isOnline()) return fail("Grupos só funcionam online.");
    const uid = member && typeof member.uid === "string" ? member.uid : "";
    if (!uid || uid === cloudUid()) return fail("Escolha um contato da sua agenda.");
    if (isNpcUid(uid)) return fail("NPC do mestre não entra em grupo.");
    if ((meta.members || []).some((m) => m && m.uid === uid))
      return fail("Essa pessoa já está no grupo.");
    const entry = contactByUid(uid);
    if (!entry || contactStatus(entry[1]) !== "accepted")
      return fail("Essa pessoa precisa ser um contato aceito da sua agenda.");
    try {
      const updated = await cloudAddToGroup(gid, { uid, number: entry[0] });
      if (!updated || !updated.gid) return fail("Não foi possível adicionar. Tente de novo.");
      const { gid: newGid, ...newMeta } = updated;
      if (!phone.data.groups || typeof phone.data.groups !== "object") phone.data.groups = {};
      delete phone.data.groups[gid];
      phone.data.groups[newGid] = newMeta;
      phoneSave();
      cloudListenGroup(newGid);
      phoneGo("groupchat", newGid);
      return newGid;
    } catch (e) {
      warn(e);
      return fail("Falha ao adicionar. Tente de novo.");
    }
  }
  // Parte do estado do celular de `phoneAcceptRequest` /
  // `phoneDeclineRequest` (seção 12e, linhas 7057–7095). A parte do
  // Firebase (`rref(...).update(...)` e `cloudListenChat`) fica
  // para o PR 12e, via `hooks.cloud.onRequestAccepted` /
  // `onRequestDeclined` (no-op sem cloud).
  function phoneAcceptRequest(uid, name) {
    const r = phone.requests[uid];
    if (!r) return;
    const n = String(r.number);
    const ex = phone.data.contacts[n];
    const nm = String(name || "").trim() || (ex && ex.name) || fmtNumber(n);
    phone.data.contacts[n] = { name: nm.slice(0, 30), uid, status: "accepted" };
    r.status = "accepted";
    delete phone.reqNames[uid];
    phoneSave();
    const c = getCloud();
    if (c && typeof c.onRequestAccepted === "function") c.onRequestAccepted(uid);
    if (phone.open) phoneRender();
  }
  function phoneDeclineRequest(uid) {
    const r = phone.requests[uid];
    if (!r) return;
    r.status = "declined";
    delete phone.reqNames[uid];
    const c = getCloud();
    if (c && typeof c.onRequestDeclined === "function") c.onRequestDeclined(uid);
    if (phone.open) phoneRender();
  }
  function phoneSendMessage(text) {
    // PR 36: na tela do grupo, o compose manda para a conversa do grupo.
    if (phone.view === "groupchat" && groupMeta(phone.arg)) {
      cloudSendGroupChat(phone.arg, text.slice(0, 200));
      return;
    }
    const fake = PHONE_CONTACTS.find((x) => x.id === phone.arg);
    if (fake) {
      (phone.data.chats[fake.id] = phone.data.chats[fake.id] || []).push(["out", text.slice(0, 200)]);
      phoneSave();
      return phoneRender();
    }
    const c = phone.data.contacts[phone.arg];
    if (c && contactStatus(c) !== "declined") cloudSendChat(c.uid, text.slice(0, 200));
  }

  let ringAudio = null,
    ringUnlocked = false,
    ringUnlocking = false,
    ringWanted = false,
    ringVibrate = false,
    ringPlaying = false,
    remoteAudioPrimed = false,
    callTick = 0;
  function ensureRingAudio() {
    if (!ringAudio) {
      ringAudio = createAudio(RINGTONE_SRC);
      if (!ringAudio) return null;
      ringAudio.loop = true;
      ringAudio.preload = "auto";
      ringAudio.playsInline = true;
    }
    return ringAudio;
  }
  function ringVibrateNow(pattern) {
    try {
      const nav = hooks.navigator || (win && win.navigator);
      if (nav && typeof nav.vibrate === "function") nav.vibrate(pattern);
    } catch (_) {}
  }
  function ringStart(opts = {}) {
    ringWanted = true;
    ringVibrate = !!(opts && opts.vibrate);
    const audio = ensureRingAudio();
    if (ringVibrate) ringVibrateNow([400, 200, 400, 200, 400]);
    if (!audio) return;
    try {
      audio.muted = false;
      audio.volume = 1;
      audio.currentTime = 0;
      ringPlaying = true;
      const p = audio.play();
      if (p && typeof p.then === "function") {
        p.then(
          () => { ringUnlocked = true; ringPlaying = true; },
          () => {
            ringPlaying = false;
            // Autoplay bloqueado (típico de quem recebe: o toque
            // nasce num callback do Firebase, sem gesto). Não
            // desiste: `ringWanted` continua ligado e o próximo
            // gesto chama `ringUnlock`, que tenta de novo.
            ringUnlocked = false;
          },
        );
      } else {
        ringUnlocked = true;
      }
    } catch (_) {
      ringUnlocked = false;
      ringPlaying = false;
    }
  }
  function primeRemoteAudio() {
    if (remoteAudioPrimed || !doc) return;
    try {
      const remote = getEl("ph-remote-audio");
      if (!remote || remote.srcObject || typeof remote.play !== "function") return;
      remoteAudioPrimed = true;
      remote.playsInline = true;
      remote.muted = true;
      const done = () => {
        // Se a voz remota já entrou enquanto o prime estava
        // pendente, não pausa a ligação no meio.
        if (!remote.srcObject) {
          try { remote.pause(); } catch (_) {}
        }
        remote.muted = false;
      };
      const p = remote.play();
      if (p && typeof p.then === "function") p.then(done, () => { remote.muted = false; });
      else done();
    } catch (_) {}
  }
  function ringUnlock() {
    primeRemoteAudio();
    if (ringUnlocked) return Promise.resolve(true);
    const audio = ensureRingAudio();
    if (!audio) return Promise.resolve(false);
    if (ringWanted) {
      // Já há uma ligação tocando (ou tentando tocar): este
      // gesto é a chance de o navegador liberar o som.
      ringStart({ vibrate: ringVibrate });
      return Promise.resolve(ringUnlocked);
    }
    if (ringUnlocking) return Promise.resolve(false);
    ringUnlocking = true;
    const done = () => {
      ringUnlocking = false;
      ringUnlocked = true;
      audio.muted = false;
      audio.volume = 1;
      if (ringWanted && ringPlaying) {
        // A chamada chegou enquanto o prime carregava e já está
        // tocando: não pausa nem reinicia o toque no meio.
        return true;
      }
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (_) {}
      if (ringWanted) ringStart({ vibrate: ringVibrate });
      return true;
    };
    const fail = () => {
      ringUnlocking = false;
      audio.muted = false;
      audio.volume = 1;
      return false;
    };
    try {
      // Pré-carrega o mesmo elemento que a chamada recebida vai
      // reusar, sem fazer barulho: mudo + volume 0, play/pause
      // dentro do gesto. É isso que libera o `play()` futuro
      // fora de gesto nos navegadores móveis.
      audio.muted = true;
      audio.volume = 0;
      audio.currentTime = 0;
      const p = audio.play();
      if (p && typeof p.then === "function") return p.then(done, fail);
      return Promise.resolve(done());
    } catch (_) {
      return Promise.resolve(fail());
    }
  }
  function ringStop() {
    ringWanted = false;
    ringVibrate = false;
    ringPlaying = false;
    ringVibrateNow(0);
    if (ringAudio) {
      try { ringAudio.pause(); } catch (_) {}
    }
  }
  const getRingState = () => ({ unlocked: ringUnlocked, wanted: ringWanted, hasAudio: !!ringAudio });
  function callShow() {
    phone.open = true;
    phone.view = "call";
    phoneApplyShell();
    clearIntervalFn(callTick);
    callTick = setIntervalFn(() => {
      if (!phone.call) return clearIntervalFn(callTick);
      if (phone.call.status === "active") phoneRender();
    }, PHONE_CALL_TICK_MS);
  }
  function callClear() {
    ringStop();
    clearIntervalFn(callTick);
    phone.call = null;
    if (phone.view === "call") phone.view = "home";
    if (phone.open) phoneRender();
  }
  function phoneCallStart() {
    const fake = PHONE_CONTACTS.find((x) => x.id === phone.arg);
    const c = phone.data.contacts[phone.arg];
    // PR 37: NPC administrado pelo mestre não atende ligação
    // — mesmo fluxo dos contatos falsos, sem gravar chamada
    // nenhuma no Firebase. A conversa com ele é por mensagem.
    if (fake || (c && isNpcUid(c.uid))) {
      phone.call = { role: "caller", name: fake ? fake.name : c.name, status: "calling", fake: true };
      ringStart();
      callShow();
      setTimeoutFn(() => {
        if (!phone.call || !phone.call.fake) return;
        ringStop();
        phone.call.status = "nope";
        phoneRender();
        setTimeoutFn(() => phone.call && phone.call.fake && callClear(), PHONE_FAKE_CLEAR_MS);
      }, PHONE_FAKE_NOPE_MS);
      return;
    }
    // PR 38: `pending` pode ser só status local velho de quem
    // solicitou (aceite já gravado no Firebase) — delega ao
    // cloud, que reconcilia a partir de `requests` e só liga
    // com aceite comprovado (avisando se ainda não aceitou).
    // Sem isto, a reconciliação "ao ligar" nunca era alcançada
    // pela interface: botão oculto + no-op silencioso aqui.
    if (c && contactStatus(c) === "declined") return notify("A pessoa recusou o seu contato.", "warn");
    if (c) cloudCallStart(c.uid, c.name);
  }

  function initPhone() {
    phoneLoad();
    // Só na visão do jogador: com `env` presente e `playersMode`
    // falso, não liga nada (o `bootstrapPlayers` é quem chama).
    if (env && !env.playersMode) return;
    if (!doc) return;
    phoneApplySettings(); // PR 36: brilho/papel salvos valem desde a abertura
    phoneApplyShell();
    // PR 35: primeiro gesto em qualquer lugar da página libera
    // o ringtone de quem recebe (ver cabeçalho). Os listeners
    // ficam: `ringUnlock` sai cedo depois de liberado e, se um
    // toque for bloqueado, o próximo gesto tenta de novo.
    const unlockRing = () => { ringUnlock(); };
    for (const type of ["pointerdown", "touchstart", "keydown", "click"]) {
      if (typeof doc.addEventListener === "function")
        doc.addEventListener(type, unlockRing, { capture: true, passive: true });
      else if (win && typeof win.addEventListener === "function")
        win.addEventListener(type, unlockRing, { capture: true, passive: true });
    }
    getEl("phone-fab").addEventListener("click", phoneToggle);
    getEl("ph-close").addEventListener("click", () => {
      phone.open = false;
      phone.max = false;
      phoneApplyShell();
    });
    getEl("ph-expand").addEventListener("click", () => {
      phone.max = !phone.max;
      phoneApplyShell();
    });
    getEl("ph-back").addEventListener("click", () => {
      if (phone.call) return;
      if (phone.view === "photo") phoneGo("gallery");
      else if (phone.view === "addcontact" && phone.arg && typeof phone.arg === "object" && phone.arg.returnGroup)
        phoneGo("groupchat", phone.arg.returnGroup);
      else if (phone.view === "insta-new") phoneGo("insta");
      else if (phone.view === "about") phoneGo("set");
      else if (phone.view === "groupadd") phoneGo("groupchat", phone.arg);
      else if (phone.view === "chat" || phone.view === "addcontact" || phone.view === "groupchat" || phone.view === "newgroup") phoneGo("zap");
      else phoneGo("home");
    });
    getEl("ph-home").addEventListener("click", () => {
      if (!phone.call && !phoneDead()) phoneGo("home");
    });
    getEl("ph-view").addEventListener("click", (e) => {
      if (phoneDead()) return;
      const app = e.target.closest("[data-app]");
      if (app) return phoneGo(app.dataset.app);
      const ct = e.target.closest("[data-contact]");
      if (ct) return phoneGo("chat", ct.dataset.contact);
      const ph = e.target.closest("[data-photo]");
      if (ph) return phoneGo("photo", Number(ph.dataset.photo));
      const sg = e.target.closest("[data-signo]");
      if (sg) return phoneGo("horoscopo", sg.dataset.signo);
      const act = e.target.closest("[data-act]");
      if (!act) return;
      const a = act.dataset.act;
      if (a === "shoot") phoneShoot();
      else if (a === "open-gallery") phoneGo("gallery");
      else if (a === "del-photo") {
        phone.data.gallery.splice(phone.arg, 1);
        phoneSave();
        phoneGo("gallery");
      } else if (a === "add-contact") phoneGo("addcontact");
      else if (a === "req-accept" || a === "req-decline") {
        const w = act.closest("[data-req]");
        if (w) (a === "req-accept" ? phoneAcceptRequest(w.dataset.req, phone.reqNames[w.dataset.req]) : phoneDeclineRequest(w.dataset.req));
      } else if (a === "call") phoneCallStart();
      else if (a === "call-accept") cloudCallAccept();
      else if (a === "call-reject") cloudCallEnd("rejected");
      else if (a === "call-end") (phone.call && phone.call.fake ? callClear() : cloudCallEnd("ended"));
      else if (a === "yt-toggle") ytCmd("toggle");
      else if (a === "yt-back") ytCmd("back");
      else if (a === "yt-fwd") ytCmd("fwd");
      // PR 36 — grupos do LilZap (ações novas no fim da cadeia).
      else if (a === "new-group") {
        phone.groupDraft = { name: "", selected: {} };
        phoneGo("newgroup");
      } else if (a === "open-group") phoneGo("groupchat", act.dataset.group);
      // PR 65 — adicionar pessoa ao grupo / papel de parede próprio.
      else if (a === "add-to-group") phoneGo("groupadd", phone.arg);
      else if (a === "add-person")
        phoneAddToGroup(phone.arg, { uid: act.dataset.uid, number: act.dataset.number });
      else if (a === "wallpaper-apply") phoneApplyWallpaperPreview();
      else if (a === "wallpaper-cancel") phoneCancelWallpaperPreview();
      else if (a === "wallpaper-remove") phoneRemoveWallpaperImage();
      else if (a === "save-unknown")
        phoneGo("addcontact", { number: act.dataset.number || "", returnGroup: phone.view === "groupchat" ? phone.arg : null });
      // PR 36 — InstaGrão / galeria / ajustes
      else if (a === "post-photo") phoneGo("insta-new", phone.arg);
      else if (a === "feed-new") phoneGo("insta-new", null);
      else if (a === "feed-pick") {
        const textEl = getEl("ph-post-text");
        if (textEl) phone.postDraft = textEl.value;
        const idx = Number(act.dataset.idx);
        phoneGo("insta-new", idx >= 0 ? idx : null);
      } else if (a === "feed-like") feedToggleLike(act.dataset.post);
      else if (a === "feed-comments") {
        const id = act.dataset.post;
        phone.feedOpenComments[id] = !phone.feedOpenComments[id];
        phoneRender();
      } else if (a === "set-wallpaper") phoneSetWallpaper(act.dataset.wallpaper);
      else if (a === "open-about") phoneGo("about");
      // PR 36 — Mapinha e cronômetro
      else if (a === "map-zoom-in") phoneMapZoom(1);
      else if (a === "map-zoom-out") phoneMapZoom(-1);
      else if (a === "map-recenter") phoneMapRecenter();
      else if (a === "sw-toggle") phoneSwToggle();
      else if (a === "sw-reset") phoneSwReset();
    });
    getEl("ph-view").addEventListener("submit", (e) => {
      e.preventDefault();
      if (e.target.id === "ph-compose") {
        const inp = getEl("ph-msg-input");
        const text = inp.value.trim();
        if (!text) return;
        inp.value = "";
        phoneSendMessage(text);
        const i2 = getEl("ph-msg-input");
        if (i2) i2.focus();
      } else if (e.target.id === "ph-post-form") feedPublishFromComposer();
      else if (e.target.classList && e.target.classList.contains("ph-comment-form")) {
        const input = typeof e.target.querySelector === "function" ? e.target.querySelector("input") : null;
        feedComment(e.target.dataset.post, input ? input.value : phone.commentDrafts[e.target.dataset.post]);
      } else if (e.target.id === "ph-bank-form") phoneBankTransfer();
      else if (e.target.id === "ph-add-form") phoneAddContact(getEl("ph-add-name").value, getEl("ph-add-num").value);
      else if (e.target.id === "ph-group-form") {
        // PR 36: seleção vem do rascunho (checkboxes), nome do input.
        const members = Object.entries(phone.groupDraft.selected)
          .filter(([, number]) => number)
          .map(([uid, number]) => ({ uid, number }));
        phoneCreateGroup(getEl("ph-group-name").value, members);
      }
      else if (e.target.id === "ph-yt-form") {
        ytPlay(getEl("ph-yt-url").value);
        phoneRender();
      }
    });
    getEl("ph-view").addEventListener("input", (e) => {
      if (e.target.classList && e.target.classList.contains("ph-req-name")) {
        const w = e.target.closest("[data-req]");
        if (w) phone.reqNames[w.dataset.req] = e.target.value;
        return;
      }
      // PR 36: rascunho do novo grupo (nome + checkboxes).
      if (e.target.id === "ph-group-name") {
        phone.groupDraft.name = e.target.value;
        return;
      }
      if (e.target.classList && e.target.classList.contains("ph-group-check")) {
        const uid = e.target.dataset && e.target.dataset.uid;
        if (uid) {
          if (e.target.checked) phone.groupDraft.selected[uid] = (e.target.dataset && e.target.dataset.number) || "";
          else delete phone.groupDraft.selected[uid];
        }
        return;
      }
      // PR 36: arrastar o brilho aplica na hora; o save vai no
      // `change` (soltar), para não regravar a galeria inteira
      // a cada pixel do slider.
      if (e.target.id === "ph-brightness") {
        const b = phoneSetBrightness(Number(e.target.value) / 100);
        const label = getEl("ph-brightness-val");
        if (label) label.textContent = `${Math.round(b * 100)}%`;
        return;
      }
      // PR 45: rascunho do banco sobrevive ao rerender.
      if (e.target.id === "ph-bank-number") { phone.bankDraft.number = e.target.value; return; }
      if (e.target.id === "ph-bank-amount") { phone.bankDraft.amount = e.target.value; return; }
      if (e.target.id === "ph-bank-desc") { phone.bankDraft.desc = e.target.value; return; }
      if (e.target.id === "ph-post-text") {
        phone.postDraft = e.target.value;
        return;
      }
      if (e.target.classList && e.target.classList.contains("ph-comment-input")) {
        phone.commentDrafts[e.target.dataset.post] = e.target.value;
        return;
      }
      if (e.target.id !== "ph-notes") return;
      phone.data.notes = e.target.value;
      phoneSave();
    });
    // PR 36: importar foto da galeria e confirmar o brilho.
    getEl("ph-view").addEventListener("change", (e) => {
      if (phoneDead()) return;
      if (e.target.id === "ph-import-file") {
        const file = e.target.files && e.target.files[0];
        e.target.value = ""; // permite importar o mesmo arquivo de novo
        if (file) phoneImportPhoto(file);
      } else if (e.target.id === "ph-wallpaper-file") {
        // PR 65: foto própria do papel de parede (prévia antes).
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        if (file) phoneImportWallpaper(file);
      } else if (e.target.id === "ph-brightness") {
        phoneSetBrightness(Number(e.target.value) / 100);
        phoneSave();
      }
    });
    if (win)
      win.addEventListener("resize", () => {
        phonePlaceMusic();
        phonePlaceMap();
      });
    setIntervalFn(phoneClock, PHONE_CLOCK_MS);
  }

  return {
    phone,
    contactStatus,
    contactByUid,
    pendingRequests,
    fmtNumber,
    genNumber,
    phoneNumber,
    phoneDead,
    phoneLoad,
    phoneFill,
    phoneSave,
    phoneToggle,
    phoneEscape,
    phoneApplyShell,
    phoneGo,
    phoneClock,
    phoneApplyHealth,
    phoneNotify,
    ytId,
    ytLoadApi,
    ytPlay,
    phoneMusicNow,
    ytCmd,
    phonePlaceMusic,
    phonePlaceMap,
    phoneMapZoom,
    phoneMapRecenter,
    phoneSwToggle,
    phoneSwReset,
    getMiniMap: () => miniMap,
    getStopwatch: () => stopwatch,
    phoneRender,
    lastCloudMsg,
    captureScene,
    phoneShoot,
    phoneAddContact,
    // PR 36 — grupos do LilZap.
    phoneCreateGroup,
    // PR 65 — adicionar pessoa ao grupo + histórico mesclado.
    phoneAddToGroup,
    groupMessages,
    phoneGroupSender,
    lastGroupMsg,
    phoneAcceptRequest,
    phoneDeclineRequest,
    phoneSendMessage,
    // PR 36 — InstaGrão, importação e ajustes
    feedPosts,
    feedPublish,
    feedToggleLike,
    feedComment,
    feedPublishFromComposer,
    phoneImportPhoto,
    compressImageDataURL,
    phoneApplySettings,
    phoneSetBrightness,
    phoneSetWallpaper,
    // PR 65 — papel de parede com foto do próprio aparelho.
    phoneImportWallpaper,
    phoneApplyWallpaperPreview,
    phoneCancelWallpaperPreview,
    phoneRemoveWallpaperImage,
    ringStart,
    ringStop,
    ringUnlock,
    getRingState,
    callShow,
    callClear,
    phoneCallStart,
    // PR 45 — banco do celular.
    renderBank,
    phoneBankTransfer,
    initPhone,
    // Para os testes (e para o PR 12e): o player atual e o timer.
    getYtPlayer: () => ytPlayer,
    setYtPlayer: (p) => { ytPlayer = p; },
    getPhoneSaveTimer: () => phoneSaveTimer,
    PHONE_KEY,
    RINGTONE_SRC,
    PHONE_CLOUD_SAVE_MS,
    PHONE_MUSIC_PLACE_MS,
    PHONE_SHOOT_RERENDER_MS,
    PHONE_FAKE_NOPE_MS,
    PHONE_FAKE_CLEAR_MS,
    PHONE_CALL_TICK_MS,
    PHONE_CLOCK_MS,
    PHONE_SW_TICK_MS,
    PHONE_MAP_STYLE,
    PHONE_MAP_CENTER,
    PHONE_MAP_ZOOM,
  };
}

export default createPhone;
