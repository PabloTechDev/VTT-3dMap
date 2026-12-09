/**
 * Xandre — src/entities/structures/index.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Índice das estruturas: importa cada definição e a registra
 * no registro central (`registry.js`), na ordem dos 18 tipos
 * originais — a tenda entra por último, como 19ª.
 *
 * Para criar uma estrutura, crie
 * `src/entities/structures/<id>.js` exportando a definição e
 * importe-a aqui (1 linha). Nada mais precisa mudar: rótulo,
 * cor, altura, dica e modo de construção chegam sozinhos a
 * `src/entities/specs.js` e a `src/ui/build.js`. O passo a
 * passo está em `docs/COMO-CRIAR-UMA-ESTRUTURA.md`.
 */
"use strict";

import { register } from "./registry.js";
import { rect } from "./rect.js";
import { circle } from "./circle.js";
import { triangle } from "./triangle.js";
import { pole } from "./pole.js";
import { rock } from "./rock.js";
import { tree } from "./tree.js";
import { building } from "./building.js";
import { car } from "./car.js";
import { bus } from "./bus.js";
import { metro } from "./metro.js";
import { bike } from "./bike.js";
import { wall } from "./wall.js";
import { hut } from "./hut.js";
import { campfire } from "./campfire.js";
import { palm } from "./palm.js";
import { grassL } from "./grassL.js";
import { grassM } from "./grassM.js";
import { grassH } from "./grassH.js";
import { tent } from "./tent.js";

register(rect);
register(circle);
register(triangle);
register(pole);
register(rock);
register(tree);
register(building);
register(car);
register(bus);
register(metro);
register(bike);
register(wall);
register(hut);
register(campfire);
register(palm);
register(grassL);
register(grassM);
register(grassH);
register(tent);

export {
  register,
  get,
  list,
  listByCategory,
  validateStructureDef,
  createRegistry,
  CATEGORIES,
  GEOMETRIES,
  LEGACY_IDS,
} from "./registry.js";
