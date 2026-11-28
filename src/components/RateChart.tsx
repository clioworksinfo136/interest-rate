import { useMemo, useRef, useState } from "react";
import { SERIES } from "../lib/rates";
import type { InterestDataset, Observation, SeriesId } from "../lib/rates";

type Props = {
  dataset: InterestDataset | null;
  selected: SeriesId[];
  loading: boolean;
};

type TimeRange = [number, number];
type HoverState = { x: number; date: string; values: Array<{ id: SeriesId; value: number; y: number }> };
const PRESETS: Array<{ label: string; years: number | null }> = [
  { label: "6M", years: 0.5 },
  { label: "1Y", years: 1 },
  { label: "5Y", years: 5 },
  { label: "10Y", years: 10 },
  { label: "MAX", years: null },
];
const EARLY_END = Date.UTC(2009, 11, 31);

const WIDTH = 1200;
const HEIGHT = 440;
const MARGIN = { top: 24, right: 76, bottom: 44, left: 65 };
const DAY = 86_400_000;

export function RateChart({ dataset, selected, loading }: Props) {
  const [range, setRange] = useState<TimeRange | null>(null);
  const [hover, setHover] = useState<HoverState | null>(null);
  const [activePreset, setActivePreset] = useState("MAX");
  const drag = useRef<{ x: number; range: TimeRange } | null>(null);

  const allObservations = useMemo(
    () =>
      dataset?.series
        .filter((series) => selected.includes(series.id))
        .flatMap((series) => series.observations) ?? [],
    [dataset, selected]
  );
  const fullRange = useMemo((): TimeRange | null => {
    if (!allObservations.length) return null;
    return [
      Math.min(...allObservations.map((item) => time(item.date))),
      Math.max(...allObservations.map((item) => time(item.date))),
    ];
  }, [allObservations]);
  const visibleRange = range && fullRange
    ? clampRange(range, fullRange)
    : fullRange;

  const visibleSeries = useMemo(
    () =>
      dataset?.series
        .filter((series) => selected.includes(series.id))
        .map((series) => ({
          ...series,
          observations: visibleRange
            ? series.observations.filter((item) => {
                const timestamp = time(item.date);
                return timestamp >= visibleRange[0] && timestamp <= visibleRange[1];
              })
            : series.observations,
        })) ?? [],
    [dataset, selected, visibleRange]
  );
  const rateValues = visibleSeries
    .filter((series) => SERIES.find((meta) => meta.id === series.id)?.unit !== "index")
    .flatMap((series) => series.observations.map((item) => item.value));
  const indexValues = visibleSeries
    .filter((series) => SERIES.find((meta) => meta.id === series.id)?.unit === "index")
    .flatMap((series) => series.observations.map((item) => item.value));
  const values = rateValues.length ? rateValues : indexValues;
  const maxValue = values.length ? Math.max(...values) : 10;
  const yMax = Math.max(1, Math.ceil(maxValue / 2) * 2);
  const yMin = Math.min(0, Math.floor(Math.min(0, ...values) / 2) * 2);
  const indexMax = indexValues.length ? Math.ceil(Math.max(...indexValues) / 5000) * 5000 : 0;
  const indexMin = 50;
  const hasIndexes = indexMax > 0;

  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const toX = (timestamp: number) =>
    MARGIN.left + ((timestamp - (visibleRange?.[0] ?? 0)) / Math.max(DAY, (visibleRange?.[1] ?? DAY) - (visibleRange?.[0] ?? 0))) * plotWidth;
  const toY = (value: number) =>
    MARGIN.top + ((yMax - value) / Math.max(1, yMax - yMin)) * plotHeight;
  const toIndexY = (value: number) =>
    MARGIN.top +
    ((Math.log(indexMax) - Math.log(Math.max(indexMin, value))) /
      Math.max(0.001, Math.log(indexMax) - Math.log(indexMin))) *
      plotHeight;
  const getSeriesY = (id: SeriesId, value: number) =>
    SERIES.find((meta) => meta.id === id)?.unit === "index"
      ? toIndexY(value)
      : toY(value);

  const setPreset = (years: number | null, label: string) => {
    if (!fullRange) return;
    setRange(years === null ? fullRange : [Math.max(fullRange[0], fullRange[1] - years * 365.25 * DAY), fullRange[1]]);
    setActivePreset(label);
    setHover(null);
  };

  const showEarlyEra = () => {
    if (!fullRange) return;
    setRange([fullRange[0], Math.min(fullRange[1], EARLY_END)]);
    setActivePreset("EARLY");
    setHover(null);
  };

  const zoom = (factor: number) => {
    if (!visibleRange || !fullRange) return;
    const span = visibleRange[1] - visibleRange[0];
    const center = (visibleRange[0] + visibleRange[1]) / 2;
    const minimumSpan = 30 * DAY;
    setRange(clampRange([center - (span * factor) / 2, center + (span * factor) / 2], fullRange, minimumSpan));
    setActivePreset("");
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!visibleRange || !fullRange) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const svgX = ((event.clientX - bounds.left) / bounds.width) * WIDTH;
    if (svgX < MARGIN.left || svgX > WIDTH - MARGIN.right) {
      setHover(null);
      return;
    }

    if (drag.current) {
      const delta = ((svgX - drag.current.x) / plotWidth) * (drag.current.range[1] - drag.current.range[0]);
      setRange(clampRange([drag.current.range[0] - delta, drag.current.range[1] - delta], fullRange));
      setActivePreset("");
      setHover(null);
      return;
    }

    const timestamp = visibleRange[0] + ((svgX - MARGIN.left) / plotWidth) * (visibleRange[1] - visibleRange[0]);
    const nearestValues = visibleSeries.flatMap((series) => {
      const closest = findNearest(series.observations, timestamp);
      return closest ? [{ id: series.id, value: closest.value, y: getSeriesY(series.id, closest.value), date: closest.date }] : [];
    });
    if (nearestValues.length) {
      setHover({
        x: Math.max(MARGIN.left, Math.min(WIDTH - MARGIN.right, toX(timestamp))),
        date: nearestValues[0].date,
        values: nearestValues.map(({ id, value, y }) => ({ id, value, y })),
      });
    }
  };

  return (
    <div className="rate-chart">
      <div className="chart-toolbar">
        <div className="period-tabs" aria-label="Chart period">
          {PRESETS.map(({ label, years }) => (
            <button
              key={label}
              className={activePreset === label ? "is-active" : ""}
              onClick={() => setPreset(years, label)}
            >
              {label}
            </button>
          ))}
          <button
            className={activePreset === "EARLY" ? "is-active" : ""}
            onClick={showEarlyEra}
          >
            Early era
          </button>
        </div>
        <div className="zoom-tools" aria-label="Chart zoom controls">
          <span>DRAG TO PAN</span>
          <button onClick={() => zoom(0.5)} aria-label="Zoom in">
            <svg viewBox="0 0 20 20"><path d="M10 5v10M5 10h10" /></svg>
          </button>
          <button onClick={() => zoom(2)} aria-label="Zoom out">
            <svg viewBox="0 0 20 20"><path d="M5 10h10" /></svg>
          </button>
          <button className="reset-button" onClick={() => setPreset(null, "MAX")}>Reset</button>
        </div>
      </div>

      <div className={`chart-stage ${loading ? "is-loading" : ""}`}>
        {!dataset && (
          <div className="chart-empty">
            <span className="loader" />
            <strong>Loading fifty-six years of rates</strong>
            <span>Pulling daily observations from FRED…</span>
          </div>
        )}
        {dataset && visibleRange && (
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="img"
            aria-label="Interactive historical U.S. interest-rate line chart"
            onPointerMove={handlePointerMove}
            onPointerLeave={() => { if (!drag.current) setHover(null); }}
            onPointerDown={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              drag.current = {
                x: ((event.clientX - bounds.left) / bounds.width) * WIDTH,
                range: visibleRange,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerUp={(event) => {
              drag.current = null;
              event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onWheel={(event) => {
              event.preventDefault();
              zoom(event.deltaY > 0 ? 1.22 : 0.82);
            }}
          >
            <defs>
              <clipPath id="plot-clip">
                <rect x={MARGIN.left} y={MARGIN.top} width={plotWidth} height={plotHeight} />
              </clipPath>
              <linearGradient id="plot-fade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
            </defs>

            <rect className="plot-background" x={MARGIN.left} y={MARGIN.top} width={plotWidth} height={plotHeight} />
            {makeYTicks(yMin, yMax).map((tick) => (
              <g key={tick}>
                <line className="grid-line" x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={toY(tick)} y2={toY(tick)} />
                <text className="axis-label" x={MARGIN.left - 17} y={toY(tick) + 4} textAnchor="end">{tick.toFixed(0)}%</text>
              </g>
            ))}
            {hasIndexes && makeIndexTicks(indexMax).map((tick) => (
              <g key={`index-${tick}`}>
                <line className="index-grid-line" x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={toIndexY(tick)} y2={toIndexY(tick)} />
                <text className="axis-label index-axis-label" x={WIDTH - MARGIN.right + 12} y={toIndexY(tick) + 4} textAnchor="start">
                  {formatIndex(tick)}
                </text>
              </g>
            ))}
            {hasIndexes && (
              <text
                className="axis-label index-scale-label"
                x={WIDTH - MARGIN.right + 12}
                y={MARGIN.top - 8}
                textAnchor="start"
              >
                INDEX · LOG
              </text>
            )}
            {makeTimeTicks(visibleRange).map((tick) => (
              <g key={tick}>
                <line className="axis-tick" x1={toX(tick)} x2={toX(tick)} y1={HEIGHT - MARGIN.bottom} y2={HEIGHT - MARGIN.bottom + 7} />
                <text className="axis-label" x={toX(tick)} y={HEIGHT - 15} textAnchor="middle">{formatAxisDate(tick, visibleRange)}</text>
              </g>
            ))}
            <line className="axis-baseline" x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={HEIGHT - MARGIN.bottom} y2={HEIGHT - MARGIN.bottom} />

            <g clipPath="url(#plot-clip)">
              {visibleSeries.map((series) => (
                <path
                  key={series.id}
                  className="series-line"
                  d={makePath(
                    sample(series.observations, 1800),
                    toX,
                    (value) => getSeriesY(series.id, value)
                  )}
                  stroke={SERIES.find((item) => item.id === series.id)?.color}
                />
              ))}
            </g>

            {hover && (
              <g className="chart-crosshair">
                <line x1={hover.x} x2={hover.x} y1={MARGIN.top} y2={HEIGHT - MARGIN.bottom} />
                {hover.values.map((item) => (
                  <circle
                    key={item.id}
                    cx={hover.x}
                    cy={item.y}
                    r="5"
                    fill={SERIES.find((series) => series.id === item.id)?.color}
                  />
                ))}
              </g>
            )}
          </svg>
        )}
        {hover && (
          <div className={`chart-tooltip ${hover.x > WIDTH * 0.7 ? "align-left" : ""}`} style={{ left: `${(hover.x / WIDTH) * 100}%` }}>
            <strong>{formatTooltipDate(hover.date)}</strong>
            {hover.values.map((item) => {
              const meta = SERIES.find((series) => series.id === item.id);
              return (
                <span key={item.id}>
                  <i style={{ background: meta?.color }} />
                  {meta?.shortLabel}
                  <b>
                    {meta?.unit === "index"
                      ? item.value.toLocaleString("en-US", { maximumFractionDigits: 2 })
                      : `${item.value.toFixed(2)}%`}
                  </b>
                </span>
              );
            })}
          </div>
        )}
      </div>

      <EarlyIndexHistory dataset={dataset} selected={selected} />

      <div className="chart-legend">
        {visibleSeries.map((series) => {
          const meta = SERIES.find((item) => item.id === series.id);
          return (
            <span key={series.id}>
              <i style={{ background: meta?.color }} />
              {meta?.label}
            </span>
          );
        })}
        <small>Scroll or use + / − to zoom · drag to pan</small>
      </div>
    </div>
  );
}

function EarlyIndexHistory({
  dataset,
  selected,
}: {
  dataset: InterestDataset | null;
  selected: SeriesId[];
}) {
  if (!dataset) return null;

  const indexSeries = dataset.series
    .filter((series) => selected.includes(series.id))
    .filter((series) => SERIES.find((meta) => meta.id === series.id)?.unit === "index")
    .map((series) => ({
      ...series,
      observations: series.observations.filter((item) => time(item.date) <= EARLY_END),
    }))
    .filter((series) => series.observations.length > 0);

  if (!indexSeries.length) return null;

  return (
    <section className="early-history" aria-label="Index history before 2010">
      <div className="early-history-heading">
        <div>
          <span>EARLY INDEX HISTORY</span>
          <strong>1971–2009</strong>
        </div>
        <small>Dedicated view of observations before 2010</small>
      </div>
      <div className="early-history-tracks">
        {indexSeries.map((series) => {
          const meta = SERIES.find((item) => item.id === series.id);
          const first = series.observations[0];
          const last = series.observations[series.observations.length - 1];
          const startTime = time(first.date);
          const endTime = time(last.date);
          const values = series.observations.map((item) => item.value);
          const min = Math.min(...values);
          const max = Math.max(...values);
          const points = sample(series.observations, 600)
            .map((item, index) => {
              const x = 4 + ((time(item.date) - startTime) / Math.max(DAY, endTime - startTime)) * 492;
              const y = 41 - ((Math.sqrt(item.value) - Math.sqrt(min)) / Math.max(1, Math.sqrt(max) - Math.sqrt(min))) * 33;
              return `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(" ");

          return (
            <div className="early-history-track" key={series.id}>
              <div className="early-history-name">
                <i style={{ background: meta?.color }} />
                <strong>{meta?.shortLabel}</strong>
                <span>{first.date.slice(0, 4)} — 2009</span>
              </div>
              <svg viewBox="0 0 500 48" role="img" aria-label={`${meta?.label} from ${first.date} through 2009`}>
                <line x1="4" x2="496" y1="42" y2="42" />
                <path d={points} stroke={meta?.color} />
              </svg>
              <div className="early-history-values">
                <span>{first.value.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>
                <strong>{last.value.toLocaleString("en-US", { maximumFractionDigits: 2 })}</strong>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function time(date: string) {
  return Date.parse(`${date}T00:00:00Z`);
}

function clampRange(range: TimeRange, full: TimeRange, minSpan = DAY): TimeRange {
  let span = Math.max(minSpan, Math.min(range[1] - range[0], full[1] - full[0]));
  if (!Number.isFinite(span)) span = full[1] - full[0];
  let start = range[0];
  let end = start + span;
  if (start < full[0]) {
    start = full[0];
    end = start + span;
  }
  if (end > full[1]) {
    end = full[1];
    start = Math.max(full[0], end - span);
  }
  return [start, end];
}

function sample(observations: Observation[], limit: number) {
  if (observations.length <= limit) return observations;
  const step = Math.ceil(observations.length / limit);
  const result = observations.filter((_, index) => index % step === 0);
  const last = observations[observations.length - 1];
  if (last && result[result.length - 1] !== last) result.push(last);
  return result;
}

function makePath(observations: Observation[], toX: (value: number) => number, toY: (value: number) => number) {
  return observations.map((item, index) => `${index ? "L" : "M"}${toX(time(item.date)).toFixed(1)},${toY(item.value).toFixed(1)}`).join(" ");
}

function findNearest(observations: Observation[], timestamp: number) {
  let low = 0;
  let high = observations.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (time(observations[mid].date) < timestamp) low = mid + 1;
    else high = mid;
  }
  const next = observations[low];
  const previous = observations[Math.max(0, low - 1)];
  return !previous || (next && Math.abs(time(next.date) - timestamp) < Math.abs(time(previous.date) - timestamp))
    ? next
    : previous;
}

function makeYTicks(min: number, max: number) {
  const step = Math.max(1, Math.ceil((max - min) / 5));
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max; value += step) ticks.push(value);
  return ticks;
}

function makeIndexTicks(max: number) {
  return [50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000]
    .filter((value) => value <= max);
}

function formatIndex(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(value % 1000 ? 1 : 0)}k` : String(value);
}

function makeTimeTicks(range: TimeRange) {
  const years = (range[1] - range[0]) / (365.25 * DAY);
  const step = years > 25 ? 10 : years > 10 ? 5 : years > 4 ? 2 : 1;
  const startYear = new Date(range[0]).getUTCFullYear();
  const endYear = new Date(range[1]).getUTCFullYear();
  const firstTickYear = Math.ceil(startYear / step) * step;
  const ticks: number[] = [];
  for (let year = firstTickYear; year <= endYear; year += step) ticks.push(Date.UTC(year, 0, 1));
  return ticks;
}

function formatAxisDate(timestamp: number, range: TimeRange) {
  const years = (range[1] - range[0]) / (365.25 * DAY);
  if (years < 1.5) return new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).format(timestamp);
  return String(new Date(timestamp).getUTCFullYear());
}

function formatTooltipDate(date: string) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}
