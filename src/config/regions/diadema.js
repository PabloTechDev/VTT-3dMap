/**
 * Xandre — src/config/regions/diadema.js
 * PR 1 (Config + Geo + Estado + Store)
 *
 * Região de Diadema / Parque Estadual das Fontes do Ipiranga (SP).
 * Todos os valores abaixo foram copiados VERBATIM da seção 1 de `mapa3d.js`
 * (e do PROJETO_JOJO_VTT.md §§2 e 16): origem, PLAY_AREA (22 pontos,
 * na ordem original), OLD_GRID, INITIAL_VIEW e DEFAULT_PINS (6 pins,
 * coordenadas e descrições exatas).
 *
 * Nada aqui executa lógica: é só dado. A lógica que usa esses dados
 * vive em `src/core/geo.js` (que recebe a região como argumento).
 */

"use strict";

import {
  CELL_METERS,
  GRID_COLS,
  GRID_ROWS,
  WEST,
  SOUTH,
} from "../constants.js";

// Área útil recortada conforme a sessão: preserva Jardim Botânico, Zoo e o
// eixo até a Residência. A câmera ainda pode ultrapassar levemente o
// contorno por causa do maxBounds com margem.
export const PLAY_AREA = [
  [-46.6342, -23.6388],
  [-46.628, -23.6361],
  [-46.619, -23.6358],
  [-46.616, -23.6372],
  [-46.6142, -23.643],
  [-46.6148, -23.6489],
  [-46.6134, -23.6541],
  [-46.607, -23.658],
  // Abertura a leste/sudeste (Taboão): borda nova acompanhando o seu desenho no print
  [-46.6044, -23.6583],
  [-46.6015, -23.6598],
  [-46.5985, -23.6635],
  [-46.596, -23.668],
  [-46.595, -23.6735],
  [-46.5985, -23.6778],
  [-46.605, -23.6783],
  [-46.6118, -23.6783],
  [-46.6165, -23.6778],
  [-46.6235, -23.6782],
  [-46.6305, -23.6765],
  [-46.6318, -23.6695],
  [-46.6338, -23.666],
  [-46.6345, -23.6595],
  [-46.6342, -23.6388],
];

// Grid antigo (50 m), usado só para migrar saves da versão anterior.
export const OLD_GRID = {
  west: -46.638,
  south: -23.686,
  east: -46.602,
  north: -23.635,
  cols: 73,
  rows: 113,
};

export const INITIAL_VIEW = {
  center: [-46.62, -23.6575],
  zoom: 14.6,
  pitch: 55,
  bearing: -15,
};

export const DEFAULT_PINS = [
  {
    id: "pin-sesi426",
    name: "SESI 426",
    icon: "school",
    color: "#d9ab3a",
    coords: [-46.6295, -23.6462],
    desc: "Escola do grupo (versão da campanha).",
    gmOnly: false,
  },
  {
    id: "pin-botanico",
    name: "Jardim Botânico",
    icon: "tree",
    color: "#4fae7f",
    coords: [-46.6258, -23.6398],
    desc: "Mata fechada, estufas e trilhas.",
    gmOnly: false,
  },
  {
    id: "pin-zoo",
    name: "Zoo São Paulo",
    icon: "paw",
    color: "#d9ab3a",
    coords: [-46.6205, -23.6508],
    desc: "Alamedas, lagos e recintos na floresta.",
    gmOnly: false,
  },
  {
    id: "pin-simba",
    name: "Simba Safári",
    icon: "paw",
    color: "#d9ab3a",
    coords: [-46.6155, -23.6565],
    desc: "Estrada de mata densa e emboscadas.",
    gmOnly: false,
  },
  {
    id: "pin-ceu",
    name: "CEU Caminho do Mar",
    icon: "school",
    color: "#d9ab3a",
    coords: [-46.6238, -23.671],
    desc: "Borda sul do parque, divisa urbana.",
    gmOnly: false,
  },
  {
    id: "pin-residencia",
    name: "Residência",
    icon: "home",
    color: "#8f63d9",
    coords: [-46.6142, -23.6698],
    desc: "Casa do grupo, perto das Lojas Beto (Av. Prestes Maia, Taboão).",
    gmOnly: false,
  },
];

/**
 * A região, como um único objeto. É isto que `createGeo()` e
 * `createState()` recebem. Nenhum outro módulo precisa conhecer
 * WEST / SOUTH / PLAY_AREA diretamente.
 */
export const DIADEMA = {
  id: "diadema",
  name: "Fontes do Ipiranga / Diadema",
  cellMeters: CELL_METERS,
  cols: GRID_COLS,
  rows: GRID_ROWS,
  west: WEST,
  south: SOUTH,
  playArea: PLAY_AREA,
  oldGrid: OLD_GRID,
  initialView: INITIAL_VIEW,
  defaultPins: DEFAULT_PINS,
};

export default DIADEMA;
