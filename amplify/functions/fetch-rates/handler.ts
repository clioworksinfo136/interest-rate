type SeriesId =
  | "overnight"
  | "year1"
  | "year2"
  | "year5"
  | "year10"
  | "year30"
  | "sp500";

const SERIES: Array<{ id: SeriesId; fredId: string }> = [
  { id: "overnight", fredId: "DFF" },
  { id: "year1", fredId: "DGS1" },
  { id: "year2", fredId: "DGS2" },
  { id: "year5", fredId: "DGS5" },
  { id: "year10", fredId: "DGS10" },
  { id: "year30", fredId: "DGS30" },
  { id: "sp500", fredId: "SP500" },
];

export async function handler() {
  const series = await Promise.all(
    SERIES.map(async ({ id, fredId }) => {
      const observations = await fetchFredSeries(fredId);
      return { id, observations };
    })
  );
  return { fetchedAt: new Date().toISOString(), series };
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
