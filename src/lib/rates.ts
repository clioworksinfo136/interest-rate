import type { Schema } from "../../amplify/data/resource";
import { generateClient } from "aws-amplify/data";
import { amplifyConfigured } from "../amplify";

export type SeriesId =
  | "overnight"
  | "year1"
  | "year2"
  | "year5"
  | "year10"
  | "year30"
  | "dow"
  | "nasdaq";

export type Observation = {
  date: string;
  value: number;
};

export type RateSeries = {
  id: SeriesId;
  observations: Observation[];
};

export type InterestDataset = {
  fetchedAt: string;
  series: RateSeries[];
};

export const SERIES: Array<{
  id: SeriesId;
  fredId: string;
  label: string;
  shortLabel: string;
  description: string;
  color: string;
  unit?: "percent" | "index";
}> = [
  { id: "overnight", fredId: "DFF", label: "Fed overnight rate", shortLabel: "FED OVERNIGHT", description: "Effective federal funds rate", color: "#e85d47" },
  { id: "year1", fredId: "DGS1", label: "1-year Treasury yield", shortLabel: "1 YEAR", description: "1-year maturity", color: "#d79c37" },
  { id: "year2", fredId: "DGS2", label: "2-year Treasury yield", shortLabel: "2 YEAR", description: "2-year maturity", color: "#3d9c86" },
  { id: "year5", fredId: "DGS5", label: "5-year Treasury yield", shortLabel: "5 YEAR", description: "5-year maturity", color: "#3382b8" },
  { id: "year10", fredId: "DGS10", label: "10-year Treasury yield", shortLabel: "10 YEAR", description: "10-year maturity", color: "#5d67b6" },
  { id: "year30", fredId: "DGS30", label: "30-year Treasury yield", shortLabel: "30 YEAR", description: "30-year maturity", color: "#9a63ae" },
  { id: "dow", fredId: "%5EDJI", label: "Dow Jones Industrial Average", shortLabel: "DOW JONES", description: "Dow Jones close", color: "#c07830", unit: "index" },
  { id: "nasdaq", fredId: "%5EIXIC", label: "NASDAQ Composite index", shortLabel: "NASDAQ", description: "NASDAQ Composite close", color: "#bd5367", unit: "index" },
];

const CACHE_KEY = "yield-atlas-rates-v1";
const FRED_START = "1970-01-01";
const client = amplifyConfigured ? generateClient<Schema>() : null;

export async function getInterestRates(): Promise<InterestDataset> {
  let dataset: InterestDataset;

  if (client) {
    try {
      dataset = await getBackendRates();
    } catch {
      dataset = await getFredRates();
    }
  } else {
    dataset = await getFredRates();
  }

  if (!dataset.series.some((series) => series.observations.length)) {
    throw new Error("The source returned no interest-rate observations.");
  }

  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(dataset));
  } catch {
    // A full history can exceed browser storage in privacy-restricted environments.
  }
  return dataset;
}

export function readCachedRates(): InterestDataset | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? validateDataset(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

async function getBackendRates(): Promise<InterestDataset> {
  if (!client) {
    throw new Error("Amplify is not configured.");
  }
  const response = await client.queries.getInterestRates();
  if (response.errors?.length) {
    throw new Error(response.errors[0]?.message || "The Amplify rate service failed.");
  }
  return validateDataset(response.data);
}

async function getFredRates(): Promise<InterestDataset> {
  const series = await Promise.all(
    SERIES.map(async (meta) => {
      if (meta.unit === "index") {
        const observations = await getYahooIndex(meta.id, meta.fredId);
        return { id: meta.id, observations };
      }
      const response = await fetch(
        `/fred-data/graph/fredgraph.csv?id=${meta.fredId}&cosd=${FRED_START}`,
        { cache: "no-store" }
      );
      if (!response.ok) {
        throw new Error(`${meta.label} unavailable (HTTP ${response.status}).`);
      }
      const csv = await response.text();
      return { id: meta.id, observations: parseFredCsv(csv) };
    })
  );
  return { fetchedAt: new Date().toISOString(), series };
}

async function getYahooIndex(id: SeriesId, symbol: string): Promise<Observation[]> {
  const response = await fetch(
    `/yahoo-data/v8/finance/chart/${symbol}?period1=0&period2=9999999999&interval=1d&events=history`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(`${id === "dow" ? "Dow Jones" : "NASDAQ"} history unavailable (HTTP ${response.status}).`);
  }

  const payload = (await response.json()) as {
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: { quote?: Array<{ close?: Array<number | null> }> };
      }>;
    };
  };
  const result = payload.chart?.result?.[0];
  const timestamps = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const observations = timestamps.flatMap((timestamp, index) => {
    const value = closes[index];
    return value !== null && Number.isFinite(value)
      ? [{ date: new Date(timestamp * 1000).toISOString().slice(0, 10), value }]
      : [];
  });

  if (id === "dow") {
    return mergeDowMonthlyBackfill(observations);
  }
  return observations;
}

