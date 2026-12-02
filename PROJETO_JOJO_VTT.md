# JoJo VTT — Fontes do Ipiranga (mapa de RPG 3D)

Documento de passagem de bastão: descreve **o que já existe e como foi feito**. Não contém roadmap.
Leia inteiro antes de mexer no código.

---

## 1. Visão geral

Mesa virtual (VTT) de RPG, feita pelo usuário com muito carinho, rodando 100% no navegador, sem build e sem backend.
Mapa 3D real da região do Parque Estadual das Fontes do Ipiranga / Diadema (SP), com grid de 15 m, tokens, pins, névoa de guerra, clima/iluminação, estruturas 3D editáveis, postes com mecânica de visão, veículos (carro, ônibus, metrô, bicicleta) com passageiros e árvores low-poly.

- **Stack:** HTML + CSS + JS puro (IIFE, `"use strict"`), **MapLibre GL JS v4.7.1** (CDN unpkg), estilo `https://tiles.openfreemap.org/styles/liberty`, fontes Inter/Oswald (Google Fonts).
- **Arquivos (os 3 do mapa são entregues sempre inteiros; junto vão `firebase-config.js`, `GUIA_FIREBASE.md` e este documento):**
  - `mapa3d.html` — markup, sprite SVG de ícones, sidebar, diálogos, painel da estrutura, roda de giro.
  - `mapa3d.css` — tokens de design em `:root` (tema roxo/dourado), sidebar clara opcional (`body.sidebar-light`).
  - `mapa3d.js` — toda a lógica (~6900 linhas).
- **Idioma:** interface e comentários em português (pt-BR). O usuário fala português e ditou os pedidos por voz; respostas devem ser em português.

### Preferências do usuário (importante)
1. **Devolver os 3 arquivos inteiros atualizados** ao final.
2. **Mexer só no que foi pedido.** Não apagar coisas que possam se relacionar com outras. Ele não quer perder o mapa por erro.
3. Correções necessárias para fazer algo funcionar são aceitas, mas devem ser avisadas.
4. Ele está satisfeito com o ritmo e a evolução; o projeto "está fluindo".

---

## 2. Geografia e grid

- `CELL_METERS = 15`. Grid `GRID_COLS=199` × `GRID_ROWS=335` (~2,95 km × 4,72 km), origem `WEST=-46.6345`, `SOUTH=-23.6785`.
- `METERS_PER_DEG_LAT=111132`, `METERS_PER_DEG_LON = 111320·cos(MID_LAT)`. `DLON/DLAT` = tamanho de uma célula em graus.
- Funções-base: `cellToCenter(col,row)`, `lngLatToCell(lng,lat)` (retorna `null` fora do grid), `clampCell`, `clampLngLat`, `cellIndex`.
- `PLAY_AREA`: polígono recortado da área jogável. Fora dele há uma máscara escura (`world-mask`) e uma moldura dourada (`board-frame`).
- `OLD_GRID` (50 m) só existe para migrar saves v1.

---

## 3. Estado, persistência e formato do save

- Objeto `state` único (seção 2 do JS). Principais campos: `tokens`, `pins`, `explored` (Uint8Array da névoa), `drawings` (estruturas), `selectedTokenId` + `selectedTokenIds` (multi-seleção), `selectedObjectId`, `drawMode`, `viewMode` (`gm`/`player`), `lightPreset`, `wind`, `shadows`, `snapToGrid`, `poleFaulty`, `initiative`, `history/redo`.
- **localStorage:** chave `jojo_vtt_fontes_ipiranga_v2` (a v1 é migrada). `persistState()` grava tudo; `persistSoon()` faz debounce de 300 ms.
- **Exportar/Importar** (.json) usa o mesmo payload (`buildSavePayload` / `applyPayload`), `version: 3`:
  `{ version, savedAt, grid, tokens, pins, drawings, exploredRLE, settings }`.
  - `exploredRLE`: névoa em run-length.
  - `settings`: viewMode, showGrid, showTrees, showPins, brushRadius, wind, shadows, lightPreset, lightSidebar, snapToGrid, showMapLabels, **poleFaulty**, initiative, initiativeTurn.
- Após importar, o handler chama `afterPayloadBuild()` (limpa seleção/gizmo, recria fichas do carro, recalcula luz dos postes).
- **Tudo que é estrutura vai em `state.drawings` e é salvo.** Estado só de runtime (NÃO salvar): `poleRuntime` (pisca), `puffs` (fumaça), `poleLit` (células iluminadas), `lastPuff`. Nunca pendure propriedades temporárias (ex.: `_x`) dentro de objetos de `state.drawings`, pois seriam persistidas.

### Token (`sanitizeToken`)
`id, name, stand, type('player'|'enemy'), color, size('S'|'M'|'L'), image, initiative, freeCoords, range, vision, col, row, inCar`.
- `freeCoords` (lng/lat) só é usado quando `snapToGrid` está **desligado**; senão `null` e vale o centro da célula.
- `inCar` = id do carro onde o token está (ou `null`).
- `tokenPosition(token)` é a **fonte da verdade da posição real**: carro → posição do carro; senão `freeCoords` (se grid livre); senão centro da célula. Use sempre essa função, não `cellToCenter(token.col,token.row)`.

---

## 4. Organização do `mapa3d.js`

| Seção | Conteúdo |
|---|---|
| 1 | Geografia e grid |
| 2 | Estado |
| 3 | Persistência, migração v1, `sanitizeToken/Pin`, `applyPayload` |
| 4 | Árvores: `treeParts`, `generateTrees`, `octagonRing`, `circlePolygon` |
| 5 | GeoJSON: `worldMask`, `boardFrame`, `gridLines`, `fogGeoJSON`, `cellPolygon` |
| 5a | **Estruturas de cenário** (retângulo, círculo, triângulo, poste, rocha, árvore, prédio, carro) |
| 5b | **Carro, passageiros, direção, fumaça e multi-seleção de tokens** |
| 6 | Névoa de guerra (`applyFogCircle`, `revealAroundPlayers`, `refreshFog`) |
| 7 | Tokens (marcadores HTML, seleção, movimento, histórico, alcance do stand, diálogo) |
| 8 | Pins editáveis |
| 9 | Iniciativa, luz do mapa, ventania, minimapa, hover/medição, clique no mapa |
| 10 | Mapa 3D (`initMap`, camadas, `map.on("load")`) |
| 11 | Interface (toasts, lista de tokens, diálogos de confirmação) |
| 12 | `bindEvents` (todos os listeners, teclado) |
| 12b | **Câmera dos jogadores, sincronia entre abas, câmera do carro** (`CHASE`, `sendSync`, `setCamControl`, `setCamMode`, `chaseTick`) |
| 12c | **Celular dos jogadores** (`PHONE_APPS`, `phoneRender`, `captureScene`) |
| 12d | **Névoa de visão** em grid (`visionFogGeoJSON`, 6 camadas `vfog-0..5`)
| 12e | **Online / Firebase** (conta/login, `cloud`, `cloudJoin`, `cloudSend`, pedidos de contato, ligações WebRTC) |
| 13 | `bootstrap` / `bootstrapPlayers` |

