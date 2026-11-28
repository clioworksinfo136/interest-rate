type SeriesId =
  | "overnight"
  | "year1"
  | "year2"
  | "year5"
  | "year10"
  | "year30"
  | "dow"
  | "nasdaq";

const SERIES: Array<{ id: SeriesId; fredId: string }> = [
  { id: "overnight", fredId: "DFF" },
  { id: "year1", fredId: "DGS1" },
  { id: "year2", fredId: "DGS2" },
  { id: "year5", fredId: "DGS5" },
  { id: "year10", fredId: "DGS10" },
  { id: "year30", fredId: "DGS30" },
];

export async function handler() {
  const series = await Promise.all(
    [
      ...SERIES.map(async ({ id, fredId }) => {
      const observations = await fetchFredSeries(fredId);
      return { id, observations };
      }),
      fetchYahooSeries("dow", "%5EDJI"),
      fetchYahooSeries("nasdaq", "%5EIXIC"),
    ]
  );
  return { fetchedAt: new Date().toISOString(), series };
}

async function fetchYahooSeries(id: "dow" | "nasdaq", symbol: string) {
  const response = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?period1=0&period2=9999999999&interval=1d&events=history`,
    { cache: "no-store" }
  );
  if (!response.ok) throw new Error(`Index request for ${id} failed with HTTP ${response.status}.`);
  const payload = await response.json() as {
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
    return { id, observations: await mergeDowMonthlyBackfill(observations) };
  }
  return { id, observations };
}

async function mergeDowMonthlyBackfill(recent: Array<{ date: string; value: number }>) {
  const response = await fetch(
    "https://www.statmuse.com/money/ask/dow-jones-monthly-close-from-1970-to-2026",
    { cache: "no-store" }
  );
  if (!response.ok) return recent;
  const html = await response.text();
  const pattern =
    /&#34;y&#34;:([\d.]+),&#34;open&#34;:[\d.]+,&#34;high&#34;:[\d.]+,&#34;low&#34;:[\d.]+,&#34;close&#34;:([\d.]+),&#34;xTooltipDisplay&#34;:&#34;([^,]+ \d{4})&#34;/g;
  const historical: Array<{ date: string; value: number }> = [];
  for (const match of html.matchAll(pattern)) {
    const date = parseMonthName(match[3]);
    const value = Number(match[2]);
    if (date && date < "1992-01-01" && Number.isFinite(value)) historical.push({ date, value });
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

async function fetchFredSeries(fredId: string) {
  const response = await fetch(
    `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${fredId}&cosd=1970-01-01`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(`FRED request for ${fredId} failed with HTTP ${response.status}.`);
  }

  return (await response.text())
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const [date, rawValue] = line.split(",");
      const value = Number(rawValue);
      return date && rawValue !== "." && Number.isFinite(value) && value !== 0
        ? [{ date, value }]
        : [];
    });
}