async function mergeDowMonthlyBackfill(recent: Observation[]): Promise<Observation[]> {
  const response = await fetch(
    "/statmuse-data/money/ask/dow-jones-monthly-close-from-1970-to-2026",
    { cache: "no-store" }
  );
  if (!response.ok) return recent;
  const html = await response.text();
  const pattern =
    /&#34;y&#34;:([\d.]+),&#34;open&#34;:[\d.]+,&#34;high&#34;:[\d.]+,&#34;low&#34;:[\d.]+,&#34;close&#34;:([\d.]+),&#34;xTooltipDisplay&#34;:&#34;([^,]+ \d{4})&#34;/g;
  const historical: Observation[] = [];
  for (const match of html.matchAll(pattern)) {
    const date = parseMonthName(`${match[3]}`);
    const value = Number(match[2]);
    if (date && date < "1992-01-01" && Number.isFinite(value)) {
      historical.push({ date, value });
    }
  }
  return [...historical, ...recent].sort((a, b) => a.date.localeCompare(b.date));
}

function parseMonthName(value: string): string | null {
  const [monthName, year] = value.split(" ");
  const month = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ].indexOf(monthName);
  return month >= 0 && /^\d{4}$/.test(year)
    ? `${year}-${String(month + 1).padStart(2, "0")}-01`
    : null;
}

function parseFredCsv(csv: string): Observation[] {
  return csv
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const [date, rawValue] = line.split(",");
      const value = Number(rawValue);
      return date && Number.isFinite(value) && value !== 0 && date >= FRED_START
        ? [{ date, value }]
        : [];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

function validateDataset(value: unknown): InterestDataset {
  const candidate = typeof value === "string" ? JSON.parse(value) : value;
  if (!candidate || typeof candidate !== "object" || !("series" in candidate)) {
    throw new Error("The rate service returned an invalid response.");
  }

  const raw = candidate as { fetchedAt?: unknown; series?: unknown };
  if (!Array.isArray(raw.series)) {
    throw new Error("The rate service omitted the series history.");
  }
  const ids = new Set(SERIES.map((series) => series.id));
  const series = raw.series.map((item) => {
    if (!item || typeof item !== "object") {
      throw new Error("The rate service returned an invalid series.");
    }
    const rawSeries = item as { id?: unknown; observations?: unknown };
    if (typeof rawSeries.id !== "string" || !ids.has(rawSeries.id as SeriesId) || !Array.isArray(rawSeries.observations)) {
      throw new Error("The rate service returned an invalid series.");
    }
    return {
      id: rawSeries.id as SeriesId,
      observations: rawSeries.observations.filter(isObservation),
    };
  });

  return {
    fetchedAt: typeof raw.fetchedAt === "string" ? raw.fetchedAt : new Date().toISOString(),
    series,
  };
}

function isObservation(value: unknown): value is Observation {
  if (!value || typeof value !== "object") return false;
  const item = value as { date?: unknown; value?: unknown };
  return (
    typeof item.date === "string" &&
    typeof item.value === "number" &&
    Number.isFinite(item.value) &&
    item.value !== 0
  );
}