Os **dados (dice)** foram removidos a pedido do usuário (usa dados físicos). Não reintroduzir.

---

## 5. Camadas do MapLibre (ordem de empilhamento importa)

Adicionadas em `map.on("load")`: `grid-lines` → `stand-range-*` → `hover-cell-*` → `measure-line` → `drawings-source/drawings-3d` (+ `drawings-outline`) → `pole-glow` (fill, antes de `drawings-3d`) → `props-3d` → `lamps-3d` → `cars-3d` → `smoke-3d` → árvores (`trees-trunks`, `trees-canopy-lower`, `trees-canopy-upper`) → `fog-layer` (extrusão 60 m) → `world-mask-fill` → `board-frame-*` → `selected-outline` e `obj-hover-line` (no topo).

Por quê há várias camadas de extrusão: **`fill-extrusion-opacity` não é data-driven** no MapLibre. Retângulo/círculo/triângulo usam opacidade 0,72 (`drawings-3d`); postes, rochas, árvores e prédios usam `props-3d` (0,97); carros ficam em `cars-3d` separado para poder atualizar a 30 fps sem reenviar todos os objetos; lâmpadas em `lamps-3d` (opaco, sem gradiente vertical).

A névoa fica **acima** das estruturas: em visão de jogador (opacidade 0,99) esconde tudo que não foi revelado.

---

## 6. Estruturas de cenário (seção 5a)

Tipos: `rect, circle, triangle, pole, rock, tree, building, car`.

### Modelo (`sanitizeObject`)
```
{ id, type, cx, cy,        // centro em lng/lat
  hx, hy,                  // meias-medidas em METROS
  rot,                     // giro em radianos (0 = leste)
  fx, fy,                  // flips do triângulo (±1)
  height, color,
  faulty?,                 // poste com defeito
  seed? }                  // rock/tree/building: forma determinística
```
- Geometria local (metros, girada) ↔ lng/lat: `localToLngLat(d,u,v)` / `lngLatToLocal(d,lng,lat)`; `placeRing`, `ellipsePts`, `boxPts`.
- `objectParts(d)` devolve as peças 3D (`{pts, base, height, color}`) de cada tipo; `objectFeatures(d)` converte em GeoJSON. O `seed` + `mulberry32` garante que a forma (rochas, árvores, prédios) seja idêntica a cada redesenho.
- **Compatibilidade:** o formato antigo `{type, a:[lng,lat], b:[lng,lat]}` é convertido em `sanitizeObject`. O círculo antigo (elipse em graus) vira elipse em metros preservada; círculos **novos** são círculos de verdade (raio = distância do arrasto).
- Limite `MAX_OBJECTS = 500`.

### Peças por tipo
- **Retângulo/círculo/triângulo:** 1 extrusão. Triângulo é retângulo (flips `fx/fy` guardam a orientação do arrasto).
- **Poste:** base + haste octogonal (raio ≈ `height·0.04`) + cabeça (lâmpada, em `lamps-source`). Altura padrão 9 m.
- **Rocha:** 3 pedras irregulares empilhadas (seed).
- **Árvore (objeto):** 3 polígonos via `treeParts` (mesma função das árvores do mapa); `fitH` mantém a altura = `height`.
- **Prédio:** corpo + (segundo andar **ou** platibanda) + caixa no topo. Altura padrão 24 m. Desenhado arrastando a base.
- **Carro:** ~9 polígonos (carroceria, vidros, teto, 2 faróis, 4 rodas), 4,6 × 2 m, frente = +x local. Sem alças de tamanho.

### Interação (modos de construção)
Sidebar → acordeão **Construção** (botões `[data-draw]`): Selecionar, Limpar, Retângulo, Círculo, Triângulo, Rocha, Poste, Árvore, Prédio, Carro. `setDrawMode(mode)` alterna (clicar de novo desliga). `state.drawMode ∈ {null,'select','erase', SHAPE_MODES, POINT_MODES}`.
- **Só o botão esquerdo cria/move** (`beginDraw` checa `button===0`, sem Alt/Ctrl/Meta). O direito continua girando a câmera (era um bug antigo: criava formas ao girar).
- **Formas de arrasto** (`SHAPE_MODES`: rect, circle, triangle, building): mousedown→mousemove (preview, altura 1)→mouseup cria e seleciona. `map.dragPan` é desabilitado durante o arrasto.
- **Objetos de clique** (`POINT_MODES`: pole, rock, tree, car): criados no evento `click` (assim o arrasto com botão esquerdo continua movendo o mapa).
- **Espaço + arrastar** move a câmera mesmo com uma ferramenta ativa (`state.spaceHeld`).
- **Selecionar (V):** clique seleciona; arrastar um objeto o move (`state.moveDrag`).
- **Limpar:** clique apaga a estrutura sob o mouse (destaque vermelho). **Não existe mais "apagar tudo"** (removido a pedido). Também `Delete` apaga o selecionado.
- `pickObject(point,lngLat)`: `queryRenderedFeatures` numa caixa de ±6 px nas camadas `PICK_LAYERS` + **fallback** por pegada no chão (`hitFootprint`). `pickCar` é análogo para carros.
- **Gizmo** (`buildGizmo/positionGizmo/attachGizmoDrag`): 4 alças nas bordas (estilo Roblox — a borda oposta fica parada) + bolinha ▲ de altura (arrasto vertical convertido por `ppm` e `sin(pitch)`). Poste: só altura. Carro: nenhuma. As alças são `maplibregl.Marker` HTML e usam **pointer events com `setPointerCapture`** e `stopPropagation` em `mousedown` (senão o mapa começa a arrastar).
- **Roda de giro (tecla R):** overlay SVG (`#rot-wheel`) centrado no objeto; arrastar o anel gira (ângulo calculado no plano do chão via `map.unproject`, então respeita bearing/pitch). Shift = passos de 15°.
- **Painel `#obj-panel`:** cor, altura (oculta no carro), giro em graus, "Com defeito" (só poste), Girar, Excluir.
- Atalhos: `V` selecionar · `R` roda · `Delete/Backspace` apagar · `Ctrl+D` duplicar · `Esc` fecha roda → deseleciona → sai do modo · `Espaço` pan. Detalhes da multi-seleção e do alinhamento à tela: seção 18.

