import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AddExpenseSheet } from './components/AddExpenseSheet';
import { AddFuelSheet } from './components/AddFuelSheet';
import { AuthGate } from './components/AuthGate';
import { FuelPricesSheet } from './components/FuelPricesSheet';
import { LiveTripBanner } from './components/LiveTripBanner';
import { ReminderSheet } from './components/ReminderSheet';
import { TabBar } from './components/TabBar';
import { VehicleSheet } from './components/VehicleSheet';
import { useFuelioStore } from './hooks/useFuelioStore';
import { useGeoTrip } from './hooks/useGeoTrip';
import { useTheme } from './hooks/useTheme';
import { getActiveEdgeBackHandler } from './utils/edgeSwipeBack';
import { getFuelPrice } from './utils/fuelPrices';
import { estimateRemainingFuel } from './utils/calculations';
import type {
  AppTab,
  ExpenseLog,
  FuelLog,
  Reminder,
  Vehicle,
} from './types/models';
import { DashboardView } from './views/DashboardView';
import { FuelLogView } from './views/FuelLogView';
import { MoreAndSettingsView } from './views/MoreAndSettingsView';
import { StatsView } from './views/StatsView';
import { TripTrackerView } from './views/TripTrackerView';

const TAB_ORDER: AppTab[] = ['dashboard', 'fuel', 'trips', 'stats', 'more'];

const TAB_LABELS: Record<AppTab, string> = {
  dashboard: 'Ringkasan',
  fuel: 'Log BBM',
  trips: 'Trip GPS',
  stats: 'Statistik',
  more: 'Lainnya',
};

type ViewTransitionDocument = Document & {
  startViewTransition?: (
    arg: (() => void) | { update: () => void; types?: string[] }
  ) => { finished: Promise<void> };
};

