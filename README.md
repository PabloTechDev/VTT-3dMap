# Xandre — Mapa 3D (VTT)

Mesa virtual de RPG com mapa 3D no navegador, hoje ambientada no
Parque Estadual das Fontes do Ipiranga / Diadema (SP).

Este repositório é a refatoração do `mapa3d.js` monolítico
(7.531 linhas) para ES Modules nativos, sem bundler e sem npm —
o deploy continua sendo arquivos estáticos (Vercel / Live Server).

> **Estado atual: PR 1 — Config + Geo + Estado + Store.**
> Só as seções 1–3 do `mapa3d.js` foram extraídas. O `mapa3d.html`
> atual continua carregando o `mapa3d.js` antigo; nada deste PR
> está integrado ao mapa ainda. Ver `docs/PR1.md`.

## Estrutura

```
src/
  config/
    constants.js          # constantes puras (grade, visão, tamanhos, ícones)
    regions.js            # registro de regiões (só "diadema" por enquanto)
    regions/diadema.js    # Diadema: origem, PLAY_AREA, pins, vista inicial
  core/
    utils.js              # clamp, $, ic, escapeHTML, initials, validImage
    geo.js                # createGeo(region): grid, células, tokenPosition
    state.js              # createState() / createRuntime()
    store.js              # createStore(): save v3, RLE, migração v1
    index.js              # barrel para o main futuro
  adapter.js              # documentação executável de como integrar (PR 7)
tests/
  store.test.mjs          # 21 testes Node, sem dependências
docs/
  PR1.md                  # o que entra, decisões, invariantes, testes
```

## Como rodar os testes

```sh
node --test tests/store.test.mjs
```

Sem dependências, sem build. Requer Node 18+ (ES Modules e `node:test`).

## Como adicionar uma região nova

1. Copie `src/config/regions/diadema.js` para
   `src/config/regions/<id>.js` e troque os dados.
2. Acrescente uma linha ao `REGIONS` em `src/config/regions.js`.
3. Passe o id para `getRegion(id)` / `createGeo()` / `createState()`.

Nenhum outro arquivo precisa mudar. Ver `docs/PR1.md`.

## Créditos

Criado por Pablo Vasconcelos.