---

## 7. Postes (mecânica de visão)

- Poste aceso projeta uma "poça" de luz no chão (`pole-glow`, 3 círculos concêntricos); raio iluminado = `height × POLE_LIGHT_FACTOR (3,3)` (poste de 9 m ≈ 30 m). A intensidade visual acompanha dia/entardecer/noite (`updateGlowOpacity`, multiplicador 0,5/1,3/2,2).
- **Regra de visão:** se algum token `player` estiver a ≤ `POLE_TRIGGER_M = 100 m` de um poste aceso, as células dentro do raio iluminado ficam **visíveis aos jogadores sem entrar em `explored`** (não persistem). Implementação: `updatePoleLighting()` preenche `poleLit` (Uint8Array do grid); `fogGeoJSON` e `isTokenVisibleToPlayers` consideram `explored || poleLit`. Inimigos dentro da luz passam a ser vistos.
- `updatePoleLighting()` é chamada quando: token se move (tecla, clique, arrasto livre, desfazer), token criado/removido, poste criado/movido/redimensionado/apagado, carro anda, flicker muda.
- **Poste com defeito:** checkbox "Poste com defeito" no dropdown "Opções do poste" (sidebar) vale para os **próximos** postes (`state.poleFaulty`, salvo). `d.faulty` é por objeto (também editável no painel). `tickPoleFlicker` (intervalo 70 ms) alterna `poleRuntime[id].on` com tempos aleatórios (piscadas rápidas de 60–260 ms e pausas de 0,5–4,5 s). Lâmpada apagada = cor `#3b3b46`, sem poça e sem revelar névoa.

---

## 8. Árvores do mapa (seção 4)

- ~588 árvores (alvo 590, tentativas 8500), geradas com `mulberry32(19870101)` dentro de `forestZones`, evitando `isExcluded`. Cada árvore = **3 polígonos de 8 vértices** (tronco + copa baixa + copa alta). Mais 4 árvores grandes de marco.
- **REGRA CRÍTICA:** as posições dependem da *sequência* de chamadas a `rand()`. As 10 chamadas por árvore (`trunkH…upperColor`) **não podem ser removidas nem reordenadas**, senão todas as árvores mudam de lugar. A variedade nova vem de um **segundo RNG** semeado pela coordenada (`mulberry32(hash(lng,lat))`).
- `treeParts(p, v, sx, sy)`: sorteia espécie (`conifer` 34%, `round` 34%, `tall` 18%, `wide` 14%), ajusta raios/alturas, desloca a copa alta, jitter de vértices (±22%) e variação de tom. Retorna peças em metros com `role` (`trunk|lower|upper`). `pushTree` converte para lng/lat. Marcos usam `fitH: 33` (altura original).
- Fontes: `trees-trunks-src`, `trees-lower-src`, `trees-upper-src`.

### Ventania (`swayTrees`, `buildWindModel`, `applyWind`)
- Bug original: as 4 árvores de marco eram geradas com `coordinates: ring` em vez de `[ring]`, o que fazia `swayTrees` lançar exceção a cada ciclo (nada era aplicado). Corrigido.
- Agora: `windModel` guarda, por árvore, anel base e anel de trabalho. A cada 120 ms (se `state.wind && state.showTrees`) desloca copas: rajada global lenta + balanço próprio (fase por árvore) + ondulação radial por vértice. Copa alta mexe ~1,8 m, baixa ~0,9 m; tronco fixo. Ao desligar, volta uma vez à posição original (`windWasOn`).

---

## 9. Tokens, seleção múltipla e movimento

- **Seleção:** `state.selectedTokenId` é o **primário**; `state.selectedTokenIds` é a lista completa. Use `getSelectedTokens()`, `isTokenSelected(id)`, `setTokenSelection(ids)`, `selectToken(id, additive)`. Shift/Ctrl/Meta + clique (marcador, lista ou ficha do carro) soma/tira.
- **Caixa:** Shift + arrastar no mapa (`beginBoxSelect/updateBoxSelect/finishBoxSelect`, overlay `#sel-box`), só na ferramenta "Mover", seleciona **jogadores** visíveis e fora do carro. `boxZoom: false` no `Map`. Botão "Selecionar todos os jogadores" na sidebar.
- **Movimento em grupo:** `moveSelectedTokensTo` (clique) e `groupMoveBy` (teclado WASD/setas). Mantém a formação relativa ao token primário. Grid livre: desloca cada um pelo mesmo delta em lng/lat. Histórico de grupo: `pushHistory({group:[{id,from,to}]})`; `applyMoveAction` entende `group`. Histórico guarda 20 ações.
- `moveTokenToCell(token, col, row, opts={quiet,noHistory})` **retorna a ação** (ou `null` se não saiu do lugar) e zera `freeCoords`.
- **Alcance do stand** (`updateStandRange`): círculo colorido pela cor do token, centrado em `tokenPosition(token)`. Acompanha o token em grid livre (clique, arrasto — evento `drag` do marcador — e teclado). Não aparece para token dentro do carro.
- Névoa: jogadores revelam raio = `vision` (quadrados) ao se mover. Inimigos fora de área explorada ficam ocultos na visão de jogador.
- Outros sistemas inalterados: pins editáveis (ícones, cor, "só mestre"), iniciativa, histórico/undo/redo, régua (Alt + arrastar), minimapa, presets Dia/Entardecer/Noite, sombras, rótulos do mapa, sidebar clara, câmera (inclinação, 3D/2D, norte, vista inicial).

---

## 10. Carro (seção 5b)

