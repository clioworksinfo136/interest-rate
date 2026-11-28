import { useCallback, useEffect, useMemo, useState } from "react";
import { RateChart } from "./components/RateChart";
import { SERIES, getInterestRates, readCachedRates } from "./lib/rates";
import type { InterestDataset, SeriesId } from "./lib/rates";
import "./App.css";

const DEFAULT_SELECTION: SeriesId[] = ["year2", "year10", "year30", "dow", "nasdaq"];

function App() {
  const [dataset, setDataset] = useState<InterestDataset | null>(() => readCachedRates());
  const [selected, setSelected] = useState<SeriesId[]>(DEFAULT_SELECTION);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const refreshRates = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const next = await getInterestRates();
      setDataset(next);
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : "Interest-rate data could not be loaded."
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!dataset || dataset.series.length < SERIES.length) {
      void refreshRates();
    }
  }, [dataset, refreshRates]);

  const seriesById = useMemo(
    () => new Map(dataset?.series.map((series) => [series.id, series]) ?? []),
    [dataset]
  );

  const toggleSeries = (id: SeriesId) => {
    setSelected((current) => {
      if (current.includes(id)) {
        return current.length === 1 ? current : current.filter((item) => item !== id);
      }
      return [...current, id];
    });
  };

  const latestDate = dataset
    ? dataset.series.reduce<string | null>((latest, series) => {
        const date = series.observations[series.observations.length - 1]?.date;
        return date && (!latest || date > latest) ? date : latest;
      }, null)
    : null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Yield Atlas home">
          <svg viewBox="0 0 40 40" aria-hidden="true">
            <path d="M6 29.5 15.5 20l6.5 5 12-14" />
            <path d="M27.5 11H34v6.5" />
            <circle cx="6" cy="29.5" r="2.2" />
            <circle cx="15.5" cy="20" r="2.2" />
            <circle cx="22" cy="25" r="2.2" />
          </svg>
          <span>
            <strong>YIELD ATLAS</strong>
            <small>U.S. INTEREST RATES</small>
          </span>
        </a>
        <div className="header-actions">
          <span className={`connection-status ${isLoading ? "is-loading" : ""}`}>
            <span aria-hidden="true" />
            {isLoading ? "Syncing with FRED" : latestDate ? "Data connected" : "Ready to connect"}
          </span>
          <button className="fetch-button" onClick={() => void refreshRates()} disabled={isLoading}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M15.7 7.2A6.2 6.2 0 1 0 16 11" />
              <path d="M15.8 3.7v4.1h-4.1" />
            </svg>
            {isLoading ? "Fetching rates…" : "Fetch latest"}
          </button>
        </div>
      </header>

      <main>
        <section className="intro">
          <div>
            <p className="eyebrow">DAILY MARKET HISTORY · 1970—TODAY</p>
            <h1>The shape of <em>money.</em></h1>
            <p className="intro-copy">
              Trace more than five decades of U.S. rates. Compare maturities, expose cycles,
              and zoom from the full era to a single market move.
            </p>
          </div>
          <div className="source-stamp">
            <span className="stamp-line" />
            <div>
              <small>PRIMARY SOURCE</small>
              <strong>Federal Reserve</strong>
              <span>Economic Data (FRED)</span>
            </div>
          </div>
        </section>

        {error && (
          <div className="error-banner" role="alert">
            <strong>Refresh interrupted.</strong> {error}
          </div>
        )}

        <section className="rate-picker" aria-label="Select interest rates to chart">
          {SERIES.map((meta) => {
            const series = seriesById.get(meta.id);
            const latest = series?.observations[series.observations.length - 1];
            const previous = series?.observations[series.observations.length - 2];
            const change = latest && previous ? latest.value - previous.value : null;
            const active = selected.includes(meta.id);

            return (
              <button
                key={meta.id}
                className={`rate-card ${active ? "is-active" : ""}`}
                style={{ "--series-color": meta.color } as React.CSSProperties}
                onClick={() => toggleSeries(meta.id)}
                aria-pressed={active}
              >
                <span className="rate-card-top">
                  <span className="series-dot" />
                  <span className="rate-label">{meta.shortLabel}</span>
                  <svg className="check" viewBox="0 0 20 20" aria-hidden="true">
                    <path d="m5 10 3.2 3.2L15 6.5" />
                  </svg>
                </span>
                <span className="rate-value">
                  {latest
                    ? meta.unit === "index"
                      ? latest.value.toLocaleString("en-US", { maximumFractionDigits: 0 })
                      : latest.value.toFixed(2)
                    : "—"}
                  <small>{meta.unit === "index" ? "" : "%"}</small>
                </span>
                <span className={`rate-change ${change && change < 0 ? "is-down" : ""}`}>
                  {change !== null
                    ? `${change > 0 ? "+" : ""}${change.toFixed(2)} last obs.`
                    : meta.description}
                </span>
              </button>
            );
          })}
        </section>

        <section className="chart-panel">
          <div className="chart-heading">
            <div>
              <p className="section-kicker">HISTORICAL TREND</p>
              <h2>Yield history</h2>
            </div>
            <div className="chart-heading-actions">
              <div className="chart-meta">
                <span>{selected.length} series selected</span>
                <span className="meta-divider" />
                <span>{latestDate ? `Through ${formatDate(latestDate)}` : "Awaiting data"}</span>
              </div>
              <button
                className="chart-fetch-button"
                onClick={() => void refreshRates()}
                disabled={isLoading}
              >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M15.7 7.2A6.2 6.2 0 1 0 16 11" />
                  <path d="M15.8 3.7v4.1h-4.1" />
                </svg>
                {isLoading ? "Fetching…" : "Fetch data"}
              </button>
            </div>
          </div>
          <RateChart dataset={dataset} selected={selected} loading={isLoading} />
        </section>

        <footer>
          <span>Daily observations as published; missing values reflect source gaps or market holidays.</span>
          <span>Data via FRED · Refreshes only when requested</span>
        </footer>
      </main>
    </div>
  );
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export default App;
