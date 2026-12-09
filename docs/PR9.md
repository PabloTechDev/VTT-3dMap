# PR 9 — Névoa de visão (seção 12d)

Extração da seção 12d de `mapa3d.js` (linhas 7337–7475) para
ES Modules nativos, sobre a `main` já com os PRs 1–8 merged.
Nada além disso: a seção 12e (online/Firebase) fica para o
PR 10.

## O que entra

| Arquivo | Linhas | Conteúdo |
|---|---|---|
| `src/map/vision-fog.js` | novo | `createVisionFog()`: todo o estado e funções da 12d |
| `src/map/index.js` | atualizado | barrel do mapa + `vision-fog.js` |
| `src/main.js` | atualizado | cria o `visionFog` e liga os 5 hooks reais |
| `tests/vision-fog.test.mjs` | novo | 20 testes da seção 12d |
| `tests/main.test.mjs` | atualizado | +1 teste de wiring (12 testes) |
| `tests/fakes.mjs` | atualizado | `makeCtx()` monta a névoa e liga os hooks |
| `README.md` | atualizado | estado PR 9 |

## Mapa seção → arquivo

Seção 12d, linhas 7337–7475, função por função (nenhuma
ficou de fora):

| Original | Novo |
|---|---|
| `VF_OPACITY`, `VF_GM_STRENGTH`, `VF_CLEAR` | constantes exportadas de `vision-fog.js` (valores idênticos); `VF_HEIGHT = 60`, `VF_COLOR = "#0a0514"`, `VF_THROTTLE_MS = 200` nomeados a partir dos literais |
| `vfTimer`, `vfLast` | closure de `createVisionFog()` |
| `vfStrength()` | método `vfStrength()` (jogador 1, mestre 0.55) |
| `visionRadiusMeters()` | método `visionRadiusMeters()` (`VISION_MULT` do PR 1, importado) |
| `visionFogGeoJSON()` | `visionFogGeoJSON(state, geo, opts)` pura + método do factory; a coleta de luzes virou `collectVisionLights()` (ver abaixo) e a faixa virou `visionBandOf()` pura |
| `addVisionFogLayers()` | método; 6 camadas `vfog-0..5` |
| `applyVisionFogStrength()` | método |
| `refreshVisionFog()` | método |
| `drawVisionFogSoon()` | método (throttle 200 ms) |
| `syncVisionFogUI()` | método |
| `bindVisionFogEvents()` | método (checkbox persiste com `persistState`, slider com `persistSoon`, clamp 30–400) |

## Decisões