function supportsTypedViewTransitions(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const doc = document as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== 'function') return false;
  try {
    return window.CSS?.supports?.('selector(:active-view-transition-type(forward))') ?? false;
  } catch {
    return false;
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [navDir, setNavDir] = useState<'forward' | 'backward' | null>(null);
  const [finishTripRequestSeq, setFinishTripRequestSeq] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const [edgeSwipePreview, setEdgeSwipePreview] = useState<{
    side: 'left' | 'right';
    label: string;
    progress: number;
    ready: boolean;
  } | null>(null);
  const store = useFuelioStore();
  const theme = useTheme();

  const runDirectionalDomUpdate = useCallback(
    (updateFn: () => void, direction: 'forward' | 'backward') => {
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const doc = document as ViewTransitionDocument;
      if (!reduced && supportsTypedViewTransitions() && doc.startViewTransition) {
        try {
          doc.startViewTransition({
            update: () => {
              flushSync(() => {
                setNavDir(null);
                updateFn();
              });
            },
            types: [direction],
          });
          return;
        } catch {
          // Fall back to CSS keyframe transition below
        }
      }
      setNavDir(direction);
      updateFn();
    },
    []
  );

  const navigateTab = useCallback(
    (nextTab: AppTab) => {
      if (nextTab === activeTab) return;
      const prevIdx = TAB_ORDER.indexOf(activeTab);
      const nextIdx = TAB_ORDER.indexOf(nextTab);
      const dir: 'forward' | 'backward' = nextIdx >= prevIdx ? 'forward' : 'backward';
      runDirectionalDomUpdate(() => setActiveTab(nextTab), dir);
    },
    [activeTab, runDirectionalDomUpdate]
  );

  // iOS screen-edge swipe gesture for moving between menu tabs or returning from detail view
  useEffect(() => {
    if (!store.auth.authenticated || store.loading) return;

    const EDGE_WIDTH_PX = 36;
    const COMMIT_DX = 56;
    const COMMIT_VELOCITY = 0.45;

    const state = {
      active: false,
      locked: false,
      side: 'left' as 'left' | 'right',
      targetTab: null as AppTab | null,
      isBackAction: false,
      label: '',
      startX: 0,
      startY: 0,
      lastX: 0,
      lastTime: 0,
      velocityX: 0,
      dx: 0,
    };

    const resetStageTransform = (animate: boolean) => {
      const el = stageRef.current;
      if (!el) return;
      if (animate) {
        el.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
        el.style.transform = 'translate3d(0, 0, 0)';
        window.setTimeout(() => {
          if (!state.locked && stageRef.current) {
            stageRef.current.style.transition = '';
            stageRef.current.style.transform = '';
          }
        }, 260);
      } else {
        el.style.transition = '';
        el.style.transform = '';
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;

      const t = e.touches[0];
      const vw = window.innerWidth;
      const isLeftEdge = t.clientX <= EDGE_WIDTH_PX;
      const isRightEdge = t.clientX >= vw - EDGE_WIDTH_PX;
      if (!isLeftEdge && !isRightEdge) return;

      const backHandler = getActiveEdgeBackHandler();
      if (backHandler) {
        if (!isLeftEdge) return;
        state.isBackAction = true;
        state.targetTab = null;
        state.label = 'Kembali';
      } else {
        const idx = TAB_ORDER.indexOf(activeTab);
        const target = isLeftEdge ? TAB_ORDER[idx - 1] ?? null : TAB_ORDER[idx + 1] ?? null;
        if (!target) return;
        state.isBackAction = false;
        state.targetTab = target;
        state.label = TAB_LABELS[target];
      }

      state.active = true;
      state.locked = false;
      state.side = isLeftEdge ? 'left' : 'right';
      state.startX = t.clientX;
      state.startY = t.clientY;
      state.lastX = t.clientX;
      state.lastTime = performance.now();
      state.velocityX = 0;
      state.dx = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!state.active || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - state.startX;
      const dy = t.clientY - state.startY;
      const expectedSign = state.side === 'left' ? 1 : -1;

      if (!state.locked) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (dx * expectedSign <= 0 || Math.abs(dy) > Math.abs(dx) * 0.85) {
          state.active = false;
          return;
        }
        state.locked = true;
        if (stageRef.current) {
          stageRef.current.style.transition = 'none';
        }
      }

      if (e.cancelable) e.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - state.lastTime);
      state.velocityX = (t.clientX - state.lastX) / dt;
      state.lastX = t.clientX;
      state.lastTime = now;
      state.dx = Math.max(0, dx * expectedSign);

      const progress = Math.min(1, state.dx / COMMIT_DX);
      const shift = expectedSign * Math.min(44, state.dx * 0.28);
      if (stageRef.current) {
        stageRef.current.style.transform = `translate3d(${shift.toFixed(1)}px, 0, 0)`;
      }

      setEdgeSwipePreview({
        side: state.side,
        label: state.label,
        progress,
        ready: state.dx >= COMMIT_DX || state.velocityX * expectedSign >= COMMIT_VELOCITY,
      });
    };

    const finish = (cancelled: boolean) => {
      if (!state.active) return;
      const wasLocked = state.locked;
      const expectedSign = state.side === 'left' ? 1 : -1;
      const shouldCommit =
        !cancelled &&
        wasLocked &&
        (state.dx >= COMMIT_DX || (state.dx > 22 && state.velocityX * expectedSign >= COMMIT_VELOCITY));
      const targetTab = state.targetTab;
      const isBack = state.isBackAction;

      state.active = false;
      state.locked = false;
      setEdgeSwipePreview(null);

      if (!wasLocked) return;

      if (shouldCommit) {
        resetStageTransform(false);
        if (isBack) {
          const backFn = getActiveEdgeBackHandler();
          if (backFn) {
            runDirectionalDomUpdate(backFn, 'backward');
          }
        } else if (targetTab) {
          navigateTab(targetTab);
        }
      } else {
        resetStageTransform(true);
      }
    };

    const onTouchEnd = () => finish(false);
    const onTouchCancel = () => finish(true);

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
      resetStageTransform(false);
      setEdgeSwipePreview(null);
    };
  }, [activeTab, store.auth.authenticated, store.loading, navigateTab, runDirectionalDomUpdate]);

  const fallbackFuelPrice = store.activeVehicle
    ? getFuelPrice(store.activeVehicle.fuelType, store.settings.fuelPrices)
    : null;
  const effectivePricePerLiter = store.stats.lastPricePerLiter ?? fallbackFuelPrice;

  const geoTrip = useGeoTrip({
    activeVehicleId: store.activeVehicle?.id ?? null,
    vehicleType: store.activeVehicle?.type,
    avgKmPerLiter: store.stats.avgKmPerLiter,
    lastPricePerLiter: effectivePricePerLiter,
    initialActiveTrip: store.initialActiveTrip,
    onPersistActiveTrip: store.persistActiveTrip,
    onCompleteTrip: store.upsertTrip,
    onNotificationFinish: () => {
      navigateTab('trips');
      setFinishTripRequestSeq((n) => n + 1);
    },
    onNotificationOpenTrip: () => {
      navigateTab('trips');
    },
  });

  const activeVehicleLiveTrip =
    geoTrip.activeTrip && geoTrip.activeTrip.vehicleId === store.activeVehicle?.id
      ? geoTrip.activeTrip
      : null;
  const liveTripDistanceKm = activeVehicleLiveTrip?.distanceKm ?? 0;
  const activeTripLastPoint =
    activeVehicleLiveTrip && activeVehicleLiveTrip.points.length > 0
      ? activeVehicleLiveTrip.points[activeVehicleLiveTrip.points.length - 1]
      : null;

  const estimatedFuel = estimateRemainingFuel({
    vehicle: store.activeVehicle,
    fuelLogs: store.vehicleFuelLogs,
    expenses: store.vehicleExpenses,
    trips: store.vehicleTrips,
    avgKmPerLiter: store.stats.avgKmPerLiter,
    liveTripDistanceKm,
  });

  // Modal Sheets state
  const [fuelSheetOpen, setFuelSheetOpen] = useState(false);
  const [editingFuel, setEditingFuel] = useState<FuelLog | null>(null);
  const [fuelPricesSheetOpen, setFuelPricesSheetOpen] = useState(false);

  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseLog | null>(null);

  const [vehicleSheetOpen, setVehicleSheetOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);

  const [reminderSheetOpen, setReminderSheetOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState<Reminder | null>(null);

  if (store.loading || !store.auth.checked) {
    return (
      <div className="min-h-dvh flex items-center justify-center">
        <div className="text-center space-y-2">
          <div
            className="w-10 h-10 rounded-full border-3 border-t-transparent animate-spin mx-auto"
            style={{ borderColor: 'var(--ios-blue)', borderTopColor: 'transparent' }}
          />
          <p className="text-[14px]" style={{ color: 'var(--ios-secondary)' }}>
            Memuat Beatchis...
          </p>
        </div>
      </div>
    );
  }

  if (!store.auth.authenticated) {
    return (
      <AuthGate
        configured={store.auth.configured}
        isOnline={store.isOnline}
        onLogin={store.login}
      />
    );
  }

  return (
    <div className="min-h-dvh pb-[108px] safe-top">
      {geoTrip.activeTrip && (
        <LiveTripBanner
          activeTrip={geoTrip.activeTrip}
          elapsedSec={geoTrip.elapsedSec}
          estCost={geoTrip.estCost}
          onOpenTripTab={() => navigateTab('trips')}
          onTogglePause={() => {
            if (geoTrip.activeTrip?.status === 'recording') {
              void geoTrip.pauseTrip();
            } else {
              void geoTrip.resumeTrip();
            }
          }}
        />
      )}

      {edgeSwipePreview && (
        <div
          aria-hidden="true"
          className={`fixed top-1/2 -translate-y-1/2 z-40 pointer-events-none ios-floating-nav rounded-full px-3 py-2 flex items-center gap-1.5 text-[13px] font-semibold transition-transform duration-100 ${
            edgeSwipePreview.side === 'left' ? 'left-2.5' : 'right-2.5'
          }`}
          style={{
            opacity: 0.35 + edgeSwipePreview.progress * 0.65,
            transform: `scale(${edgeSwipePreview.ready ? 1.04 : 0.94 + edgeSwipePreview.progress * 0.06})`,
            color: edgeSwipePreview.ready ? 'var(--ios-blue)' : 'var(--ios-label)',
          }}
        >
          {edgeSwipePreview.side === 'left' && <ChevronLeft size={16} strokeWidth={2.5} />}
          <span>{edgeSwipePreview.label}</span>
          {edgeSwipePreview.side === 'right' && <ChevronRight size={16} strokeWidth={2.5} />}
        </div>
      )}

      <main ref={stageRef} className="page-transition-stage w-full max-w-xl md:max-w-3xl lg:max-w-5xl mx-auto px-3.5 sm:px-5 pt-3">
        <div key={activeTab} className="page-transition" data-nav-dir={navDir ?? undefined}>
          {activeTab === 'dashboard' && (
          <DashboardView
            userDisplayName={store.auth.displayName || store.auth.username}
            vehicles={store.vehicles}
            activeVehicle={store.activeVehicle}
            stats={store.stats}
            estimatedFuel={estimatedFuel}
            efficiencyUnit={store.settings.efficiencyUnit}
            recentFuelLogs={store.computedFuelLogs}
            recentTrips={store.vehicleTrips}
            reminders={store.vehicleReminders}
            recentExpenses={store.vehicleExpenses}
            onSelectVehicle={(id) => void store.selectVehicle(id)}
            onAddVehicle={() => {
              setEditingVehicle(null);
              setVehicleSheetOpen(true);
            }}
            onAddFuel={() => {
              setEditingFuel(null);
              setFuelSheetOpen(true);
            }}
            onAddExpense={() => {
              setEditingExpense(null);
              setExpenseSheetOpen(true);
            }}
            onOpenTrips={() => navigateTab('trips')}
            onNavigateTab={navigateTab}
            onEditFuel={(log) => {
              setEditingFuel(log);
              setFuelSheetOpen(true);
            }}
          />
        )}

        {activeTab === 'fuel' && (
          <FuelLogView
            logs={store.computedFuelLogs}
            efficiencyUnit={store.settings.efficiencyUnit}
            onAdd={() => {
              setEditingFuel(null);
              setFuelSheetOpen(true);
            }}
            onEdit={(log) => {
              setEditingFuel(log);
              setFuelSheetOpen(true);
            }}
          />
        )}

        {activeTab === 'trips' && (
          <TripTrackerView
            activeTrip={geoTrip.activeTrip}
            elapsedSec={geoTrip.elapsedSec}
            gpsError={geoTrip.gpsError}
            gpsAccuracy={geoTrip.gpsAccuracy}
            permissionReport={geoTrip.permissionReport}
            wakeLockActive={geoTrip.wakeLockActive}
            screenMode={geoTrip.screenMode}
            estFuelLiters={geoTrip.estFuelLiters}
            estCost={geoTrip.estCost}
            trips={store.vehicleTrips}
            fuelStations={store.vehicleFuelLogs}
            avgKmPerLiter={store.stats.avgKmPerLiter}
            lastPricePerLiter={effectivePricePerLiter}
            vehicleType={store.activeVehicle?.type}
            onChangeScreenMode={geoTrip.setScreenMode}
            onRefreshPermissionStatus={geoTrip.refreshPermissionStatus}
            onOpenLocationSettings={geoTrip.openAppLocationSettings}
            onStartTrip={geoTrip.startTrip}
            onAddFuelDuringTrip={() => {
              setEditingFuel(null);
              setFuelSheetOpen(true);
            }}
            onPauseTrip={geoTrip.pauseTrip}
            onResumeTrip={geoTrip.resumeTrip}
            onStopAndSaveTrip={geoTrip.stopAndSaveTrip}
            onPreviewRoadRoute={geoTrip.previewRoadRoute}
            onDiscardTrip={geoTrip.discardTrip}
            onSimulateMove={geoTrip.simulateDemoMovement}
            onUpdateTrip={store.upsertTrip}
            onDeleteTrip={store.removeTrip}
            onOpenStats={() => navigateTab('stats')}
            finishRequestSeq={finishTripRequestSeq}
          />
        )}

        {activeTab === 'stats' && (
          <StatsView
            stats={store.stats}
            computedFuelLogs={store.computedFuelLogs}
            rawFuelLogs={store.vehicleFuelLogs}
            expenses={store.vehicleExpenses}
            trips={store.vehicleTrips}
            efficiencyUnit={store.settings.efficiencyUnit}
          />
        )}

        {activeTab === 'more' && (
          <MoreAndSettingsView
            vehicles={store.vehicles}
            activeVehicle={store.activeVehicle}
            expenses={store.vehicleExpenses}
            reminders={store.vehicleReminders}
            allFuelLogs={store.fuelLogs}
            allExpenses={store.expenses}
            allTrips={store.trips}
            allReminders={store.reminders}
            currentOdometer={store.stats.currentOdometer}
            settings={store.settings}
            themePref={theme.preference}
            systemTheme={theme.systemTheme}
            auth={store.auth}
            isOnline={store.isOnline}
            isSyncing={store.isSyncing}
            pendingSyncCount={store.pendingSyncCount}
            cloudError={store.cloudError}
            onChangeTheme={theme.setPreference}
            onSelectVehicle={(id) => void store.selectVehicle(id)}
            onAddVehicle={() => {
              setEditingVehicle(null);
              setVehicleSheetOpen(true);
            }}
            onEditVehicle={(v) => {
              setEditingVehicle(v);
              setVehicleSheetOpen(true);
            }}
            onAddExpense={() => {
              setEditingExpense(null);
              setExpenseSheetOpen(true);
            }}
            onEditExpense={(exp) => {
              setEditingExpense(exp);
              setExpenseSheetOpen(true);
            }}
            onAddReminder={() => {
              setEditingReminder(null);
              setReminderSheetOpen(true);
            }}
            onEditReminder={(rem) => {
              setEditingReminder(rem);
              setReminderSheetOpen(true);
            }}
            onToggleReminderDone={async (rem) => {
              await store.upsertReminder({
                ...rem,
                isCompleted: !rem.isCompleted,
                updatedAt: new Date().toISOString(),
              });
            }}
            onUpdateSettings={store.updateSettings}
            onOpenFuelPrices={() => setFuelPricesSheetOpen(true)}
            onSyncNow={store.syncNow}
            onLogout={store.logout}
            onImportJson={store.importSnapshot}
            onLoadSampleData={store.loadSampleData}
            onWipeLogsOnly={store.wipeLogsOnly}
            onWipeAllData={store.wipeAllData}
          />
        )}
        </div>
      </main>

      <TabBar
        activeTab={activeTab}
        onSelect={navigateTab}
        hasActiveTrip={Boolean(geoTrip.activeTrip)}
      />

      {/* iOS Modal Sheets */}
      <AddFuelSheet
        open={fuelSheetOpen}
        onClose={() => setFuelSheetOpen(false)}
        vehicle={store.activeVehicle}
        lastOdometer={store.stats.currentOdometer + Math.round(liveTripDistanceKm)}
        tripsAddedKm={Number((store.stats.tripsAddedToOdometerKm + liveTripDistanceKm).toFixed(1))}
        activeTripInfo={
          !editingFuel && activeVehicleLiveTrip
            ? {
                distanceKm: activeVehicleLiveTrip.distanceKm,
                lastCoords: activeTripLastPoint
                  ? {
                      lat: Number(activeTripLastPoint.lat.toFixed(6)),
                      lng: Number(activeTripLastPoint.lng.toFixed(6)),
                    }
                  : null,
              }
            : null
        }
        fuelPrices={store.settings.fuelPrices}
        editingLog={editingFuel}
        onOpenFuelPrices={() => setFuelPricesSheetOpen(true)}
        onSave={async (log) => {
          const isNewLog = !editingFuel;
          await store.upsertFuelLog(log);
          if (
            isNewLog &&
            geoTrip.activeTrip &&
            geoTrip.activeTrip.vehicleId === log.vehicleId
          ) {
            await geoTrip.reanchorTripOnFuelRefill(log);
          }
        }}
        onDelete={store.removeFuelLog}
      />

      <FuelPricesSheet
        open={fuelPricesSheetOpen}
        onClose={() => setFuelPricesSheetOpen(false)}
        fuelPrices={store.settings.fuelPrices}
        onSavePrices={(prices) => store.updateSettings({ fuelPrices: prices })}
      />

      <AddExpenseSheet
        open={expenseSheetOpen}
        onClose={() => setExpenseSheetOpen(false)}
        vehicle={store.activeVehicle}
        lastOdometer={store.stats.currentOdometer}
        editingExpense={editingExpense}
        onSave={store.upsertExpense}
        onDelete={store.removeExpense}
      />

      <VehicleSheet
        open={vehicleSheetOpen}
        onClose={() => setVehicleSheetOpen(false)}
        editingVehicle={editingVehicle}
        canDelete={store.vehicles.length > 1}
        onSave={store.upsertVehicle}
        onDelete={store.removeVehicle}
      />

      <ReminderSheet
        open={reminderSheetOpen}
        onClose={() => setReminderSheetOpen(false)}
        vehicle={store.activeVehicle}
        currentOdometer={store.stats.currentOdometer}
        editingReminder={editingReminder}
        onSave={store.upsertReminder}
        onDelete={store.removeReminder}
      />
    </div>
  );
}

export default App;