- **Criar:** modo Carro, clique no mapa. Objeto `type:'car'` (rot 0 = apontando para leste).
- **Embarcar:** com tokens selecionados (fora de carro), **clicar no carro** (no modo normal, sem ferramenta de construção) → `boardCar`: `token.inCar = car.id`, marcador escondido, posição/célula = do carro, seleção de tokens é limpa e o **carro fica selecionado** (pronto para dirigir). Capacidade 8 (`CAR_CAPACITY`).
- **Fichas:** `syncCarBadges` cria um marcador HTML (`.car-badge`) por carro com passageiros, com um botão (`.cb-chip`) por token; clicar seleciona o token (Shift/Ctrl soma) e desseleciona o carro.
- **Sair:** selecionar um passageiro (ficha ou lista) e **clicar no mapa fora do carro** → `exitCar`: só os selecionados saem, em espiral de células livres ao redor do clique (`SPIRAL`). Apagar o carro solta todos (`releasePassengers`).
- **Dirigir:** carro selecionado + WASD/setas (`driveKey`, `driveLoop` via `requestAnimationFrame`, usa `performance.now()`). Velocidade `CAR_SPEED = 18 m/s`, giro `CAR_TURN = 7 rad/s`. O carro gira em direção à tecla pressionada (direções = eixos do mapa, norte = W, igual aos tokens) e só anda quando o ângulo está a < 90° (curvas naturais). Render a ~30 fps (`refreshCars` envia só os carros). Ao mudar de célula: atualiza `col/row` dos passageiros, revela névoa, recalcula postes, minimapa. Ao soltar as teclas (`stopDrive`) persiste.
- Clicar no chão com o carro selecionado e sem tokens selecionados deseleciona o carro; `Esc` também.
- **Fumaça:** `puffs` (máx. `SMOKE_MAX = 24`), hexágonos extrudados que sobem, crescem e clareiam em 1,7 s, numa única fonte (`smoke-source`) atualizada a cada 100 ms (`tickSmoke`) e só quando há partículas. Ao dirigir emite a cada 150 ms; parado, 1 fio a cada 1,1 s e só para carros na tela com zoom ≥ 15,5.

---

## 11. Interface (HTML/CSS)

- Sidebar (`#sidebar`) com acordeões exclusivos (`<details name="acc">`): Tokens, **Construção**, Mapa e iluminação, Combate e histórico, Pins, Névoa de guerra, Camadas, Câmera, Sessão.
- Barra superior (`#toolbar`): Mover / Revelar / Cobrir, pincel da névoa, alternância Visão do mestre / jogadores. **Retângulo/círculo/triângulo/limpar saíram daqui** e foram para Construção.
- Rodapé `#footer`: linha de status (`setStatus`) + dicas de teclas.
- Elementos flutuantes: `#obj-panel`, `#rot-wheel`, `#sel-box`, `#measure-tooltip`, `#placing-banner`, `#toasts`, minimapa, rastreador de iniciativa.
- Ícones: sprite SVG no topo do HTML (`<symbol id="i-…">`, traço `currentColor`, usados por `.ic`). Adicionados: select, rect, circle, triangle, pole, rock, eraser, build, building, car.
- CSS novo no final do arquivo: `.build-grid`, `.build-sub`, cursores (`cursor-build/erase/pick`), `.gz-*` (alças), `#rot-wheel`, `#obj-panel`, `#sel-box`, `.car-badge/.cb-chip`.

---

## 12. Armadilhas e decisões que valem saber

1. **Clique após arrasto:** `suppressMapClick` agora é um **timestamp** (`performance.now()+250`), não booleano. A versão antiga deixava o flag preso e engolia o próximo clique.
2. **Eventos de marcador HTML borbulham até o mapa.** Qualquer elemento interativo sobre o mapa (alças, roda, fichas do carro) precisa de `stopPropagation` em `mousedown` (e `preventDefault` em `pointerdown` quando usa pointer events).
3. `queryRenderedFeatures` em `fill-extrusion` pode falhar/ser imprecisa; por isso há fallback por pegada.
4. Teclado: `handleBuildKey` (V, R, Delete, Esc, Espaço) roda **antes** da lógica de WASD; WASD vai para o carro se `selectedCar()`, senão move os tokens selecionados. Entradas de texto (`INPUT/TEXTAREA/SELECT`) e diálogos abertos ignoram atalhos.
5. `fogGeoJSON` junta células não reveladas em faixas horizontais (poucos polígonos). Recalcular é caro: só chame quando algo muda (`updatePoleLighting` já compara antes).
6. Não mexer na ordem das chamadas `rand()` da geração de árvores (ver seção 8).
7. Escolhas de interpretação já tomadas: círculo novo é círculo perfeito; direção do carro segue eixos do mapa (não da tela); apagar estrutura não tem desfazer; Shift+arrastar virou seleção em caixa (zoom por caixa desativado).

---

## 13. Como foi testado (e o que NÃO foi)

Não há como abrir os tiles reais em ambiente de IA. Foi usado um **teste de fumaça em Node + jsdom** com um `MapLibre` falso (classes `Map`/`Marker`/fontes/camadas simuladas) que carrega o `mapa3d.html` sem scripts e avalia o `mapa3d.js`, expondo internos via um gancho temporário. Cobertura: criação com botão esquerdo (e não com o direito), poste/rocha/árvore/prédio/carro, giro e roda (R), apagar, exportar/importar (incl. saves antigos `a/b`), luz dos postes por distância, pisca, ventania (copa se mexe, anel fecha, desligar restaura), multi-seleção, movimento/undo em grupo, embarque/direção/saída do carro, fumaça, `inCar` persistido, alcance do stand em grid livre e durante arrasto, e que as árvores mantêm quantidade/posição.

**Não verificado em navegador real** (conferir ao receber feedback do usuário): arrasto das alças e da roda com mouse de verdade, aparência/escala visual dos modelos 3D (prédio, carro, árvores novas, fumaça), precisão do `queryRenderedFeatures` nas extrusões, desempenho com muitos objetos.

---

## 14. Histórico resumido do que foi implementado

1. **Rodada 1:** UX de construção (botão esquerdo cria, direito gira câmera, ferramenta Limpar por clique), formas movidas para a sidebar (acordeão Construção), postes (luz + mecânica de visão a 100 m + poste com defeito que pisca), rochas low-poly, seleção/mover/girar (roda no R)/redimensionar com alças, persistência no exportar/importar, remoção dos dados, correção da ventania.
2. **Rodada 2:** multi-seleção de tokens e movimento em grupo, árvores mais variadas (mesmo número de polígonos e posições), árvore/prédio/carro na aba Construção, carro com passageiros + WASD + rotação + fumaça leve, correção do círculo de alcance do stand em grid livre.

