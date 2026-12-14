/**
 * Xandre — src/map/camera-visibility.js
 * PR 60 — marcador DOM atrás da câmera não aparece.
 *
 * Marcadores HTML do MapLibre (tokens, pins, fichinhas) são
 * posicionados por projeção de tela: um ponto ATRÁS do plano da
 * câmera projeta espelhado/gigante na frente (o token "D"
 * enorme do print do Pablo ao aproximar do chão e olhar para
 * cima). O mapa 3D recorta isso no frustum; o DOM, não.
 *
 * Aqui a conta é pura: estima onde a câmera está no chão a
 * partir de centro/zoom/pitch/bearing/altura da tela e mede a
 * profundidade do ponto no eixo para onde a câmera olha.
 * Profundidade <= limiar = atrás (ou colado no plano) = some.
 * Histerese no chamador evita piscar na borda.
 */
"use strict";

/** FOV vertical da câmera do MapLibre (graus). PR 61: constante
 * mora aqui desde que o céu (sky.js) foi removido. */
export const CAMERA_FOV_DEG = 36.87;

const rad = (d) => (d * Math.PI) / 180;

/**
 * Distância no chão (m) do centro do mapa até o ponto abaixo
 * da câmera. Focal em px = (h/2)/tan(fov/2); distância ótica ao
 * centro = focal * metros-por-pixel; projeção no chão =
 * distância * sin(pitch). Pura.
 */
export function cameraGroundOffsetMeters({ zoom, pitch, heightPx, lat }) {
  const z = Number.isFinite(Number(zoom)) ? Number(zoom) : 17;
  const p = Math.min(70, Math.max(0, Number(pitch) || 0));
  const h = Number(heightPx) > 0 ? Number(heightPx) : 800;
  return cameraDistanceMeters({ zoom: z, heightPx: h, lat }) * Math.sin(rad(p));
}

/**
 * Profundidade (m) do ponto no eixo da câmera: positivo =
 * na frente, negativo = atrás do plano da câmera. `cam`:
 * {center:[lng,lat], bearing, pitch, zoom, heightPx}. Pura.
 */
export function cameraDistanceMeters({ zoom, heightPx, lat }) {
  const z = Number.isFinite(Number(zoom)) ? Number(zoom) : 17;
  const h = Number(heightPx) > 0 ? Number(heightPx) : 800;
  const mpp = (78271.517 * Math.cos(rad(Number(lat) || 0))) / Math.pow(2, z);
  return (h / 2 / Math.tan(rad(CAMERA_FOV_DEG / 2))) * mpp;
}

export function cameraDepthMeters(lngLat, cam) {
  if (!lngLat || !cam || !cam.center) return Infinity;
  const [lng, lat] = lngLat;
  const [clng, clat] = cam.center;
  const east = (lng - clng) * 111320 * Math.cos(rad(clat));
  const north = (lat - clat) * 110540;
  const b = rad(Number(cam.bearing) || 0);
  const along = east * Math.sin(b) + north * Math.cos(b);
  // Profundidade no eixo ótico: distância ao centro + avanço
  // no chão projetado. Pitch 0 (de cima): tudo na frente.
  // Pitch alto: quem está atrás do ponto da câmera fica negativo.
  const pitch = Math.min(70, Math.max(0, Number(cam.pitch) || 0));
  return cameraDistanceMeters({ ...cam, lat: clat }) + along * Math.sin(rad(pitch));
}

/** Limiar de corte: colado no plano da câmera também some. */
export function behindCameraThreshold(cam) {
  const dist = cameraDistanceMeters({ ...(cam || {}), lat: cam && cam.center ? cam.center[1] : 0 });
  return Math.max(1, dist * 0.02);
}

/**
 * Está atrás da câmera? Com histerese: quem já está escondido
 * só volta com folga (limiar*1,5 + 2 m), para não piscar quando
 * o token está bem na borda do plano. Pura.
 */
export function isBehindCamera(lngLat, cam, wasBehind = false) {
  const depth = cameraDepthMeters(lngLat, cam);
  const t = behindCameraThreshold(cam);
  return wasBehind ? depth <= t * 1.5 + 2 : depth <= t;
}

/** Lê a câmera atual de um mapa MapLibre (ou fake com a mesma cara). */
export function cameraFromMap(m) {
  if (!m || typeof m.getCenter !== "function") return null;
  const c = m.getCenter();
  if (!c) return null;
  let heightPx = 0;
  try {
    const el = typeof m.getContainer === "function" ? m.getContainer() : null;
    heightPx = (el && (el.clientHeight || el.offsetHeight)) || 0;
    if (!heightPx && typeof m.getCanvas === "function") {
      const cv = m.getCanvas();
      heightPx = (cv && (cv.clientHeight || cv.offsetHeight)) || 0;
    }
  } catch (_) {}
  return {
    center: [c.lng, c.lat],
    bearing: typeof m.getBearing === "function" ? m.getBearing() : 0,
    pitch: typeof m.getPitch === "function" ? m.getPitch() : 0,
    zoom: typeof m.getZoom === "function" ? m.getZoom() : 17,
    heightPx: heightPx || 800,
  };
}
