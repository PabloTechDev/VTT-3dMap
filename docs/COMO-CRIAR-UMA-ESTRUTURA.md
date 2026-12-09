# Como criar uma estrutura

> **Tempo:** ~5 minutos. **Você só vai criar 1 arquivo e editar
> 1 linha.** Nada de editor visual, nada de programação de
> comportamento — este guia é só para *registrar* uma estrutura
> nova (um tipo que aparece na UI de construção, pode ser
> colocado no mapa e salvo). O desenho 3D dela usa a geometria
> genérica até alguém modelar as peças em
> `src/entities/objects.js` (fora do escopo deste guia).

## Passo 1 — Copie a tenda

O arquivo de exemplo é a tenda, a estrutura mais simples que
existe:

```
src/entities/structures/tent.js
```

Copie-o para um arquivo novo com o id da sua estrutura (sempre
**kebab-case**, minúsculas com hífens — ex.: `torre-de-vigia`):

```
src/entities/structures/torre-de-vigia.js
```

## Passo 2 — Mude os valores

O arquivo inteiro é só uma definição. Troque os valores — não
mude a forma:

```js
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const torreDeVigia = {
  id: "torre-de-vigia", // único; kebab-case; é o `type` salvo no mapa
  label: "Torre de vigia", // nome que aparece na UI
  category: "construcao", // forma | construcao | abrigo | veiculo | natureza | utilidade
  color: "#8a7f72", // hexadecimal "#rrggbb"
  height: 8, // altura padrão em metros (0.5–300)
  geometry: "point", // "shape" (arrastar) | "path" (caminho livre) | "point" (clique)
  hint: "Torre de vigia: clique no mapa para colocar.", // dica da barra de status
};

export default torreDeVigia;
```

Regras de cada campo (o validador confere tudo — ver passo 4):

| Campo | Obrigatório | Regra |
|---|---|---|
| `id` | sim | único, kebab-case (`torre-de-vigia`, não `TorreDeVigia`). Os antigos `grassL`/`grassM`/`grassH` são exceção histórica — não crie ids assim. |
| `label` | sim | texto não vazio. |
| `category` | sim | uma das 6: `forma`, `construcao`, `abrigo`, `veiculo`, `natureza`, `utilidade`. |
| `color` | sim | hexadecimal `#rrggbb` (ex.: `"#8a7f72"`). |
| `height` | sim | número de 0.5 a 300. |
| `geometry` | sim | `shape` (retângulo/círculo/triângulo/prédio: arrastar), `path` (muro: caminho livre) ou `point` (todo o resto: clique). |
| `hint` | sim | texto não vazio; é o que a barra de status mostra ao construir. |
| `hx`, `hy`, `cap`, `speed`, `turn`, `beam`, `em` | só se `category` for `veiculo` | medidas e mecânica do veículo (ver `car.js`/`bike.js`). Em qualquer outra categoria, esses campos são erro. |
| `smoke`, `photo` | não | só para veículos: `smoke: false` desliga a fumaça; `photo: true` mostra a foto dos passageiros. |

Como escolher a categoria: `forma` são as formas livres que
nascem do arrasto; `veiculo` dirige com WASD; o resto é o
sentido da coisa — `abrigo` (cabana, tenda), `construcao`
(prédio, muro), `natureza` (árvore, rocha, mato) e `utilidade`
(poste, fogueira). A categoria decide onde a estrutura cai:
veículos vão para a camada de carros, formas livres para a de
desenho e todo o resto para a de props — sem você precisar
dizer mais nada.

## Passo 3 — Registre (1 linha)

Abra `src/entities/structures/index.js` e acrescente duas
coisas — o import e o `register`, no fim da lista:

```js
import { torreDeVigia } from "./torre-de-vigia.js";
// ...
register(torreDeVigia);
```

Pronto. A estrutura já aparece na UI de construção (o modo
entra em `POINT_MODES`/`SHAPE_MODES`/`PATH_MODES` conforme a
geometria, o rótulo em `OBJ_LABEL`, a cor em `OBJ_COLOR`, a
altura em `OBJ_DEF_H` e a dica em `BUILD_STATUS` — tudo
derivado do registro por `src/entities/specs.js`).

## Passo 4 — Valide

Na raiz do repo:

```bash
node --check src/entities/structures/torre-de-vigia.js
node --test tests/structures.test.mjs
```

Se a definição tiver qualquer problema (id duplicado, campo
faltando, cor inválida, categoria ou geometria desconhecida,
número fora da faixa), o erro diz o campo e o problema — ex.:

```
Estrutura inválida (torre-de-vigia): color: "#zzz" não é uma cor hexadecimal válida (ex.: "#b59a6a").
```

Depois rode a suíte inteira (`node --test tests/`) para
garantir que nada regrediu.

## O que NÃO precisa mexer

- **`src/ui/build.js`** — ele já lê os modos, rótulos e dicas
  do registro (via `specs.js`). A tenda prova isso: funciona
  sem nenhuma linha nova lá.
- **`src/entities/specs.js`** — os exports antigos
  (`OBJ_TYPES`, `OBJ_LABEL`, `VEHICLE_SPEC`…) são derivados
  do registro; mexer neles seria voltar às listas paralelas.
- **`src/entities/objects.js`** — a geometria genérica
  (elipse extrudada) já cobre a estrutura nova. Só mexa aqui
  se for modelar peças 3D próprias para ela.
- **`src/entities/structures/registry.js`** — só mexa se for
  mudar as regras de validação ou criar uma categoria nova.
- **`mapa3d.html`** — os botões da barra de construção são
  estáticos; o botão da estrutura nova é um acréscimo de HTML,
  fora deste guia (a estrutura já funciona pelo teclado/modo
  sem ele).

## Dúvidas comuns

**Coloquei a estrutura e ela não aparece na lista?** Confira
se o `register` entrou no `index.js` — sem ele, o arquivo
existe mas ninguém o registra. E confira o `id`: se ele
duplicar um existente, o import do índice lança erro na hora.

**Quero que ela tenha um modelo 3D próprio, não a elipse
genérica.** Isso é outro trabalho: as peças vivem em
`objectParts()` (`src/entities/objects.js`), um `if` por tipo
como os de `hutParts`/`palmParts`. A definição continua a
mesma — só o desenho muda.

**E se eu quiser uma categoria nova?** Acrescente-a em
`CATEGORIES` (`registry.js`) e decida onde ela cai em
`specs.js` (ex.: entra em `PROP_TYPES`?). É mudança de
arquitetura — converse antes de fazer.
