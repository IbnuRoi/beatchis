import { Navigation, Pause, Play } from 'lucide-react';
import type { ActiveTripState } from '../types/models';
import { formatDuration, formatIDR, formatNumber } from '../utils/calculations';

interface LiveTripBannerProps {
  activeTrip: ActiveTripState;
  elapsedSec: number;
  estCost: number;
  onOpenTripTab: () => void;
  onTogglePause: () => void;
}

export function LiveTripBanner({
  activeTrip,
  elapsedSec,
  estCost,
  onOpenTripTab,
  onTogglePause,
}: LiveTripBannerProps) {
  const isRecording = activeTrip.status === 'recording';

  return (
    <div className="sticky top-[calc(env(safe-area-inset-top,0px)+8px)] z-20 px-3.5 sm:px-5 mb-3">
      <div
        className="max-w-xl md:max-w-3xl lg:max-w-5xl mx-auto rounded-3xl sm:rounded-full px-3.5 py-2 shadow-lg flex items-center justify-between gap-2 text-white backdrop-blur-xl"
        style={{
          backgroundColor: 'rgba(19, 26, 43, 0.92)',
          border: '1px solid rgba(129, 140, 248, 0.28)',
        }}
      >
        <button
          type="button"
          onClick={onOpenTripTab}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
        >
          <span
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
              isRecording ? 'animate-pulse' : ''
            }`}
            style={{
              backgroundColor: isRecording ? '#30D158' : '#FF9F0A',
              color: '#000000',
            }}
          >
            <Navigation size={14} strokeWidth={2.5} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-white/70 truncate">
              {isRecording ? 'Trip GPS Aktif' : 'Trip Dijeda'} • {activeTrip.title}
            </div>
            <div className="text-[12px] sm:text-[13px] font-semibold tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>{formatNumber(activeTrip.distanceKm, 2)} km</span>
              <span className="text-white/40">•</span>
              <span>{formatDuration(elapsedSec)}</span>
              <span className="text-white/40">•</span>
              <span style={{ color: '#30D158' }}>{formatIDR(estCost)}</span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onTogglePause}
          aria-label={isRecording ? 'Jeda trip' : 'Lanjutkan trip'}
          className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-white/15 active:opacity-70"
        >
          {isRecording ? <Pause size={14} /> : <Play size={14} />}
        </button>
      </div>
    </div>
  );
}