3. **Rodada 3:** árvores com variedade suave (volta a um visual mais padronizado; mesmas posições, mesma sequência de `rand()`), **câmera dos jogadores**, **aba dos jogadores** e **câmera em 3ª pessoa do carro**, **celular** (ver seção 15).

---

## 15. Aba dos jogadores, câmera e celular (rodada 3)

### Aba dos jogadores (`?view=players`)
- Mesma `mapa3d.html`; `PLAYERS_MODE = URLSearchParams.get("view")==="players"`. Abre pelo botão **Abrir aba dos jogadores** (acordeão **Câmera dos jogadores**; `window.open` com nome fixo `jojo_vtt_players`, então reaproveita a aba).
- `body.players-only` esconde sidebar, toolbar, minimapa, rodapé, iniciativa, controles do MapLibre e diálogos (CSS no fim do arquivo). Mapa criado com `interactive:false` e `preserveDrawingBuffer:true`; **nenhum** listener de mouse/teclado do mestre é registrado (`bootstrapPlayers`).
- **Regra de ouro:** a aba dos jogadores **nunca grava** o save (`persistState` retorna cedo em `PLAYERS_MODE`). Ela lê o localStorage só ao abrir e depois recebe tudo pelo `BroadcastChannel("jojo_vtt_sync_v1")` (precisa de mesma origem: Live Server/HTTP).
- Mensagens: mestre→jogadores `{t:"state", payload, camMode}` (save completo, enviado com debounce de 120 ms a cada `persistState`), `{t:"cam", cam, mode, live}` e `{t:"cars", cars:[{id,cx,cy,rot}]}` (~30 fps ao dirigir). Jogadores→mestre `{t:"hello"}` (o mestre responde com estado + câmera). Visão forçada em `player`, seleção sempre vazia.
- Na aba dos jogadores: `F` tela cheia, `P` celular, `Esc` reduz/fecha o celular.

### Câmera dos jogadores (`state.playerCam`)
- `{center:[lng,lat], zoom, pitch, bearing}`, salvo em `settings.playerCam` (exportar/importar incluso). `sanitizeCam` valida.
- **Assumir controle** (`setCamControl`): guarda a câmera do mestre, pula para a câmera dos jogadores e, enquanto ativo, cada `move` do mapa vira `playerCam` e é enviado ao vivo (`live:true` → `jumpTo` lá). Ao soltar, a câmera do mestre volta (`easeTo`) e `playerCam` fica onde foi deixada.
- **Definir câmera dos jogadores aqui** copia a vista atual sem assumir controle (os jogadores recebem com `easeTo` de 900 ms).
- Marcador `.pcam-marker` (ícone + seta na direção do `bearing`) mostra no mapa do mestre onde a câmera está; some enquanto controla ou em câmera de carro.

### Câmera do carro (3ª pessoa)
- `state.camMode`: `"free"` ou id do carro (só runtime, vai em `camMode` das mensagens). Lista dinâmica na sidebar (`renderCamCars`, chamada por `syncCarBadges`): só carros **com passageiros**, "Alternar câmera" por carro e "Voltar para a câmera livre". Carro sem passageiros/apagado devolve a câmera livre sozinho. **Substitui** a câmera comum (tela inteira).
- Na aba dos jogadores `chaseTick` (rAF) segue o carro com suavização: `bearing = 90 − rot°` (caminho mais curto), centro = posição do carro **`CHASE.ahead` m à frente**. Afinar em `CHASE = {zoom, pitch, ahead, posRate, angRate}`: zoom maior = mais perto; pitch maior = menos chão; `ahead` maior = carro mais embaixo na tela e menos fumaça na frente da câmera. A fumaça também é emitida na aba dos jogadores a partir das mensagens `cars`.

### Celular
- HTML `#phone` / `#phone-fab` + CSS `.ph-*`, **só aparece na aba dos jogadores**. Minimizado no canto inferior direito; botão no canto **superior esquerdo** amplia como modal central (`.is-max`); `×` guarda.
- Apps (nomes de brincadeira): Câmera (tira print do mapa **incluindo os tokens**, desenhados à mão no canvas), Galeria (baixar/apagar), **LilZap** (contatos + chat local), Anotaê (bloco de notas) e "em breve": InstaGrão, Mapinha, Spotifai, Ajustes.
- Dados do celular em `localStorage` próprio (`jojo_vtt_phone_v1`, até 12 fotos JPEG), separado do save.

### Árvores
- `treeParts` voltou a variedade **suave**: 16% conífera leve, 72% redonda, 12% alta leve; jitter ±9%, deslocamento da copa alta pequeno. Posições e sequência de `rand()` intactas.

### Não verificado em navegador real (rodada 3)
Teste de fumaça em Node+jsdom com MapLibre falso cobriu: sincronia entre as duas abas, controle de câmera, lista de carros, chase (bearing/frente/caminho mais curto), celular, e que a aba dos jogadores não grava o save. **Falta conferir no navegador:** sensação/enquadramento da câmera do carro (`CHASE`), foto do celular com tokens, desempenho com as duas abas abertas.

---

## 16. Rodada 4: mapa aberto a leste, ventania em árvores construídas e névoa de visão

