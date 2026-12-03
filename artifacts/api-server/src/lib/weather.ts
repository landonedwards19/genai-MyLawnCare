/*
 * Live 7-day forecast for a ZIP code (server only, no API keys).
 *
 * ZIP -> latitude/longitude with Zippopotam (https://api.zippopotam.us/us/{zip}),
 * then the daily forecast from Open-Meteo. Results are cached per ZIP for one
 * hour, and each call times out after 5 seconds. Any failure returns null so the
 * plan is written without weather; it never blocks the plan.
 */
import type { Logger } from "pino";
import type { ForecastDay } from "@workspace/lawn-guide";

const TIMEOUT_MS = 5000;
const CACHE_MS = 60 * 60 * 1000;

export interface LiveForecast {
  days: ForecastDay[];
  /** When Open-Meteo was asked (ISO time). */
  updatedAt: string;
}

const cache = new Map<string, { at: number; forecast: LiveForecast }>();

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}`);
  return res.json();
}

async function zipToLatLon(zip: string): Promise<{ lat: number; lon: number }> {
  const data = (await getJson(`https://api.zippopotam.us/us/${zip}`)) as {
    places?: Array<{ latitude?: string; longitude?: string }>;
  };
  const place = data.places?.[0];
  const lat = Number(place?.latitude);
  const lon = Number(place?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error(`no location for ZIP ${zip}`);
  return { lat, lon };
}

async function fetchForecast(zip: string): Promise<LiveForecast> {
  const { lat, lon } = await zipToLatLon(zip);
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max",
    temperature_unit: "fahrenheit",
    precipitation_unit: "inch",
    timezone: "auto",
    forecast_days: "7",
  });
  const data = (await getJson(`https://api.open-meteo.com/v1/forecast?${params}`)) as {
    daily?: {
      time?: string[];
      temperature_2m_max?: Array<number | null>;
      temperature_2m_min?: Array<number | null>;
      precipitation_sum?: Array<number | null>;
      precipitation_probability_max?: Array<number | null>;
    };
  };
  const d = data.daily;
  if (!d?.time?.length) throw new Error("Open-Meteo returned no daily data");
  const days: ForecastDay[] = d.time.map((date, i) => ({
    date,
    high: Math.round(d.temperature_2m_max?.[i] ?? NaN),
    low: Math.round(d.temperature_2m_min?.[i] ?? NaN),
    rain: Math.round((d.precipitation_sum?.[i] ?? 0) * 100) / 100,
    rainChance: d.precipitation_probability_max?.[i] ?? null,
  }));
  if (days.some((day) => !Number.isFinite(day.high) || !Number.isFinite(day.low))) {
    throw new Error("Open-Meteo returned missing temperatures");
  }
  return { days, updatedAt: new Date().toISOString() };
}

/** The cached or fresh forecast for a ZIP, or null if it couldn't be fetched. */
export async function getForecast(zip: string, log: Logger): Promise<LiveForecast | null> {
  const hit = cache.get(zip);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.forecast;
  try {
    const forecast = await fetchForecast(zip);
    cache.set(zip, { at: Date.now(), forecast });
    log.info({ zip, days: forecast.days.length }, "weather: fetched forecast");
    return forecast;
  } catch (err) {
    log.warn({ zip, err: err instanceof Error ? err.message : String(err) }, "weather: forecast unavailable, continuing without it");
    return null;
  }
}

/**
 * Development-only test fixture from the x-weather-fixture header: "fail" means
 * the weather lookup failed; otherwise a JSON { days: [...] } forecast.
 * Returns undefined when there's no (valid) fixture.
 */
export function forecastFixture(header: string | undefined): LiveForecast | null | undefined {
  if (!header || process.env.NODE_ENV === "production") return undefined;
  if (header === "fail") return null;
  try {
    const parsed = JSON.parse(header) as { days?: ForecastDay[]; updatedAt?: string };
    if (!Array.isArray(parsed.days)) return undefined;
    return { days: parsed.days, updatedAt: parsed.updatedAt ?? new Date().toISOString() };
  } catch {
    return undefined;
  }
}
