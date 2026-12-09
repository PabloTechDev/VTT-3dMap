# Xandre — Mapa 3D (VTT)

Mesa virtual de RPG com mapa 3D no navegador, hoje ambientada no
Parque Estadual das Fontes do Ipiranga / Diadema (SP).

Este repositório é a refatoração do `mapa3d.js` monolítico
(7.531 linhas) para ES Modules nativos, sem bundler e sem npm —
o deploy continua sendo arquivos estáticos (Vercel / Live Server).

> **Estado atual: PR 10 — Online/Firebase (seção 12e).**
> `createCloud(ctx)` traz o online (conta, sala por código,
> estado/câmera/carros, chat, pedidos de contato, ligações
> WebRTC) e o liga de verdade no `main.js` (`hooks.cloud` /
> `cloudSend` / `bindOnlineEvents` / `cloudPlayerBoot` agora
> delegam para o cloud real), somando a seção 12e às seções
> 1–3 do PR 1, 4, 5 (GeoJSON) e 6 do PR 2, 5a e 5b do PR 3,
> 7 e 8 do PR 4, à UI de construção/edição e à seção 9 do
> PR 5, à interface geral + eventos do PR 6, ao `main.js`
> do PR 7 (seção 10, 12b e 13), ao celular do PR 8 (seção
> 12c) e à névoa de visão do PR 9 (seção 12d). É o último
> pedaço do `mapa3d.js` — falta só a integração ao
> `mapa3d.html` (PR 11). O `mapa3d.html` atual continua
> carregando o `mapa3d.js` antigo; nada destes PRs está
> integrado ao mapa ainda. Ver `docs/PR1.md`,
> `docs/PR2.md`, `docs/PR3.md`, `docs/PR4.md`,
> `docs/PR5.md`, `docs/PR6.md`, `docs/PR7.md`,
> `docs/PR8.md`, `docs/PR9.md` e `docs/PR10.md`.

## Estrutura