- **Grid/mapa:** `GRID_COLS` 199 → **285** (a leste, ~4,2 km); `GRID_ROWS` 335 e a origem oeste/sul **não mudaram**, então tokens (col/row) e objetos (lng/lat) continuam no lugar. `PLAY_AREA` ganhou a abertura leste/sudeste (Taboão), com borda em torno de -46.595. A névoa de guerra de saves com 199 colunas é remapeada em `applyPayload` (`remapExplored`). Não foi aberto mais para o sul (exigiria remapear linhas).
- **Pins padrão:** Residência agora em [-46.6142, -23.6698] (perto das Lojas Beto, Av. Prestes Maia); saves com a Residência na posição provisória antiga são atualizados, e se o mestre já mexeu no pin ele é respeitado. O pin "SESI 426" continua onde o mestre colocou. Referência real: Sesi 426 Centro Educacional, Rua Porto Príncipe 117, Taboão/Campanário, Diadema ≈ [-46.6128, -23.6723].
- **Ventania em árvores construídas:** `objectFeatures` marca as copas de objetos `tree` com `properties.sway` (1 = baixa, 2 = alta); `buildPropsWind`/`propsWindStep`/`swayProps` aplicam a mesma ondulação das árvores do mapa e atualizam `props-source`. Recriar objetos (`refreshDrawings`) mantém o balanço se a ventania estiver ligada.
- **Névoa de visão (reformulada, em grid):** igual à névoa de guerra (células de 15 m, extrusão de 60 m), mas só nas células JÁ EXPLORADAS, com 6 faixas de escuridão (`vfog-0..5`, opacidades `VF_OPACITY`) calculadas pela distância ao jogador mais próximo/poste aceso (`visionFogGeoJSON`): nítido até 30% do alcance, escurecendo até ~92%. Alcance = slider (30–400 m) × multiplicador do horário. No mestre 55%, nos jogadores 100%. Recalculada no máximo ~5x/s.
- **Visão por horário:** `VISION_MULT = {day:1.5, dusk:1, night:0.5}`; `effVision(t)` multiplica a visão do token na exploração (todas as chamadas de `applyFogCircle`) e o alcance da névoa de visão.
- **Iniciativa:** "Próximo turno" seleciona o token (`selectInitiativeToken`) e leva a câmera até ele.
- **Testes de fumaça (Node+jsdom, MapLibre falso):** 65 verificações passando (inclui migração da névoa, pins, ventania e névoa de visão). Falta validar no navegador real: aparência da névoa de visão e desempenho com muitas árvores construídas.
- **Próximo (Firebase):** salas por código, jogadores com celular próprio (LilZap com contatos/número fictício, ligações, bateria/quebra controlados pelo mestre). Plano e passo a passo pendentes.

---

## 17. Online (Firebase) e celular por jogador
- Arquivos novos: `firebase-config.js` (preencher) e `GUIA_FIREBASE.md` (passo a passo). Scripts do Firebase (compat 10.12.2) carregados no HTML. Sem config, tudo funciona local como antes.
- **Jogador online** = `?view=players&room=CODIGO` sem `local=1` e Firebase configurado (`PLAYERS_ONLINE`). A aba local do mestre usa `?view=players&local=1` (BroadcastChannel).
- Estrutura `rooms/{código}`: `meta`, `state` ({json, camMode}; imagens de token separadas em `images`), `cam`, `cars`, `players/{uid}` (nome, número, online), `phones/{uid}` (battery, broken: escrito pelo mestre), `phoneData/{uid}` (galeria ≤6 miniaturas, notas, contatos), `numbers/{dígitos}→uid`, `requests/{uidDestino}/{uidOrigem}` ({status, number, t}), `chats/{uidA_uidB}`, `inbox/{uid}/call`, `calls/{id}` (status, offer, answer, ice_*).
- Mestre: acordeões **Sala online** (login, criar/encerrar, link, jogadores conectados) e **Celulares dos jogadores** (bateria 0–100, quebrado). Sala retomada pelo `localStorage` (`jojo_vtt_room_v1`) se a conta logada for a dona (`meta.master === uid`).
- Celular: número fictício único por jogador **e por sala**; LilZap com "+ Adicionar contato" por número (agora é um **pedido**, ver seção 18), chat em tempo real e 📞 (toque `audio/ringtone.mp4`, voz WebRTC com STUN do Google, sinalização no Firebase). Contatos de brincadeira tocam e "não atendem". Bateria 0 = tela preta; quebrado = glitch. **Spotifai**: link do YouTube com play/pause e ±10 s (API IFrame).
- **Não testado contra um Firebase real** (só com testes locais): validar no passo 7 do guia.
- **Pendente/ideias:** mensagens do mestre para o celular dos jogadores, drenar bateria automaticamente, grupos no LilZap, mais apps.

---

## 18. Rodada 5: login por conta, pedidos de contato, construção alinhada à tela, multi-seleção e Ctrl+D

### Login por conta (substitui o login anônimo)
- `cloudInit` não faz mais `signInAnonymously`. `cloudSetup()` (memoizada) inicializa o Firebase, usa persistência **LOCAL**, espera o login salvo e descarta sessões anônimas antigas; `cloudInit()` exige conta (`"Faça login para continuar."`). Funções: `authLogin`, `authSignup`, `authGoogle` (popup), `authReset`, `authLogout`. Erros traduzidos em `AUTH_ERR`. `cloud.user/uid/ready/auth` guardam a sessão.
- `mountAuthForm(host, onDone)` monta o formulário (e-mail/senha, Criar conta, Google, Esqueci a senha) e é usado nos dois lugares: sidebar do mestre (`#auth-host`, `#account-row`, `#btn-auth-out`; o botão Criar sala só aparece logado) e tela de entrada dos jogadores (`#join-auth-card` → depois `#join-form`, com "Trocar de conta").
- **Persistência:** o `uid` é fixo, então `players/{uid}` (nome, **número**), `phoneData/{uid}` (contatos, galeria, notas) e `phones/{uid}` voltam iguais. Os dados são **por sala** (mesma conta em outra sala = outro número/contatos). `jojo_vtt_online_v1` guarda `{room, name, uid}` e o jogador volta direto para a mesa se for a mesma conta. A sala do mestre é retomada (`cloudResumeRoom`) depois de logar.
- Provedores a ativar no Firebase: E-mail/senha e Google (ver guia). Salas criadas na versão anônima ficam órfãs (o dono era um uid anônimo): criar sala nova.