1. **Coleta de luzes nomeada e testável.** No original, as
   luzes eram coletadas dentro de `visionFogGeoJSON()`.
   Aqui a coleta é `collectVisionLights(state, geo, opts)`,
   exportada e testada sozinha: tokens jogador (via
   `geo.tokenPosition`, respeitando carro e `freeCoords`) +
   postes acesos (`poleIsOn`/`poleLightRadius`, PR 3). É a
   porta de extensão da diretriz macro (ver "Preparação para
   o futuro").
2. **`visionBandOf(lights, col, row)` pura.** O `bandOf`
   interno do original virou função exportada, com a
   matemática VERBATIM (smoothstep `a²(3−2a)`, corte
   `e < 0.07`, `VF_CLEAR = 0.3`).
3. **Ligação no `main.js`.** O `visionFog` é criado logo
   após o `fog` (ordem de criação do PR 7, passo 5) e os
   cinco hooks viram delegações para `boxes.visionFog`, com
   fallback para `futureHooks.*` se a névoa não existir —
   mesmo padrão do celular no PR 8. Com isso, os chamadores
   que já delegavam para os hooks passam a usar a névoa
   real sem nenhuma mudança neles: `map.js` (`initMap`,
   PR 7), `status.js` (`applyViewModeUI`/`applyLayersUI`,
   PR 6), `events.js` (`bindEvents`, PR 6), `sync.js`
   (`applyRemoteCars`, PR 7) e `vehicles.js` (dirigir,
   PR 3).
4. **`poleRuntime` passado explicitamente.** O original lia
   o relógio de flicker global; aqui `createVisionFog`
   recebe `poleRuntime` (o mesmo do `main.js`/PR 3). Sem
   ele, postes com defeito contam como acesos — mesmo
   default de `poleIsOn`.
5. **Sem DOM, sem mapa: no-op.** `addVisionFogLayers` /
   `refreshVisionFog` sem mapa e `bindVisionFogEvents` /
   `syncVisionFogUI` sem documento saem sem efeito, sem
   lançar (mesma divergência intencional do PR 1). No
   original, elemento ausente lançava TypeError.

## Invariantes preservados

- `VF_OPACITY = [0.14, 0.3, 0.46, 0.62, 0.78, 0.92]`,
  `VF_GM_STRENGTH = 0.55`, `VF_CLEAR = 0.3`, extrusão de
  60 m, cor `#0a0514`, sem gradiente vertical.
- Só células JÁ EXPLORADAS entram; desligado, GeoJSON vazio.
- Throttle de `drawVisionFogSoon`: no máximo ~5x/s
  (`wait = max(0, 200 − (now − vfLast))`).
- Raio do slider preso em 30–400 m; valor inválido vira 100.
- A aba dos jogadores nunca grava o save (PR 1, intacto).

## Testes

`node --test tests/*.test.mjs`: **26 novos** (visão) + **1
novo** (wiring no `main.test.mjs`) + **306 anteriores sem
regressão**, total **333 passando, 0 falha**. Verificação por grep: `VF_OPACITY`,
`VF_GM_STRENGTH`, `VF_CLEAR`, `#0a0514`, altura 60 e o
throttle de 200 ms conferem com o original; todas as
funções da seção 12d estão no novo módulo (tabela acima).

## Riscos

- A névoa de visão percorre o grid inteiro (285×335) a cada
  recálculo; o throttle de 200 ms já existia no original e
  foi mantido. Se um dia ficar pesado, o ponto certo de
  otimizar é `visionFogGeoJSON` (ex.: recalcular só as
  linhas tocadas), não o throttle.
- `FakeMap.getSource` cria a fonte se ela não existir; nos
  testes, `refreshVisionFog` sem `addVisionFogLayers` não
  prova a ausência da fonte no mapa real — o teste de
  `mapLoaded = false` cobre o guarda principal.

## Preparação para o futuro (diretriz macro do Pablo)

> Não implementamos nenhuma feature nova neste PR. O que
> segue é só o terreno preparado, para analisar e implementar
> juntos ao final desta etapa.

### Onde um futuro `canUse(feature, plan)` se encaixaria aqui

Hoje `createVisionFog` não sabe nada de plano: raio,
faixas e força são os mesmos para todo mundo. Se a visão
estendida virar recurso de plano, o ponto de encaixe é
**um só**: o factory receberia `deps.plan` (ou
`deps.canUse`) e usaria em três lugares, sem tocar na
matemática de `visionBandOf` nem no GeoJSON:

1. **Raio máximo** — `syncVisionFogUI`/`bindVisionFogEvents`
   prenderiam o slider num teto por plano (ex.: 100 m no
   gratuito, 400 m no Mestre dos Magos); o `clamp(30, 400)`
   viraria `clamp(30, tetoDoPlano)`.
2. **Força no mestre** — `vfStrength()` poderia devolver
   menos que 0.55 para planos pagos (névoa mais fraca para
   o mestre ver melhor), ou 1 para o jogador em qualquer
   plano.
3. **Faixas** — `VF_OPACITY` poderia ganhar uma variante
   por plano (transições mais suaves), mas isso é o menos
   provável de valer a pena: 6 camadas fixas já são baratas.

Nada disso está ligado: não existe `canUse` no código, e
nenhum comportamento muda por plano hoje.

### Ideias pontuais de estruturação (para a pausa final)

1. **Fontes de luz como registro, não como `if`.** Hoje
   `collectVisionLights` tem duas fontes fixas (tokens,
   postes) + `lightSources` extras. Na pausa final, vale
   transformar isso num registro explícito —
   `registerLightSource(id, fn)` num `src/map/lights.js` —
   para que cada novo tipo de estrutura (tocha, fogueira,
   poste novo, Stand que brilha) se registre sozinho, com
   id e prioridade, em vez de cada PR editar a coleta.
   Este PR já deixou o formato do trio `[col, row, alcance]`
   e o parâmetro `lightSources` prontos para isso.
2. **Névoa como "efeito de grade" genérico.** `visionFogGeoJSON`
   e `fogGeoJSON` (PR 2) fazem o mesmo trabalho — varrer o
   grid, fundir runs por faixa, cuspir polígonos — com
   regras de banda diferentes. Na pausa final, vale extrair
   um `gridBandsGeoJSON(state, geo, bandOf)` compartilhado,
   com a névoa de guerra e a de visão passando só a função
   de banda. Isso também facilita um terceiro efeito de
   grade no futuro (ex.: área de uma magia, alcance de um
   Stand) sem copiar o loop de novo.
3. **Ações por plano como "capacidades", não como `if`s
   espalhados.** Quando chegar a hora do gating, não
   espalhar `if (plan === ...)` pelos módulos: um único
   `src/online/plans.js` com `canUse(feature, plan)` (já
   previsto no plano de arquitetura) e cada módulo
   recebendo só as capacidades que usa via `deps`
   (como este PR fez com `lightSources`). A névoa é o
   exemplo: ela receberia `deps.plan` e pronto.

## Próximo passo sugerido

**PR 10 — online/Firebase (seção 12e, linhas 6460–7336):**
`cloud`, `cloudSetup`, `cloudStartMaster`, `cloudSend`,
`renderOnlineUI`, `bindOnlineEvents`, WebRTC, e ligar os
hooks `cloud`/`cloudPlayerBoot`/`bindOnlineEvents` que
ainda são no-op no `main.js`. Depois dele, a integração do
novo `main.js` ao `mapa3d.html`.