```
src/
  config/
    constants.js          # constantes puras (grade, visão, tamanhos, ícones)
    regions.js            # registro de regiões (só "diadema" por enquanto)
    regions/diadema.js    # Diadema: origem, PLAY_AREA, pins, vista inicial
  core/
    utils.js              # clamp, $, ic, escapeHTML, initials, validImage
    rng.js                # mulberry32 determinístico (árvores, estruturas)
    geo.js                # createGeo(region): grid, células, tokenPosition
    state.js              # createState() / createRuntime()
    store.js              # createStore(): save v3, RLE, migração v1
    history.js            # pushHistory, undo/redo dos movimentos
    index.js              # barrel para o main futuro
  map/
    trees.js              # generateTrees(), treeParts() — RNG intocável
    geojson.js            # máscara, moldura, grade, névoa, cellPolygon
    fog.js                # createFog(): névoa de guerra
    wind.js               # luz do mapa, vento (seção 9)
    map.js                # createMapApp(): initMap, chão, prédios (seção 10)
    vision-fog.js         # createVisionFog(): névoa de visão (seção 12d)
    index.js              # barrel do mapa
  camera/
    camera.js             # câmera dos jogadores, câmera do carro (seção 12b)
    sync.js               # sync mestre ↔ jogadores (seção 12b)
    index.js              # barrel da câmera
  phone/
    phone.js              # celular do jogador: LilZap, câmera, Spotifai, ligações (seção 12c)
    index.js              # barrel do celular
  online/
    cloud.js              # online/Firebase: conta, sala, chat, ligações WebRTC (seção 12e)
    plans.js              # seam de planos: canUse(feature, plan), liberado por enquanto
    index.js              # barrel do online
  main.js                 # createApp(ctx): wiring + bootstrap (seção 13)
  entities/
    specs.js              # VEHICLE_SPEC, OBJ_COLOR, OBJ_DEF_H, MAX_OBJECTS
    objects.js            # sanitizeObject, geometria, objectParts/Features
    poles.js              # luz dos postes, flicker (createPoles)
    drawings.js           # cache, refreshDrawings, vento, afterPayloadBuild
    vehicles.js           # carros, passageiros, WASD, fumaça, seleção
    tokens.js             # tokens: marcadores, movimento, alcance, diálogo
    pins.js               # pins editáveis: marcadores, lista, placing
    index.js              # barrel das entidades
  ui/
    build.js              # construção: formas, muros, modos, atalhos
    gizmo.js              # seleção, hover, gizmo, roda, painel
    initiative.js         # rastreador de iniciativa (por pontos)
    hover.js              # hover, medição, clique no mapa
    minimap.js            # minimapa
    toasts.js             # showToast (2800 ms, fade 0,25 s, remove 260 ms)
    dialogs.js            # openConfirm, confirmDialogOk
    status.js             # setStatus, applyToolUI/ViewMode/Layers/Sidebar
    token-list.js         # renderTokenList
    events.js             # bindEvents, handleKeyDown, export/import save
    index.js              # barrel da UI
  adapter.js              # documentação executável de como integrar (PR 7)
tests/
  store.test.mjs          # 21 testes Node, sem dependências (PR 1)
  map.test.mjs            # 13 testes Node, sem dependências (PR 2)
  entities.test.mjs       # 26 testes Node, sem dependências (PR 3)
  tokens.test.mjs         # 29 testes Node, sem dependências (PR 4)
  pins.test.mjs           # 13 testes Node, sem dependências (PR 4)
  build.test.mjs          # 19 testes Node, sem dependências (PR 5)
  gizmo.test.mjs          # 14 testes Node, sem dependências (PR 5)
  section9.test.mjs       # 24 testes Node, sem dependências (PR 5)
  chrome.test.mjs         # 17 testes Node, sem dependências (PR 6)
  events.test.mjs         # 35 testes Node, sem dependências (PR 6)
  map-init.test.mjs       # 15 testes Node, sem dependências (PR 7)
  camera.test.mjs         # 25 testes Node, sem dependências (PR 7)
  main.test.mjs           # 14 testes Node, sem dependências (PR 7 + PR 8 + PR 9 + PR 10)
  phone.test.mjs          # 44 testes Node, sem dependências (PR 8)
  vision-fog.test.mjs     # 26 testes Node, sem dependências (PR 9)
  cloud.test.mjs          # 42 testes Node, sem dependências (PR 10)
  fakes.mjs               # fakes de DOM/MapLibre + mesa real (PR 5 + PR 6 + PR 7 + PR 8 + PR 9 + PR 10)
docs/
  PR1.md                  # o que entra, decisões, invariantes, testes
  PR2.md                  # idem, com a prova de determinismo das árvores
  PR3.md                  # idem, com hooks e PRs futuros
  PR4.md                  # idem, com hooks de tokens/pins e o wiring
  PR5.md                  # idem, com hooks de UI/seção 9 e a correção do hover
  PR6.md                  # idem, com o inventário dos 47 handlers da seção 12
  PR7.md                  # idem, com ordem das camadas, ordem de init e hooks futuros
  PR8.md                  # idem, com o inventário da seção 12c e os hooks do cloud
  PR9.md                  # idem, com o inventário da seção 12d e a preparação para o futuro
  PR10.md                 # idem, com o inventário da seção 12e, o seam de planos e a preparação para o futuro
```

## Como rodar os testes

```sh
node --test tests/cloud.test.mjs tests/vision-fog.test.mjs tests/phone.test.mjs tests/map-init.test.mjs tests/camera.test.mjs tests/main.test.mjs tests/chrome.test.mjs tests/events.test.mjs tests/build.test.mjs tests/gizmo.test.mjs tests/section9.test.mjs tests/tokens.test.mjs tests/pins.test.mjs tests/entities.test.mjs tests/map.test.mjs tests/store.test.mjs
```

Sem dependências, sem build. Requer Node 18+ (ES Modules e `node:test`).

Os testes do PR 10 importam os módulos dos PRs 1, 2, 3, 4, 5,
6, 7, 8 e 9 (`src/config`, `src/core/*`, `src/map/*`, `src/entities/*`,
`src/ui/*`, `src/camera/*`, `src/phone/*`, `src/main.js`), que já estão na
`main`. Para rodar fora do repositório, sobreponha esta pasta
sobre uma cópia da `main` (ou dos diretórios dos PRs 1, 2, 3,
4, 5, 6, 7, 8 e 9) — ver `docs/PR10.md`.

## Como adicionar uma região nova

1. Copie `src/config/regions/diadema.js` para
   `src/config/regions/<id>.js` e troque os dados.
2. Acrescente uma linha ao `REGIONS` em `src/config/regions.js`.
3. Passe o id para `getRegion(id)` / `createGeo()` / `createState()`.

Nenhum outro arquivo precisa mudar. Ver `docs/PR1.md`.

## Créditos

Criado por Pablo Vasconcelos.