### Pedidos de contato (LilZap)
- "+ Adicionar contato" chama `cloudSendRequest(uid)`: grava `requests/{destino}/{eu}` = `{status:'pending', number, t}` (uma vez por par; a regra proíbe repetir). O contato do pedinte guarda `status` (`pending|accepted|declined`; contato sem status = aceito, por compatibilidade). `cloudWatchRequest` observa o pedido e atualiza o status do pedinte (toast ao ser aceito).
- Quem recebe (`onRequests`) vê **só o número** (nada do nome), as últimas mensagens que a pessoa mandou e um campo de nome opcional, com **Aceitar** (`phoneAcceptRequest`: cria o contato, atualiza `status` para `accepted`) ou **Recusar** (`phoneDeclineRequest`). Selo vermelho no ícone do LilZap (`.ph-badge`) e notificação sonora.
- Pendente: o pedinte já pode **mandar mensagem**, mas **não ligar** (botão 📞 só com `accepted`). Recusado: sem mensagens (bloqueio no cliente) e sem novo pedido (regra). Ligações recebidas só tocam se o `from` está nos contatos aceitos (`contactByUid`).
- Pedidos cruzados (os dois adicionam um ao outro) se aceitam sozinhos. Adicionar de volta alguém que pediu (ou que você recusou) aceita o pedido. `phoneMigrateContacts` converte contatos antigos (sem status) em pedidos ao entrar.
- Regras novas: nó `requests` (`.write` só o destinatário, ou o remetente se ainda não existe; `.validate` só o destinatário pode mudar o status).

### Construção
- **Alinhada à tela:** retângulo, triângulo e prédio nascem com `rot = -bearing` (`viewRot()`, `state.drawRot` fixado no início do arrasto): "para cima na tela" é a frente, independente do norte. A medida do arrasto é feita nos eixos da tela (`makeShape(type,a,b,preview,rot)`); círculo não muda. Formas antigas e objetos de clique (poste, rocha, árvore, carro) mantêm o comportamento anterior.
- **Multi-seleção de estruturas:** `state.selectedObjectIds` (lista) + `state.selectedObjectId` (primário). API: `setObjSelection(ids, primary)`, `selectObject(id)`, `selectedObjects()`. No modo Selecionar: Shift/Ctrl/Cmd + clique soma/tira; **Shift + arrastar no vazio** faz caixa (reusa `boxSel` com `objs:true` e `#sel-box`); arrastar uma estrutura selecionada move **o grupo todo** (`state.moveDrag.items`); clique simples (sem arrastar) num membro volta para a seleção única. O contorno (`selected-source`) mostra todas. Alças de tamanho (gizmo) só com 1 selecionada; a roda (R) gira o grupo em torno do centro comum; o painel aplica cor/altura/defeito ao grupo (esconde "Giro" no grupo); Delete apaga o grupo (`deleteSelectedObjects`). `selectedCar()` só existe com seleção única (não dirige carro dentro de um grupo).
- **Ctrl+D (Cmd+D):** `duplicateSelected()` copia as selecionadas (mesmo `seed`, cor, altura, `faulty`), com novo id, deslocadas para a direita/baixo da tela (≈2,2× o tamanho, entre 5 e 60 m), e a **seleção passa para as cópias**. Respeita `MAX_OBJECTS`. O atalho só é capturado no modo construção ou com algo selecionado (para não brigar com o favoritos do navegador).

### Testes (Node + jsdom, MapLibre e Firebase falsos)
- Construção: 21 verificações (alinhamento com bearing 0°/90°/37°, soma/tira com Shift/Ctrl, mover grupo, Ctrl+D, caixa, Delete, painel).
- Online: 41 verificações com um Realtime Database em memória: login/erro/criar conta, volta direto e mesmo número ao reabrir, pedido → aceitar/recusar, bloqueio de ligação e de mensagem, pedidos cruzados, login do mestre, sala retomada, sair da conta.
- **Não testado contra o Firebase real** (regras de segurança, Google popup, e-mail de redefinição, WebRTC): validar com o passo 7 do guia. Também falta conferir no navegador o visual do formulário de login e dos cartões de solicitação.

---

## 19. Rodada 6: página inicial e painel (`index.html`)

- **Por que a Vercel dava 404:** o site não tinha `index.html` (a página era `mapa3d.html`). Agora `index.html` é a entrada do site.
- Arquivos novos: `index.html` (site para visitantes + painel logado), `portal.css`, `portal.js`. Reusam `firebase-config.js` e o mesmo login do mapa (a sessão é compartilhada, mesma origem).
- **Logo:** espaço `.logo-slot` no topo à esquerda (em `index.html`, dois lugares: `#logo-slot` e `#logo-slot-app`); trocar o `<span class="logo-ph">` por `<img src="logo.png" alt="Logo">`. Nome da marca: `.brand-name`.
- **Painel:** abas Início, **Campanhas** (salas em que a conta é `meta.master`: abrir mesa, copiar link, excluir) e **Personagens** (salas em que entrou como jogador: entrar na mesa, renomear, tirar da lista; "Entrar com um código").
- **Índice `userRooms/{uid}/{código}`** `{role, name, t}`: regra nova no Firebase (ver guia). O painel também guarda cópia em `localStorage` (`jojo_portal_idx_v1_{uid}`) como reserva. Salas encerradas são removidas do índice ao listar. A campanha ganhou `meta.name`.
- **Mudanças no mapa (mínimas):** `?room=CODIGO` no `mapa3d.html` (mestre) retoma essa sala e usa **um save local por campanha** (`jojo_vtt_fontes_ipiranga_v2_CODIGO`; se não existir, começa a partir do save antigo único). A aba local dos jogadores repassa o `room`. `cloudIndexRoom` grava o índice ao criar/entrar numa sala; `cloudCloseRoom` remove. Link "← Voltar ao painel" na sidebar e na tela de entrada dos jogadores.
- Painel → jogador: grava `jojo_vtt_online_v1` `{room,name,uid}` e abre `mapa3d.html?view=players&room=CODIGO`, entrando direto na mesa.
- Não testado em navegador real nem contra o Firebase real.


---

## 20. Rodada 7: formas sólidas, desempenho, veículos novos, cabana/fogueira, muro, mato, palmeira e visual do chão

### Formas sólidas e sem contorno
- `drawings-3d` (retângulo/círculo/triângulo) agora tem opacidade **1** (antes 0,72). A camada `drawings-outline` (linha dourada que aparecia atravessando as faces de trás) foi **removida**.
- **Transparência por objeto** (`d.alpha`, padrão 0 = sólido; 20/40/60/80 %): controle "Transp." ao lado da cor no `#obj-panel` (`#obj-alpha`). Como `fill-extrusion-opacity` não é data-driven, objetos com `alpha > 0` vão para a fonte `ghost-source` e há **uma camada por nível** (`ghost-20..80`, filtro por `tier`). Vale para estruturas comuns; **veículos e postes ignoram** (o controle some quando eles estão na seleção).

