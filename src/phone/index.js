/**
 * Xandre — src/phone/index.js
 * PR 8 (Celular do jogador — seção 12c de `mapa3d.js`)
 *
 * Barrel do celular: `createPhone` (todo o estado e as funções da
 * seção 12c), as constantes `PHONE_KEY`, `RINGTONE_SRC`,
 * `PHONE_APPS`, `PHONE_CONTACTS` e os tempos originais.
 */

"use strict";

export {
  createPhone,
  PHONE_KEY,
  RINGTONE_SRC,
  PHONE_APPS,
  PHONE_CONTACTS,
  FEED_SEEDS,
  PHONE_WALLPAPERS,
  PHONE_MIN_BRIGHTNESS,
  aggregateFeed,
  sanitizePhoneSettings,
  sanitizeFeedLocal,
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
  WEATHER_CACHE_KEY,
} from "./phone.js";

export {
  OPEN_METEO_URL,
  WEATHER_REFRESH_MS,
  WEATHER_LAT,
  WEATHER_LON,
  parseOpenMeteoWeather,
  sanitizeWeatherData,
  weatherCodeInfo,
  renderClima,
} from "./extras.js";
