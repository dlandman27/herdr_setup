// The "Weather" background (Settings → Background → Living): its colour follows the weather where
// Dylan is and the time of day there (weather-sky.js does the colour). The place is a city typed once
// in Settings, geocoded by Open-Meteo; the weather comes from Open-Meteo too (no key). Both are shared
// (persisted), so every copy of the mod draws the same sky from one fetch:
//   "pipeline.weatherPlace" = { name, lat, lon, country, us }
//   "pipeline.weatherNow"   = { code, cloud, temp, unit, sunrise: [ms], sunset: [ms], fetchedAt, place }
// The main copy refreshes it at most every 30 minutes; a failed fetch keeps the last one (none at all:
// time of day only, as if clear).

import { div, svg } from "gpui-kit";
import { h_flex, Input, InputState } from "gpui-base";
import { shared, setShared, props } from "herdr";
import { O, T, R, isLight } from "./look.js";
import { sky, describe, fromForecast, luminance, category } from "./weather-sky.js";

const EVERY = 30 * 60000;
const place = () => shared("pipeline.weatherPlace") ?? null;
const latest = () => shared("pipeline.weatherNow") ?? null;
const mode = (m) => m ?? (isLight() ? "light" : "dark");

// The sky right now for a mode ("light" | "dark"; the one showing when left out).
export function weatherSky(m) {
  const w = latest(), p = place();
  // Weather for another place than the one picked is stale: time of day only until the new one lands.
  return sky(w && p && w.place === p.name ? w : null, mode(m));
}
export const weatherHex = (m) => weatherSky(m).hex;
export const weatherTint = () => weatherSky().tint;
export const weatherIsLight = (m) => luminance(weatherHex(m)) > 0.4;

const getJson = async (url) => {
  const res = await fetch(url);
  if (res.ok === false) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

export const weatherMethods = {
  // From the constructor (every copy that can show Settings): the city box; the main copy also keeps
  // the weather fresh.
  weatherInit(cx) {
    this.weatherBox = InputState.new({ placeholder: "Your city, e.g. Amsterdam" });
    const p = place();
    if (p?.name) try { this.weatherBox.set_value(p.name); } catch {}
    this.weatherBox.on("submit", (_e, cx) => this.weatherSetPlace(this.weatherBox.value().trim(), cx));
    if (props()?.part && props().part !== "main") return;
    this.weatherRefresh(cx);
    // Every 5 minutes: redraw (the sky moves with the hours) and fetch if the last one is 30 minutes old.
    this.weatherT = cx.timer.every(5 * 60000, (cx) => { this.weatherRefresh(cx); cx.notify(); });
  },

  weatherRefresh(cx, force = false) {
    const p = place(), w = latest();
    if (!p || this.weatherBusy) return;
    if (!force && w && w.place === p.name && Date.now() - (w.fetchedAt ?? 0) < EVERY) return;
    if (!force && Date.now() - (this.weatherTried ?? 0) < 5 * 60000) return; // after a failure, wait a bit
    this.weatherTried = Date.now();
    this.weatherBusy = true;
    cx.spawn(async (cx) => {
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}`
          + "&current=weather_code,is_day,cloud_cover,temperature_2m&daily=sunrise,sunset&timezone=auto&forecast_days=2"
          + (p.us ? "&temperature_unit=fahrenheit" : "");
        const now = fromForecast(await getJson(url));
        if (now) { setShared("pipeline.weatherNow", { ...now, unit: p.us ? "F" : "C", place: p.name }); this.weatherErr = null; }
        else this.weatherErr = "No weather in the reply";
      } catch (e) { this.weatherErr = `Couldn't get the weather (${String(e?.message ?? e)})`; }
      this.weatherBusy = false;
      cx.notify();
    });
  },

  // A city typed in Settings: find it, keep it, fetch its weather.
  weatherSetPlace(name, cx) {
    if (!name || this.weatherLooking) return;
    this.weatherLooking = true;
    this.weatherErr = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const j = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1`);
        const r = j?.results?.[0];
        if (!r) this.weatherErr = `Couldn't find “${name}”`;
        else {
          const p = { name: r.name, region: r.admin1 ?? null, country: r.country ?? null, lat: r.latitude, lon: r.longitude, us: r.country_code === "US" };
          setShared("pipeline.weatherPlace", p);
          try { this.weatherBox.set_value(p.name); } catch {}
          this.weatherLooking = false;
          this.weatherRefresh(cx, true);
        }
      } catch (e) { this.weatherErr = `Couldn't look that up (${String(e?.message ?? e)})`; }
      this.weatherLooking = false;
      cx.notify();
    });
  },

  // Settings' "Weather" row (shown while either mode's background is Weather): the city box, then
  // where and what it is, e.g. "Amsterdam · Light rain · 14°".
  // The top bar's weather: an icon for the sky now (a moon at night) and the temperature; where and
  // what on hover; a click opens Settings. Nothing until a city is set.
  weatherChip() {
    const p = place(), w = latest();
    if (!p || !w || w.place !== p.name) return null;
    const now = Date.now(), day = (w.sunrise ?? []).some((r, i) => r <= now && now < (w.sunset ?? [])[i]);
    const cat = category(w.code);
    const icon = !day && (cat === "clear" || cat === "partly") ? "moon" : { clear: "sun", partly: "cloud", cloudy: "cloud", fog: "fog", rain: "rain", snow: "snow", storm: "storm" }[cat] ?? "cloud";
    const temp = w.temp != null ? `${Math.round(w.temp)}°` : "";
    return h_flex().id("top-weather").h(28).px(8).gap(6).flex_none().items_center().rounded(R.md).cursor_pointer()
      .hover((st) => st.bg(O.fg + "12")).tooltip(`${p.name} · ${describe(w.code)}${temp ? ` · ${temp}${w.unit === "F" ? "F" : "C"}` : ""}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { setShared("pipeline.goScope", { scope: "settings", page: "settings", at: Date.now() }); cx.notify(); })
      .child(svg(`mods/pipeline-board/icons/${icon}.svg`).size(15).text_color(O.fg + "b3"))
      .when(Boolean(temp), (el) => el.child(div().text_size(T.sm).text_color(O.fg + "b3").child(temp)));
  },

  weatherRow(labelW = 90) {
    const p = place(), w = latest();
    const fresh = w && p && w.place === p.name;
    const status = this.weatherLooking ? "Looking it up…"
      : this.weatherErr ? this.weatherErr
      : !p ? "Type your city and press Enter"
      : fresh ? [p.name, describe(w.code), w.temp != null ? `${Math.round(w.temp)}°${w.unit === "F" ? "F" : ""}` : null].filter(Boolean).join(" · ")
      : `${p.name} · fetching the weather…`;
    const box = h_flex().id("weather-city").w(220).flex_none().h(32).px(10).items_center().rounded(R.md)
      .bg(O.fg + "0a").border(1).border_color(O.border)
      .child(this.weatherBox ? Input.new(this.weatherBox).w_full().text_size(T.sm) : div());
    return h_flex().gap(12).items_center()
      .child(div().w(labelW).flex_none().text_size(T.sm).text_color(O.mutedFg).child("Weather"))
      .child(box)
      .child(h_flex().min_w(0).gap(8).items_center()
        .child(div().size(10).flex_none().rounded_full().bg(weatherTint()))
        .child(div().min_w(0).truncate().text_size(T.sm).text_color(this.weatherErr ? O.failed : O.mutedFg).child(status)));
  },
};