### Desempenho (mudanças simples)
1. Todas as extrusões opacas passaram a opacidade 1 (`props-3d`, `cars-3d`, árvores, prédios do mapa base): o MapLibre desenha camadas com opacidade < 1 duas vezes. Só fumaça, chão luminoso, ghost e névoa continuam translúcidos.
2. `refreshDrawings` agora **junta chamadas** (setTimeout 16 ms; não usa rAF para funcionar em aba oculta) e usa **cache de peças por estrutura** (`featCache`, assinatura `objSig`): só recalcula o que mudou. Durante o arrasto de uma forma só a camada das formas é reenviada.
3. Copas, folhas de palmeira e mato que balançam vão para a fonte própria `sway-source` / camada `sway-3d`: a ventania não reenvia mais prédios e postes. Ao criar o cache, as features com `sway` são **clonadas** (o vento altera os anéis).
4. `pixelRatio` limitado a 1,5 no mestre (a aba dos jogadores mantém a resolução nativa por causa do "print" do celular).
5. Hover do Selecionar/Limpar (consulta pesada) limitado a ~20x/s.
- `MAX_OBJECTS` subiu de 500 para **800**.

### Veículos (carro, ônibus, metrô, bicicleta)
- `VEHICLE_SPEC` (seção 5a) define dimensões, capacidade, velocidade, giro e opções por tipo; `isVehicle(d)`. **Todo código que antes olhava `type === "car"` usa `isVehicle`.** `selectedCar()`/`pickCar`/`boardCar`/`syncCarBadges` continuam com esses nomes mas valem para os 4 tipos.
  - Carro 4,6×2 m (8 pessoas) · **Ônibus** 12×2,6 m (60) · **Metrô** 3 vagões ligados por fole+engate, 38,8 m (99) · **Bicicleta** 2 m (**máx. 2**; as fichas mostram a **foto do token** em vez da inicial; sem foto, mostra a inicial).
  - Mesma mecânica: embarcar clicando, WASD, sair clicando fora, câmera em 3ª pessoa (lista "Câmeras dos veículos"; `CHASE_TYPE` ajusta zoom/à frente por tipo).
- **Faróis (só visual, não mexem na exploração):** `d.lights`. Peças acendem (farol/lanterna/janelas de ônibus e metrô) e um **feixe** no chão (`beams-source`/`beam-glow`, antes de `drawings-3d`) acompanha o veículo. Checkbox "Faróis" no painel; "Opções dos veículos" na sidebar vale para os próximos (`state.vehLights`).
- **Veículo com defeito:** `d.faulty` (painel; `state.vehFaulty` para os próximos). O farol **pisca** (mesmo relógio dos postes: `poleRuntime`/`tickPoleFlicker`; ao piscar chama `refreshCars`), sai **fumaça escura da frente** e o veículo **não anda** (`driveKey` avisa por toast; `driveLoop` para). Faulty tem prioridade sobre o botão de faróis.
- **Fumaça** (`emitSmoke(obj, now, mode)`): carro/ônibus pela traseira; **metrô do último vagão** (teto); defeito pela frente; fogueira; bicicleta não solta. `SMOKE_MAX` 40; as partículas têm `h0` (altura inicial), `k` (escala) e `dark`.
- `refreshCars` agora também monta os feixes e usa o cache de peças.

### Estruturas novas
- **Cabana** (`hut`): paredes + telhado de 3 degraus + porta, janelas e chaminé; redimensionável por alças.
- **Fogueira** (`campfire`): pedras, toras e cinzas (estático) + **chamas animadas** na fonte `fire-source` (`tickFire`, ~10 Hz, só se houver fogueiras e zoom ≥ 15) + poça de luz (`glow-source`) + **fumaça** reaproveitando `emitSmoke`. A luz é só visual (não revela névoa).
- **Palmeira** (`palm`): tronco curvado em 3 segmentos, cocos, 8 folhas em 2 níveis com pontas caídas; folhas balançam com a ventania (`sway` 3).
- **Mato baixo/médio/alto** (`grassL/M/H`): mancha escura + tufos em estrela (9/11/14), alturas diferentes; médio e alto balançam (`sway` 4). **Não há geração automática de mato no mapa**: só o que o mestre colocar.
- **Muro/Cerca** (`wall`, modo de **caminho livre**): botão esquerdo + arrastar desenha o caminho do mouse (ponto a cada ≥ 2,5 m, máx. 150) e vira **um único objeto**. Guarda `pts` (metros locais ao centro `cx,cy`, girados por `rot`) e `w` (espessura, padrão 1,2 m); cada trecho é um retângulo fino de pontas quadradas. Altura (alça ▲ ou painel), cor, espessura, transparência, mover, girar (R) e duplicar funcionam; não há alças de borda. `hx/hy` guardam o tamanho da caixa (para seleção por caixa).
- `placePointObject`: `PATH_MODES` (`wall`) e `POINT_MODES` ampliados. Cabana nasce alinhada com a tela.

### Visual do chão (`stylizeGround`, rodada no `load`, antes das nossas camadas)
- Recolore o estilo Liberty por **expressão regular no id da camada** (`GROUND_FILL` para preenchimentos; `ROAD_RE` para linhas de estradas/água): água azul-turquesa, mata verde, parques/gramado verde vivo, cultivo verde-limão, areia, residencial bege etc. Fundo do dia `GROUND_BG_DAY`. Prédios do mapa base ganham cor por altura (quentes → arroxeados).
- `ground-patches`: ~420 manchas largas e suaves de cor (determinísticas, `mulberry32(20260101)`), abaixo da água/estradas, para quebrar a monotonia.
- **Não verificado em navegador real:** como os ids exatos das camadas do OpenFreeMap Liberty não puderam ser consultados, a recoloração depende do casamento por nome (camadas que não casarem ficam como antes). Ajuste as regras em `GROUND_FILL`/`ROAD_RE` e as cores conforme o gosto.

### Testes
Node + jsdom com MapLibre falso: criação dos 12 tipos novos (peças válidas), muro (segmentos, hit, save/load), transparência (camada ghost), limites de passageiros (ônibus 25, bicicleta 2), faróis/feixes, defeito, fumaça (metrô no teto, bike sem fumaça, fogueira), chamas, cache e Ctrl+D. Visual dos modelos conferido em pré-visualização 3D offline. **Falta conferir no navegador:** aparência real do chão estilizado, escala dos modelos, desempenho comparativo e o arrasto do muro com mouse.
