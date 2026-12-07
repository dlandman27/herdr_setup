// The Weather background's colour: the real weather where Dylan is (Open-Meteo's WMO code and cloud
// cover) and the time of day (sunrise and sunset there), as one hex. Pure: no Herdr, so node can test it.
// Light mode keeps it pale (it sits behind white panels); dark mode keeps it deep. Night is the navy
// family whatever the weather; around sunrise and sunset it warms. Colours mix between keyframes, so
// the sky drifts as the hours pass rather than jumping.

const MIN = 60000, DAY = 24 * 60 * MIN;

// WMO weather code → what we draw, and what Settings says.
export function category(code) {
  if (code == null) return "clear";
  if (code <= 1) return "clear";
  if (code === 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  return "cloudy";
}
const WORDS = { 0: "Clear", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Icy fog",
  51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
  61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
  71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Rain showers", 81: "Rain showers", 82: "Heavy showers",
  85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorm", 96: "Thunderstorm, hail", 99: "Thunderstorm, hail" };
export const describe = (code) => WORDS[code] ?? "Cloudy";

// Keyframes per mode: the day sky per weather, the night sky per weather (all navy), and the dusk glow.
const PAL = {
  light: {
    day: { clear: "#fbefd2", partly: "#f2eee3", cloudy: "#e5e8ec", fog: "#e8e9e6", rain: "#d9e3ec", snow: "#eaf3fa", storm: "#d8d4e4" },
    night: { clear: "#d6dcef", partly: "#d7dcea", cloudy: "#d8dce5", fog: "#dcdfe5", rain: "#d2dae7", snow: "#dde4f1", storm: "#d3d0e3" },
    dusk: "#f7d9c6",
  },
  dark: {
    day: { clear: "#4a3521", partly: "#3c3630", cloudy: "#33373d", fog: "#3a3d3f", rain: "#26313e", snow: "#3a4655", storm: "#2a2539" },
    night: { clear: "#0f1830", partly: "#12192c", cloudy: "#161c29", fog: "#1a1f29", rain: "#121b2a", snow: "#1b2438", storm: "#1a1630" },
    dusk: "#4f2a2c",
  },
};
// How much the sunrise/sunset glow shows through each weather.
const GLOW = { clear: 0.6, partly: 0.5, cloudy: 0.3, fog: 0.3, rain: 0.25, snow: 0.35, storm: 0.2 };
// A line in the weather's colour on the dark panels (selection squiggles, accents).
const TINT = { clear: "#f5b942", partly: "#e8c27a", cloudy: "#a8b3c2", fog: "#b8bfc4", rain: "#7fa7d1", snow: "#bfe0f5", storm: "#a78bfa" };

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function mix(a, b, t) {
  t = Math.max(0, Math.min(1, t));
  const x = hex(a), y = hex(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
export function luminance(h) {
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = hex(h).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const smooth = (x) => { const t = Math.max(0, Math.min(1, (x + 1) / 2)); return t * t * (3 - 2 * t); };
// The occurrence of a daily event (ms) nearest to now.
const nearest = (t, now) => t + Math.round((now - t) / DAY) * DAY;

// The sky for `now` (ms): { hex, tint, cat, day (0 night → 1 day), glow }.
// w: the latest weather ({ code, cloud, sunrise: [ms], sunset: [ms] }) or null (time of day only, clear,
// sunrise 7:00 and sunset 19:00 on this machine's clock).
export function sky(w, mode = "dark", now = Date.now()) {
  now = Math.floor(now / (5 * MIN)) * (5 * MIN); // moves in 5-minute steps
  const p = PAL[mode === "light" ? "light" : "dark"];
  const cat = category(w?.code ?? 0);
  let sr = w?.sunrise?.[0], ss = w?.sunset?.[0];
  if (sr == null || ss == null) { const d = new Date(now); d.setHours(7, 0, 0, 0); sr = d.getTime(); d.setHours(19, 0, 0, 0); ss = d.getTime(); }
  sr = nearest(sr, now); ss = nearest(ss, now);
  const W = 40 * MIN; // twilight: the change runs ~40 min either side of sunrise and sunset
  const day = Math.min(smooth((now - sr) / W), smooth((ss - now) / W));
  const bump = (dt) => Math.exp(-((dt / (55 * MIN)) ** 2));
  const glow = Math.max(bump(now - sr), bump(now - ss));
  // Clear to overcast follows the cloud cover, so it shifts gradually as clouds come and go.
  const pick = (set) => {
    if (["clear", "partly", "cloudy"].includes(cat) && typeof w?.cloud === "number") {
      const c = w.cloud / 100;
      return c < 0.5 ? mix(set.clear, set.partly, c * 2) : mix(set.partly, set.cloudy, (c - 0.5) * 2);
    }
    return set[cat];
  };
  const base = mix(pick(p.night), pick(p.day), day);
  const out = mix(base, p.dusk, glow * GLOW[cat]);
  const tint = glow > 0.5 && (cat === "clear" || cat === "partly") ? "#f08a4b" : day < 0.5 ? "#8fa3c8" : TINT[cat];
  return { hex: out, tint, cat, day, glow };
}

// Open-Meteo's forecast (timezone=auto: local times, plus the offset) → what sky() wants.
export function fromForecast(j, now = Date.now()) {
  const off = (j?.utc_offset_seconds ?? 0) * 1000;
  const at = (s) => Date.parse(`${s}:00Z`) - off;
  const cur = j?.current ?? {};
  if (cur.weather_code == null) return null;
  return { code: cur.weather_code, cloud: cur.cloud_cover, isDay: cur.is_day, temp: cur.temperature_2m,
    sunrise: (j.daily?.sunrise ?? []).map(at).filter(Number.isFinite), sunset: (j.daily?.sunset ?? []).map(at).filter(Number.isFinite), fetchedAt: now };
}
