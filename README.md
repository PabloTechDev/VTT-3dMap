# Xandre — Mapa 3D (VTT)

Mesa virtual de RPG com mapa 3D no navegador, hoje ambientada no
Parque Estadual das Fontes do Ipiranga / Diadema (SP).

Este repositório é a refatoração do `mapa3d.js` monolítico
(7.531 linhas) para ES Modules nativos, sem bundler e sem npm —
o deploy continua sendo arquivos estáticos (Vercel / Live Server).

> **Estado atual: PR 3 — Entidades: estruturas, postes e veículos.**
> Seções 5a e 5b do `mapa3d.js` extraídas, somando às seções 1–3
> do PR 1 e 4, 5 (GeoJSON) e 6 do PR 2. O `mapa3d.html` atual
> continua carregando o `mapa3d.js` antigo; nada destes PRs está
> integrado ao mapa ainda. Ver `docs/PR1.md`, `docs/PR2.md` e
> `docs/PR3.md`.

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
    index.js              # barrel para o main futuro
  map/
    trees.js              # generateTrees(), treeParts() — RNG intocável
    geojson.js            # máscara, moldura, grade, névoa, cellPolygon
    fog.js                # createFog(): névoa de guerra
    index.js              # barrel do mapa
  entities/
    specs.js              # VEHICLE_SPEC, OBJ_COLOR, OBJ_DEF_H, MAX_OBJECTS
    objects.js            # sanitizeObject, geometria, objectParts/Features
    poles.js              # luz dos postes, flicker (createPoles)
    drawings.js           # cache, refreshDrawings, vento, afterPayloadBuild
    vehicles.js           # carros, passageiros, WASD, fumaça, seleção
    index.js              # barrel das entidades
  adapter.js              # documentação executável de como integrar (PR 7)
tests/
  store.test.mjs          # 21 testes Node, sem dependências (PR 1)
  map.test.mjs            # 13 testes Node, sem dependências (PR 2)
  entities.test.mjs       # 26 testes Node, sem dependências (PR 3)
docs/
  PR1.md                  # o que entra, decisões, invariantes, testes
  PR2.md                  # idem, com a prova de determinismo das árvores
  PR3.md                  # idem, com hooks e PRs futuros
```

## Como rodar os testes

```sh
node --test tests/entities.test.mjs tests/map.test.mjs tests/store.test.mjs
```

Sem dependências, sem build. Requer Node 18+ (ES Modules e `node:test`).

Os testes do PR 3 importam os módulos do PR 1 e do PR 2
(`src/config`, `src/core/*`, `src/map/*`), que já estão na
`main`. Para rodar fora do repositório, sobreponha esta pasta
sobre uma cópia da `main` (ou dos diretórios do PR 1 e do PR 2)
— ver `docs/PR3.md`.

## Como adicionar uma região nova

1. Copie `src/config/regions/diadema.js` para
   `src/config/regions/<id>.js` e troque os dados.
2. Acrescente uma linha ao `REGIONS` em `src/config/regions.js`.
3. Passe o id para `getRegion(id)` / `createGeo()` / `createState()`.

Nenhum outro arquivo precisa mudar. Ver `docs/PR1.md`.

## Créditos

Criado por Pablo Vasconcelos.
