import { useId, useMemo, useState } from 'react';
import { Activity, Gauge, Mountain } from 'lucide-react';
import type { TripTelemetryPoint } from '../types/models';
import {
  computeSpeedProfile,
  formatDurationHuman,
  formatNumber,
} from '../utils/calculations';

interface TripTelemetryChartsProps {
  telemetry?: TripTelemetryPoint[];
}

export function TripTelemetryCharts({ telemetry }: TripTelemetryChartsProps) {
  const hasTelemetry = Array.isArray(telemetry) && telemetry.length >= 2;

  const profile = useMemo(
    () => (hasTelemetry ? computeSpeedProfile(telemetry) : null),
    [hasTelemetry, telemetry]
  );

  const speedByDist = useMemo(
    () =>
      hasTelemetry
        ? telemetry.map((pt) => ({ x: pt[1], y: pt[2] }))
        : [],
    [hasTelemetry, telemetry]
  );

  const speedByTime = useMemo(
    () =>
      hasTelemetry
        ? telemetry.map((pt) => ({ x: Number((pt[0] / 60).toFixed(2)), y: pt[2] }))
        : [],
    [hasTelemetry, telemetry]
  );

  const altitudeByDist = useMemo(
    () =>
      hasTelemetry
        ? telemetry
            .filter((pt): pt is [number, number, number, number] => pt[3] !== null)
            .map((pt) => ({ x: pt[1], y: pt[3] }))
        : [],
    [hasTelemetry, telemetry]
  );

  if (!hasTelemetry || !profile) {
    return (
      <section className="ios-card p-4 text-center space-y-1">
        <div className="text-[13px] font-semibold">Profil & Grafik Kecepatan</div>
        <p className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
          Rekam trip GPS baru untuk melihat grafik kecepatan, profil zona berkendara, dan ketinggian.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Speed Profile Card (Matching reference screenshot 2) */}
      <section className="ios-card p-4 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-bold">Profil Kecepatan</h2>
          <span className="text-[11px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
            4 Zona Berkendara
          </span>
        </div>

        {/* Multi-segment proportional horizontal bar */}
        <div
          className="h-3 rounded-full overflow-hidden flex gap-0.5"
          style={{ backgroundColor: 'var(--ios-fill)' }}
          role="img"
          aria-label="Proporsi waktu berkendara per zona kecepatan"
        >
          {profile.zones.map((z) =>
            z.pct > 0 ? (
              <div
                key={z.id}
                style={{
                  width: `${Math.max(2, z.pct)}%`,
                  backgroundColor: z.color,
                }}
                title={`${z.label}: ${Math.round(z.pct)}%`}
              />
            ) : null
          )}
        </div>

        <div className="space-y-3 pt-0.5">
          {profile.zones.map((z) => (
            <div key={z.id} className="flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: z.color }}
                />
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold leading-tight">
                    {z.label}
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--ios-secondary)' }}>
                    {z.id === 'stopped' ? (
                      <span className="inline-flex items-center gap-1">
                        <span>● {profile.stoppedCount}x berhenti</span>
                      </span>
                    ) : (
                      z.rangeLabel
                    )}
                  </div>
                </div>
              </div>

              <div className="text-[13px] font-semibold tabular-nums shrink-0 text-right">
                {z.id === 'stopped'
                  ? formatDurationHuman(z.durationSec)
                  : `${formatDurationHuman(z.durationSec)} • ${formatNumber(z.distanceKm, 1)} km`}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Chart 1: Speed vs Distance */}
        <TelemetryAreaChart
          title="Kecepatan (per Jarak)"
          icon={<Gauge size={16} style={{ color: 'var(--ios-blue)' }} />}
          points={speedByDist}
          xUnit="km"
          yUnit="km/j"
          strokeColor="#6366f1"
          minYCeiling={100}
        />

        {/* Chart 2: Speed over Time */}
        <TelemetryAreaChart
          title="Kecepatan Seiring Waktu"
          icon={<Activity size={16} style={{ color: '#3b82f6' }} />}
          points={speedByTime}
          xUnit="mnt"
          yUnit="km/j"
          strokeColor="#3b82f6"
          minYCeiling={100}
        />

        {/* Chart 3: Altitude vs Distance */}
        {altitudeByDist.length >= 2 && (
          <div className="md:col-span-2">
            <TelemetryAreaChart
              title="Ketinggian (Altitude)"
              icon={<Mountain size={16} style={{ color: 'var(--ios-teal)' }} />}
              points={altitudeByDist}
              xUnit="km"
              yUnit="m"
              strokeColor="#0d9488"
              minYCeiling={60}
            />
          </div>
        )}
      </div>
    </div>
  );
}

interface TelemetryAreaChartProps {
  title: string;
  icon: React.ReactNode;
  points: { x: number; y: number }[];
  xUnit: string;
  yUnit: string;
  strokeColor: string;
  minYCeiling: number;
}

function TelemetryAreaChart({
  title,
  icon,
  points,
  xUnit,
  yUnit,
  strokeColor,
  minYCeiling,
}: TelemetryAreaChartProps) {
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 330;
  const height = 148;
  const padL = 8;
  const padR = 34;
  const padT = 12;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxX = Math.max(0.1, points[points.length - 1]?.x ?? 1);
  const rawMaxY = Math.max(...points.map((p) => p.y), 1);
  const stepY = rawMaxY <= 60 ? 20 : rawMaxY <= 120 ? 25 : 40;
  const maxY = Math.max(minYCeiling, Math.ceil(rawMaxY / stepY) * stepY);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(r * maxY));
  const xTicks = [0, 0.33, 0.66, 1].map((r) =>
    maxX >= 10 ? Math.round(r * maxX) : Number((r * maxX).toFixed(1))
  );

  const coords = points.map((p) => ({
    cx: padL + (p.x / maxX) * plotW,
    cy: padT + plotH - (Math.min(maxY, Math.max(0, p.y)) / maxY) * plotH,
    raw: p,
  }));

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.cx.toFixed(1)} ${c.cy.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].cx.toFixed(1)} ${(
    padT + plotH
  ).toFixed(1)} L ${coords[0].cx.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const inspected = hoverIdx !== null ? coords[hoverIdx] : null;

  const handlePointer = (clientX: number, rect: DOMRect) => {
    const relX = ((clientX - rect.left) / rect.width) * width;
    const clamped = Math.min(padL + plotW, Math.max(padL, relX));
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const d = Math.abs(coords[i].cx - clamped);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    setHoverIdx(bestIdx);
  };

  return (
    <section className="ios-card p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[15px] font-bold">
          {icon}
          <span>{title}</span>
        </div>
        {inspected ? (
          <span
            className="text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums"
            style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
          >
            {formatNumber(inspected.raw.x, 1)} {xUnit} • {Math.round(inspected.raw.y)} {yUnit}
          </span>
        ) : (
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
            Maks {Math.round(rawMaxY)} {yUnit}
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-36 touch-pan-y select-none"
        role="img"
        aria-label={title}
        onPointerMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerDown={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal dashed grid & Y labels */}
        {yTicks.map((val) => {
          const y = padT + plotH - (val / maxY) * plotH;
          return (
            <g key={val}>
              <line
                x1={padL}
                y1={y}
                x2={padL + plotW}
                y2={y}
                stroke="var(--ios-separator)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={padL + plotW + 6}
                y={y + 3.5}
                fontSize="9.5"
                fill="var(--ios-secondary)"
                className="tabular-nums"
              >
                {val}
              </text>
            </g>
          );
        })}

        {/* Vertical grid & X labels */}
        {xTicks.map((val, i) => {
          const x = padL + (val / maxX) * plotW;
          return (
            <g key={`${val}-${i}`}>
              <line
                x1={x}
                y1={padT}
                x2={x}
                y2={padT + plotH}
                stroke="var(--ios-separator)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={x}
                y={height - 5}
                textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
                fontSize="9.5"
                fill="var(--ios-secondary)"
                className="tabular-nums"
              >
                {val} {i === xTicks.length - 1 ? xUnit : ''}
              </text>
            </g>
          );
        })}

        {/* Area & Line */}
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Inspected point crosshair */}
        {inspected && (
          <g>
            <line
              x1={inspected.cx}
              y1={padT}
              x2={inspected.cx}
              y2={padT + plotH}
              stroke={strokeColor}
              strokeOpacity="0.5"
              strokeWidth="1"
            />
            <circle
              cx={inspected.cx}
              cy={inspected.cy}
              r="4.5"
              fill={strokeColor}
              stroke="var(--ios-card)"
              strokeWidth="2"
            />
          </g>
        )}
      </svg>
    </section>
  );
}
