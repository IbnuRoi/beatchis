import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Minus,
  Plus,
} from 'lucide-react';

interface ThemedDateTimeFieldProps {
  dateValue: string; // YYYY-MM-DD
  timeValue?: string; // HH:mm
  onChangeDate: (nextDate: string) => void;
  onChangeTime?: (nextTime: string) => void;
  showTime?: boolean;
  label?: string;
}

const WEEKDAYS_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseYMD(ymd: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (m) {
    return {
      year: Number(m[1]),
      month: Number(m[2]) - 1,
      day: Number(m[3]),
    };
  }
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth(),
    day: now.getDate(),
  };
}

function toYMD(year: number, month: number, day: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

function parseHM(hm?: string): { hour: number; minute: number } {
  const m = /^(\d{2}):(\d{2})/.exec(hm ?? '');
  if (m) {
    return {
      hour: Math.min(23, Math.max(0, Number(m[1]))),
      minute: Math.min(59, Math.max(0, Number(m[2]))),
    };
  }
  const now = new Date();
  return { hour: now.getHours(), minute: now.getMinutes() };
}

function formatReadableDate(ymd: string): string {
  const { year, month, day } = parseYMD(ymd);
  const d = new Date(year, month, day);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function ThemedDateTimeField({
  dateValue,
  timeValue = '08:00',
  onChangeDate,
  onChangeTime,
  showTime = true,
  label = 'Tanggal & Waktu *',
}: ThemedDateTimeFieldProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [monthMode, setMonthMode] = useState(false);

  const initialParsed = parseYMD(dateValue);
  const [viewYear, setViewYear] = useState(initialParsed.year);
  const [viewMonth, setViewMonth] = useState(initialParsed.month);
  const [draftDate, setDraftDate] = useState(dateValue);
  const [draftHour, setDraftHour] = useState(parseHM(timeValue).hour);
  const [draftMinute, setDraftMinute] = useState(parseHM(timeValue).minute);

  const todayYmd = useMemo(() => {
    const d = new Date();
    return toYMD(d.getFullYear(), d.getMonth(), d.getDate());
  }, []);

  const openModal = (focusMonthPicker = false) => {
    const parsed = parseYMD(dateValue);
    const hm = parseHM(timeValue);
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
    setDraftDate(dateValue || todayYmd);
    setDraftHour(hm.hour);
    setDraftMinute(hm.minute);
    setMonthMode(focusMonthPicker);
    setOpen(true);
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onClose = () => {
      dialog.returnValue = '';
      setOpen(false);
    };
    dialog.addEventListener('close', onClose);
    return () => dialog.removeEventListener('close', onClose);
  }, []);

  // Fallback light-dismiss for Safari without closedby="any"
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  // Build 42-cell Monday-first calendar grid
  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
    const mondayOffset = (firstDayOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: {
      ymd: string;
      day: number;
      inCurrentMonth: boolean;
      targetYear: number;
      targetMonth: number;
    }[] = [];

    for (let i = mondayOffset - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const m = viewMonth === 0 ? 11 : viewMonth - 1;
      const y = viewMonth === 0 ? viewYear - 1 : viewYear;
      cells.push({
        ymd: toYMD(y, m, d),
        day: d,
        inCurrentMonth: false,
        targetYear: y,
        targetMonth: m,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        ymd: toYMD(viewYear, viewMonth, d),
        day: d,
        inCurrentMonth: true,
        targetYear: viewYear,
        targetMonth: viewMonth,
      });
    }

    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const m = viewMonth === 11 ? 0 : viewMonth + 1;
      const y = viewMonth === 11 ? viewYear + 1 : viewYear;
      cells.push({
        ymd: toYMD(y, m, d),
        day: d,
        inCurrentMonth: false,
        targetYear: y,
        targetMonth: m,
      });
    }

    return cells;
  }, [viewYear, viewMonth]);

  const stepMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const setToNow = () => {
    const now = new Date();
    const ymd = toYMD(now.getFullYear(), now.getMonth(), now.getDate());
    const hm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    onChangeDate(ymd);
    if (showTime && onChangeTime) {
      onChangeTime(hm);
    }
    setDraftDate(ymd);
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setDraftHour(now.getHours());
    setDraftMinute(now.getMinutes());
  };

  const handleConfirm = () => {
    onChangeDate(draftDate);
    if (showTime && onChangeTime) {
      onChangeTime(`${pad2(draftHour)}:${pad2(draftMinute)}`);
    }
    setOpen(false);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
          {label}
        </span>
        <button
          type="button"
          onClick={setToNow}
          className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full active:opacity-70"
          style={{
            backgroundColor: 'var(--ios-fill)',
            color: 'var(--ios-blue)',
          }}
        >
          {showTime ? 'Sekarang' : 'Hari Ini'}
        </button>
      </div>

      <div
        className={
          showTime
            ? 'grid grid-cols-1 min-[360px]:grid-cols-[1.35fr_1fr] gap-2.5'
            : 'grid grid-cols-1'
        }
      >
        <button
          type="button"
          onClick={() => openModal(false)}
          className="ios-picker-card text-left cursor-pointer hover:border-[var(--ios-blue)] active:scale-[0.99] transition-all"
        >
          <span
            className="flex items-center gap-1.5 text-[11px] font-medium"
            style={{ color: 'var(--ios-secondary)' }}
          >
            <Calendar size={12} style={{ color: 'var(--ios-blue)' }} />
            <span>Tanggal</span>
          </span>
          <span className="font-display text-[15px] font-semibold tabular-nums truncate">
            {formatReadableDate(dateValue || todayYmd)}
          </span>
        </button>

        {showTime && (
          <button
            type="button"
            onClick={() => openModal(false)}
            className="ios-picker-card text-left cursor-pointer hover:border-[var(--ios-blue)] active:scale-[0.99] transition-all"
          >
            <span
              className="flex items-center gap-1.5 text-[11px] font-medium"
              style={{ color: 'var(--ios-secondary)' }}
            >
              <Clock size={12} style={{ color: 'var(--ios-teal)' }} />
              <span>Waktu</span>
            </span>
            <span className="font-display text-[15px] font-semibold tabular-nums">
              {timeValue || '08:00'} WIB
            </span>
          </button>
        )}
      </div>

      {/* Theme-Matched Native Top-Layer Calendar & Time Dialog */}
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="ios-calendar-dialog"
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="p-4 space-y-4">
          {/* Dialog Header */}
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ios-secondary)' }}>
                Pilih {showTime ? 'Tanggal & Waktu' : 'Tanggal'}
              </p>
              <h3 id={titleId} className="font-display text-[18px] font-bold">
                {formatReadableDate(draftDate)}
              </h3>
            </div>
            <button
              type="button"
              onClick={setToNow}
              className="px-3 py-1.5 rounded-full text-[12px] font-semibold active:opacity-75"
              style={{
                backgroundColor: 'var(--ios-fill)',
                color: 'var(--ios-blue)',
              }}
            >
              Hari Ini
            </button>
          </div>

          {/* Month Navigation Header */}
          <div
            className="flex items-center justify-between px-2 py-1.5 rounded-2xl"
            style={{ backgroundColor: 'var(--ios-fill)' }}
          >
            <button
              type="button"
              onClick={() => (monthMode ? setViewYear((y) => y - 1) : stepMonth(-1))}
              aria-label={monthMode ? 'Tahun sebelumnya' : 'Bulan sebelumnya'}
              className="w-8 h-8 rounded-xl flex items-center justify-center active:opacity-70"
              style={{ color: 'var(--ios-blue)' }}
            >
              <ChevronLeft size={18} />
            </button>

            <button
              type="button"
              onClick={() => setMonthMode((m) => !m)}
              className="font-display text-[15px] font-bold px-3 py-1 rounded-xl hover:opacity-80"
              style={{ color: 'var(--ios-label)' }}
            >
              {monthMode ? viewYear : `${MONTHS_ID[viewMonth]} ${viewYear}`}
            </button>

            <button
              type="button"
              onClick={() => (monthMode ? setViewYear((y) => y + 1) : stepMonth(1))}
              aria-label={monthMode ? 'Tahun berikutnya' : 'Bulan berikutnya'}
              className="w-8 h-8 rounded-xl flex items-center justify-center active:opacity-70"
              style={{ color: 'var(--ios-blue)' }}
            >
              <ChevronRight size={18} />
            </button>
          </div>

          {monthMode ? (
            /* Quick Month Grid */
            <div className="grid grid-cols-3 gap-2 py-1">
              {MONTHS_ID.map((name, idx) => {
                const isSelectedMonth = idx === viewMonth;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setViewMonth(idx);
                      setMonthMode(false);
                    }}
                    className={`py-2.5 rounded-xl text-[13px] font-semibold transition-all ${
                      isSelectedMonth ? 'btn-primary shadow-sm' : ''
                    }`}
                    style={
                      isSelectedMonth
                        ? undefined
                        : {
                            backgroundColor: 'var(--ios-elevated)',
                            color: 'var(--ios-label)',
                          }
                    }
                  >
                    {name.slice(0, 3)}
                  </button>
                );
              })}
            </div>
          ) : (
            /* 7-Column Calendar Grid */
            <div className="space-y-2">
              <div className="grid grid-cols-7 text-center">
                {WEEKDAYS_ID.map((w) => (
                  <span
                    key={w}
                    className="text-[11px] font-semibold py-1"
                    style={{ color: 'var(--ios-secondary)' }}
                  >
                    {w}
                  </span>
                ))}
              </div>

              <div role="grid" aria-label="Kalender" className="grid grid-cols-7 gap-1">
                {calendarCells.map((cell) => {
                  const isSelected = cell.ymd === draftDate;
                  const isToday = cell.ymd === todayYmd;
                  return (
                    <button
                      key={cell.ymd}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setDraftDate(cell.ymd);
                        if (!cell.inCurrentMonth) {
                          setViewYear(cell.targetYear);
                          setViewMonth(cell.targetMonth);
                        }
                      }}
                      className={`relative h-9 rounded-xl text-[13px] tabular-nums flex items-center justify-center transition-all active:scale-95 ${
                        isSelected ? 'btn-primary font-bold shadow-sm' : ''
                      }`}
                      style={
                        isSelected
                          ? { boxShadow: '0 4px 12px rgba(79, 70, 229, 0.32)' }
                          : {
                              color: cell.inCurrentMonth
                                ? 'var(--ios-label)'
                                : 'var(--ios-tertiary)',
                              border: isToday
                                ? '1.5px solid var(--ios-blue)'
                                : '1px solid transparent',
                              fontWeight: isToday ? 700 : 500,
                            }
                      }
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sleek Time Stepper */}
          {showTime && (
            <div
              className="p-3 rounded-2xl flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--ios-elevated)',
                border: '1px solid var(--ios-card-border)',
              }}
            >
              <div className="flex items-center gap-2">
                <Clock size={16} style={{ color: 'var(--ios-teal)' }} />
                <span className="text-[13px] font-semibold">Waktu</span>
              </div>

              <div className="flex items-center gap-2">
                {/* Hour control */}
                <div className="flex items-center gap-1 rounded-xl p-1" style={{ backgroundColor: 'var(--ios-fill)' }}>
                  <button
                    type="button"
                    aria-label="Kurangi jam"
                    onClick={() => setDraftHour((h) => (h + 23) % 24)}
                    className="w-7 h-7 rounded-lg flex items-center justify-center active:opacity-70"
                  >
                    <Minus size={14} />
                  </button>
                  <input
                    type="number"
                    aria-label="Jam"
                    inputMode="numeric"
                    min={0}
                    max={23}
                    value={pad2(draftHour)}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      if (Number.isFinite(v)) setDraftHour(Math.min(23, Math.max(0, v)));
                    }}
                    className="w-8 text-center bg-transparent font-display text-[15px] font-bold tabular-nums outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Tambah jam"
                    onClick={() => setDraftHour((h) => (h + 1) % 24)}
                    className="w-7 h-7 rounded-lg flex items-center justify-center active:opacity-70"
                  >
                    <Plus size={14} />
                  </button>
                </div>

                <span className="font-display font-bold text-[16px]">:</span>

                {/* Minute control */}
                <div className="flex items-center gap-1 rounded-xl p-1" style={{ backgroundColor: 'var(--ios-fill)' }}>
                  <button
                    type="button"
                    aria-label="Kurangi menit"
                    onClick={() => setDraftMinute((m) => (m + 59) % 60)}
                    className="w-7 h-7 rounded-lg flex items-center justify-center active:opacity-70"
                  >
                    <Minus size={14} />
                  </button>
                  <input
                    type="number"
                    aria-label="Menit"
                    inputMode="numeric"
                    min={0}
                    max={59}
                    value={pad2(draftMinute)}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      if (Number.isFinite(v)) setDraftMinute(Math.min(59, Math.max(0, v)));
                    }}
                    className="w-8 text-center bg-transparent font-display text-[15px] font-bold tabular-nums outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Tambah menit"
                    onClick={() => setDraftMinute((m) => (m + 1) % 60)}
                    className="w-7 h-7 rounded-lg flex items-center justify-center active:opacity-70"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="py-2.5 rounded-xl font-semibold text-[14px] active:opacity-75"
              style={{
                backgroundColor: 'var(--ios-fill)',
                color: 'var(--ios-secondary)',
              }}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="py-2.5 rounded-xl font-semibold text-[14px] btn-primary shadow-sm active:opacity-85"
            >
              Terapkan
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
