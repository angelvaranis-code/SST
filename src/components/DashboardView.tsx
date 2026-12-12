import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  CalendarClock,
  CheckCircle2,
  ClipboardPlus,
  ExternalLink,
  FileText,
  PackageX,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Delivery,
  hasUserPermission,
  Movement,
  PendingTask,
  Product,
  StockAlert,
  TimePeriodFilter,
  UserAccount,
  ViewId,
  Worker,
} from '../types';
import {
  formatBoliviaDateIso,
  formatDateEs,
  formatMovementTypeLabel,
  formatTimeEs,
  getProductStatus,
} from '../utils/imageUtils';
import { fetchAiDailySummaryClient } from '../services/authClient';

interface DashboardViewProps {
  user: UserAccount;
  products: Product[];
  workers: Worker[];
  movements: Movement[];
  deliveries: Delivery[];
  pendingTasks?: PendingTask[];
  stockAlerts?: StockAlert[];
  onNavigate: (view: ViewId) => void;
  onOpenDelivery: (delivery: Delivery) => void;
  onOpenMovementPdf?: (movement: Movement) => void;
  onOpenNewDelivery: () => void;
  onOpenIntake: () => void;
  onOpenStockAlertProduct?: (productId: string) => void;
  onCreateReplenishmentPending?: (product: Product) => void;
  onSeedSampleCatalog: () => Promise<void>;
}

const PERIOD_OPTIONS: { id: TimePeriodFilter; label: string }[] = [
  { id: 'today', label: 'Hoy' },
  { id: '7d', label: 'Últimos 7 días' },
  { id: '30d', label: 'Últimos 30 días' },
  { id: 'month', label: 'Mes' },
  { id: 'year', label: 'Año' },
];

function isWithinPeriod(isoDate: string, period: TimePeriodFilter): boolean {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  const dBo = formatBoliviaDateIso(d);
  const nowBo = formatBoliviaDateIso(now);

  if (period === 'today') {
    return dBo === nowBo;
  }
  if (period === '7d') {
    return now.getTime() - d.getTime() <= 7 * 24 * 60 * 60 * 1000;
  }
  if (period === '30d') {
    return now.getTime() - d.getTime() <= 30 * 24 * 60 * 60 * 1000;
  }
  if (period === 'month') {
    return dBo.slice(0, 7) === nowBo.slice(0, 7);
  }
  return dBo.slice(0, 4) === nowBo.slice(0, 4);
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  products,
  workers,
  movements,
  deliveries,
  pendingTasks = [],
  stockAlerts = [],
  onNavigate,
  onOpenDelivery,
  onOpenMovementPdf,
  onOpenNewDelivery,
  onOpenIntake,
  onOpenStockAlertProduct,
  onCreateReplenishmentPending,
  onSeedSampleCatalog,
}) => {
  const [period, setPeriod] = useState<TimePeriodFilter>('month');
  const [seeding, setSeeding] = useState(false);
  const [aiDailySummary, setAiDailySummary] = useState<{
    summaryText: string;
    usedAi: boolean;
  } | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  const canIntake = hasUserPermission(user, 'inventoryWrite');
  const canDeliver = hasUserPermission(user, 'delivery');
  const canOperate = canIntake;
  const canUseAi = hasUserPermission(user, 'aiAssistant');
  const canViewPending = hasUserPermission(user, 'pendingTasks');

  const todayBo = formatBoliviaDateIso();

  useEffect(() => {
    let active = true;
    setLoadingSummary(true);
    fetchAiDailySummaryClient()
      .then((res) => {
        if (!active) return;
        setAiDailySummary({ summaryText: res.summaryText, usedAi: res.usedAi });
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoadingSummary(false);
      });
    return () => {
      active = false;
    };
  }, [todayBo, products.length, pendingTasks.length]);

  const stats = useMemo(() => {
    const totalProducts = products.length;
    const totalStock = products.reduce((acc, p) => acc + Number(p.stock || 0), 0);
    const activeWorkers = workers.filter((w) => w.status === 'ACTIVO').length;
    const lowStock = products.filter(
      (p) => getProductStatus(p.stock, p.minStock, p.minStockConfigured) === 'STOCK_BAJO',
    ).length;
    const outOfStockProducts = products.filter((p) => p.stock <= 0);
    const outOfStock = outOfStockProducts.length;

    const currentMonthBo = formatBoliviaDateIso().slice(0, 7);
    const monthDeliveries = deliveries.filter(
      (d) => formatBoliviaDateIso(d.deliveredAtIso).slice(0, 7) === currentMonthBo,
    );
    const monthWear = monthDeliveries.filter(
      (d) => d.deliveryType === 'REPOSICION_DESGASTE' || d.deliveryType === 'REPOSICION_DANO',
    ).length;

    const activePending = pendingTasks.filter(
      (t) => t.status === 'PENDIENTE' || t.status === 'EN_PROCESO' || t.status === 'VENCIDO',
    );
    const pendingTodayCount = activePending.filter((t) => t.scheduledDate === todayBo).length;
    const scheduledDeliveriesToday = activePending.filter(
      (t) =>
        t.scheduledDate === todayBo &&
        (t.taskType === 'ENTREGA_PRODUCTOS' || t.taskType === 'DOTACION_PERSONAL'),
    ).length;
    const overdueCount = pendingTasks.filter((t) => t.status === 'VENCIDO').length;

    return {
      totalProducts,
      totalStock,
      activeWorkers,
      totalWorkers: workers.length,
      monthDeliveriesCount: monthDeliveries.length,
      monthWearCount: monthWear,
      lowStock,
      outOfStock,
      outOfStockProducts,
      pendingTodayCount,
      scheduledDeliveriesToday,
      overdueCount,
      activeAlertsCount: stockAlerts.filter((a) => a.status === 'ACTIVA').length,
    };
  }, [products, workers, deliveries, pendingTasks, stockAlerts, todayBo]);

  const fallbackDailyText = useMemo(() => {
    const parts: string[] = [];
    if (stats.outOfStock > 0) {
      parts.push(`${stats.outOfStock} producto(s) agotado(s) requieren reposición inmediata.`);
    }
    if (stats.lowStock > 0) {
      parts.push(`${stats.lowStock} ítem(s) en stock bajo mínimo.`);
    }
    if (stats.overdueCount > 0) {
      parts.push(`${stats.overdueCount} pendiente(s) vencido(s) por atender.`);
    }
    if (stats.pendingTodayCount > 0) {
      parts.push(`${stats.pendingTodayCount} actividad(es) programada(s) para hoy (${todayBo}).`);
    }
    if (parts.length === 0) {
      return 'Operación estable: sin productos agotados, sin stock crítico ni pendientes vencidos para hoy.';
    }
    return parts.join(' ');
  }, [stats, todayBo]);

  const filteredMovements = useMemo(
    () =>
      movements.filter(
        (m) => m.status !== 'ANULADO' && isWithinPeriod(m.movementDate, period),
      ),
    [movements, period],
  );

  const chartTrendData = useMemo(() => {
    const buckets = new Map<string, { label: string; ingresos: number; egresos: number; sortKey: string }>();

    const sorted = [...filteredMovements].sort((a, b) =>
      a.movementDate.localeCompare(b.movementDate),
    );

    for (const m of sorted) {
      const dt = new Date(m.movementDate);
      if (Number.isNaN(dt.getTime())) continue;
      const boIso = formatBoliviaDateIso(dt);
      const key = period === 'year' ? boIso.slice(0, 7) : boIso;
      const label =
        period === 'year'
          ? dt.toLocaleDateString('es-BO', { timeZone: 'America/La_Paz', month: 'short' })
          : dt.toLocaleDateString('es-BO', { timeZone: 'America/La_Paz', day: '2-digit', month: 'short' });

      const curr = buckets.get(key) || { label, ingresos: 0, egresos: 0, sortKey: key };
      if (m.type === 'INGRESO' || m.type === 'DEVOLUCION') {
        curr.ingresos += Number(m.quantity || 0);
      } else if (
        m.type === 'EGRESO' ||
        m.type === 'DOTACION' ||
        m.type === 'TRANSFERENCIA' ||
        m.type === 'DOTACION_NUEVA' ||
        m.type === 'REPOSICION_DESGASTE'
      ) {
        curr.egresos += Number(m.quantity || 0);
      }
      buckets.set(key, curr);
    }

    return Array.from(buckets.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  }, [filteredMovements, period]);

  const topDeliveredProducts = useMemo(() => {
    const counts = new Map<string, { name: string; code: string; dotaciones: number; reposiciones: number }>();
    for (const d of deliveries) {
      if (!isWithinPeriod(d.deliveredAtIso, period)) continue;
      const curr = counts.get(d.productCode) || {
        name: d.productName.length > 22 ? d.productName.slice(0, 22) + '…' : d.productName,
        code: d.productCode,
        dotaciones: 0,
        reposiciones: 0,
      };
      if (d.deliveryType === 'DOTACION_NUEVA') curr.dotaciones += Number(d.quantity || 0);
      else curr.reposiciones += Number(d.quantity || 0);
      counts.set(d.productCode, curr);
    }
    return Array.from(counts.values())
      .sort((a, b) => b.dotaciones + b.reposiciones - (a.dotaciones + a.reposiciones))
      .slice(0, 5);
  }, [deliveries, period]);

  const recentActivity = useMemo(() => movements.slice(0, 8), [movements]);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedSampleCatalog();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Hero Header */}
      <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono-data tracking-wider text-[#E31B36] uppercase font-bold">
            SST DATASTOCK · by MOVELPRO
          </p>
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-white tracking-tight">
            Tu inventario, bajo control.
          </h1>
          <p className="text-sm sm:text-base text-[#D3D6DB]">
            Gestiona productos, existencias, pendientes y dotaciones desde un solo lugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {canUseAi && (
            <button
              type="button"
              onClick={() => onNavigate('sst_ai')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#454B54] border border-[#C8102E]/60 px-4 py-2.5 text-sm font-semibold text-white hover:border-[#C8102E] transition whitespace-nowrap min-h-[44px]"
            >
              <Sparkles className="w-4 h-4 text-[#E31B36]" />
              Preguntar a SST AI
            </button>
          )}
          {canIntake && (
            <button
              type="button"
              onClick={onOpenIntake}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-4 py-2.5 text-sm font-semibold text-white hover:border-[#C8102E] transition whitespace-nowrap min-h-[44px]"
            >
              <ArrowDownLeft className="w-4 h-4 text-[#E31B36]" />
              Registrar ingreso
            </button>
          )}
          {canDeliver && (
            <button
              type="button"
              onClick={onOpenNewDelivery}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C8102E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#A30E26] transition whitespace-nowrap min-h-[44px]"
            >
              <ArrowUpRight className="w-4 h-4" />
              Registrar entrega
            </button>
          )}
        </div>
      </section>

      {/* RESUMEN DE HOY + Mensaje SST AI */}
      <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CalendarClock className="w-5 h-5 text-[#E31B36]" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white tracking-tight">
                RESUMEN DE HOY
              </h2>
              <p className="text-xs text-[#D3D6DB]">
                Prioridades operativas en hora oficial de Bolivia ({todayBo})
              </p>
            </div>
          </div>

          {canViewPending && (
            <button
              type="button"
              onClick={() => onNavigate('pending')}
              className="text-xs font-bold text-[#E31B36] hover:underline inline-flex items-center gap-1"
            >
              Ver agenda de pendientes
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 5 Real KPI tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => onNavigate(canViewPending ? 'pending' : 'dashboard')}
            className="text-left rounded-2xl bg-[#30343B] border border-[#626A75] hover:border-[#C8102E] p-3.5 transition"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#D3D6DB]">
              Pendientes de hoy
            </p>
            <p className="font-display text-2xl font-extrabold text-white tabular-nums mt-1">
              {stats.pendingTodayCount}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate(canViewPending ? 'pending' : 'delivery')}
            className="text-left rounded-2xl bg-[#30343B] border border-[#626A75] hover:border-[#C8102E] p-3.5 transition"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#D3D6DB]">
              Entregas programadas
            </p>
            <p className="font-display text-2xl font-extrabold text-[#E31B36] tabular-nums mt-1">
              {stats.scheduledDeliveriesToday}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-left rounded-2xl bg-[#30343B] border border-[#626A75] hover:border-[#FFB84D]/70 p-3.5 transition"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#D3D6DB]">
              Stock bajo
            </p>
            <p className="font-display text-2xl font-extrabold text-[#FFB84D] tabular-nums mt-1">
              {stats.lowStock}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-left rounded-2xl bg-[#30343B] border border-[#626A75] hover:border-[#FF5C70]/70 p-3.5 transition"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#D3D6DB]">
              Agotados
            </p>
            <p className="font-display text-2xl font-extrabold text-[#FF5C70] tabular-nums mt-1">
              {stats.outOfStock}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate(canViewPending ? 'pending' : 'dashboard')}
            className="col-span-2 sm:col-span-1 text-left rounded-2xl bg-[#30343B] border border-[#626A75] hover:border-[#FF5C70]/70 p-3.5 transition"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#D3D6DB]">
              Vencidos
            </p>
            <p
              className={`font-display text-2xl font-extrabold tabular-nums mt-1 ${
                stats.overdueCount > 0 ? 'text-[#FF5C70]' : 'text-white'
              }`}
            >
              {stats.overdueCount}
            </p>
          </button>
        </div>

        {/* SST AI Daily Summary Banner */}
        <div className="rounded-2xl bg-[#30343B] border border-[#C8102E]/45 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#C8102E]/20 border border-[#C8102E]/60 flex items-center justify-center shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4 text-[#E31B36]" />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-[11px] font-mono-data uppercase tracking-wider text-[#E31B36] font-bold">
                Mensaje SST AI {aiDailySummary?.usedAi ? '· Análisis en tiempo real' : '· Resumen operativo'}
              </p>
              <p className="text-xs sm:text-sm text-white leading-relaxed">
                {loadingSummary && !aiDailySummary
                  ? fallbackDailyText
                  : aiDailySummary?.summaryText || fallbackDailyText}
              </p>
            </div>
          </div>

          {canUseAi && (
            <button
              type="button"
              onClick={() => onNavigate('sst_ai')}
              className="shrink-0 rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#C8102E] px-3.5 py-2 text-xs font-bold text-white whitespace-nowrap"
            >
              Abrir SST AI
            </button>
          )}
        </div>

        {/* Urgent Out-of-Stock Quick Action Strip */}
        {stats.outOfStockProducts.length > 0 && (
          <div className="rounded-2xl bg-[#FF5C70]/10 border border-[#FF5C70]/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#FF5C70]">
                <PackageX className="w-4 h-4 shrink-0" />
                <p className="text-xs font-extrabold uppercase tracking-wide">
                  Productos agotados — Atención inmediata ({stats.outOfStockProducts.length})
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {stats.outOfStockProducts.slice(0, 4).map((prod) => {
                const sku = prod.sku || prod.code;
                return (
                  <div
                    key={prod.id}
                    className="rounded-xl bg-[#30343B] border border-[#626A75] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">
                        <span className="font-mono-data text-[#FF5C70] mr-2">{sku}</span>
                        {prod.name}
                      </p>
                      <p className="text-[11px] text-[#D3D6DB] mt-0.5">
                        Stock actual: <strong className="text-[#FF5C70]">0 {prod.unit}</strong> · Stock mínimo:{' '}
                        {prod.minStock} {prod.unit}
                        {prod.supplierName ? ` · Prov: ${prod.supplierName}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenStockAlertProduct
                            ? onOpenStockAlertProduct(prod.id)
                            : onNavigate('inventory')
                        }
                        className="px-3 py-1.5 rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#C8102E] text-[11px] font-bold text-white"
                      >
                        VER PRODUCTO
                      </button>
                      {canViewPending && onCreateReplenishmentPending && (
                        <button
                          type="button"
                          onClick={() => onCreateReplenishmentPending(prod)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#C8102E] text-white text-[11px] font-extrabold hover:bg-[#A30E26]"
                        >
                          <ClipboardPlus className="w-3.5 h-3.5" />
                          CREAR PENDIENTE DE REPOSICIÓN
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Optional Empty State Onboarding Banner */}
      {products.length === 0 && canOperate && (
        <section className="rounded-2xl bg-[#3B4048] border border-[#C8102E]/50 p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-white">
              Inventario listo para iniciar operaciones
            </h2>
            <p className="text-xs sm:text-sm text-[#D3D6DB]">
              Registra tus propios productos desde el botón + o carga un catálogo inicial de EPP de referencia para explorar el sistema.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeed}
            className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#C8102E] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#C8102E] transition whitespace-nowrap min-h-[44px] disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            {seeding ? 'Cargando catálogo...' : 'Cargar catálogo inicial PPE'}
          </button>
        </section>
      )}

      {/* 7 KPI Stat Cards */}
      <section className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-7 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left rounded-2xl bg-[#454B54] border border-[#626A75] p-4 hover:border-[#C8102E] transition"
        >
          <div className="flex items-center justify-between text-[#D3D6DB]">
            <span className="text-[11px] font-semibold uppercase tracking-wide">Total productos</span>
            <Boxes className="w-4 h-4 text-[#E31B36]" />
          </div>
          <p className="font-display text-2xl font-extrabold text-white tabular-nums mt-2">
            {stats.totalProducts}
          </p>
          <p className="text-[11px] text-[#D3D6DB] mt-1">Ítems distintos</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left rounded-2xl bg-[#454B54] border border-[#626A75] p-4 hover:border-[#C8102E] transition"
        >
          <div className="flex items-center justify-between text-[#D3D6DB]">
            <span className="text-[11px] font-semibold uppercase tracking-wide">Stock disponible</span>
            <CheckCircle2 className="w-4 h-4 text-[#E31B36]" />
          </div>
          <p className="font-display text-2xl font-extrabold text-white tabular-nums mt-2">
            {stats.totalStock}
          </p>
          <p className="text-[11px] text-[#D3D6DB] mt-1">Unidades totales</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('workers')}
          className="text-left rounded-2xl bg-[#454B54] border border-[#626A75] p-4 hover:border-[#C8102E] transition"
        >
          <div className="flex items-center justify-between text-[#D3D6DB]">
            <span className="text-[11px] font-semibold uppercase tracking-wide">Personal</span>
            <Users className="w-4 h-4 text-white" />
          </div>
          <p className="font-display text-2xl font-extrabold text-white tabular-nums mt-2">
            {stats.totalWorkers}
          </p>
          <p className="text-[11px] text-[#D3D6DB] mt-1">{stats.activeWorkers} activos</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="text-left rounded-2xl bg-[#454B54] border border-[#626A75] p-4 hover:border-[#C8102E] transition"
        >
          <div className="flex items-center justify-between text-[#D3D6DB]">
            <span className="text-[11px] font-semibold uppercase tracking-wide">Entregas mes</span>
            <ArrowUpRight className="w-4 h-4 text-[#E31B36]" />
          </div>
          <p className="font-display text-2xl font-extrabold text-white tabular-nums mt-2">
            {stats.monthDeliveriesCount}
          </p>
          <p className="text-[11px] text-[#D3D6DB] mt-1">Actas emitidas</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left rounded-2xl bg-[#454B54] border border-[#626A75] p-4 hover:border-[#C8102E] transition"
        >
          <div className="flex items-center justify-between text-[#D3D6DB]">
            <span className="text-[11px] font-semibold uppercase tracking-wide">Reposiciones</span>
            <RefreshCw className="w-4 h-4 text-[#E31B36]" />
          </div>
          <p className="font-display text-2xl font-extrabold text-[#E31B36] tabular-nums mt-2">
            {stats.monthWearCount}
          </p>
          <p className="text-[11px] text-[#D3D6DB] mt-1">Por desgaste (mes)</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left rounded-2xl bg-[#454B54] border border-[#626A75] p-4 hover:border-[#FFB84D]/70 transition"
        >
          <div className="flex items-center justify-between text-[#D3D6DB]">
            <span className="text-[11px] font-semibold uppercase tracking-wide">Stock bajo</span>
            <AlertTriangle className="w-4 h-4 text-[#FFB84D]" />
          </div>
          <p className="font-display text-2xl font-extrabold text-[#FFB84D] tabular-nums mt-2">
            {stats.lowStock}
          </p>
          <p className="text-[11px] text-[#D3D6DB] mt-1">En mínimo o menos</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="col-span-2 sm:col-span-1 text-left rounded-2xl bg-[#454B54] border border-[#626A75] p-4 hover:border-[#FF5C70]/70 transition"
        >
          <div className="flex items-center justify-between text-[#D3D6DB]">
            <span className="text-[11px] font-semibold uppercase tracking-wide">Agotados</span>
            <PackageX className="w-4 h-4 text-[#FF5C70]" />
          </div>
          <p className="font-display text-2xl font-extrabold text-[#FF5C70] tabular-nums mt-2">
            {stats.outOfStock}
          </p>
          <p className="text-[11px] text-[#D3D6DB] mt-1">Sin existencias</p>
        </button>
      </section>

      {/* Period Filter + Charts */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-white">
            Estadísticas de ingresos y entregas
          </h2>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#3B4048] border border-[#626A75] overflow-x-auto max-w-full">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                  period === opt.id
                    ? 'bg-[#C8102E] text-white'
                    : 'text-[#D3D6DB] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Curved Financial-Style Movement Chart */}
          <div className="lg:col-span-7 rounded-2xl bg-[#3B4048] border border-[#626A75] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold text-white">Flujo de inventario</h3>
                <p className="text-xs text-[#D3D6DB]">Ingresos frente a egresos por dotación</p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="text-[#E31B36] font-semibold">● Ingresos</span>
                <span className="text-[#D3D6DB] font-semibold">● Egresos</span>
              </div>
            </div>

            {chartTrendData.length > 0 ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartTrendData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <defs>
                      <linearGradient id="corpRedGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#C8102E" stopOpacity={0.45} />
                        <stop offset="95%" stopColor="#C8102E" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="corpSilverGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#D3D6DB" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#D3D6DB" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#626A75" vertical={false} />
                    <XAxis dataKey="label" stroke="#D3D6DB" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#D3D6DB" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#30343B',
                        borderColor: '#626A75',
                        borderRadius: '12px',
                        color: '#FFFFFF',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="ingresos"
                      name="Ingresos"
                      stroke="#E31B36"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#corpRedGrad)"
                    />
                    <Area
                      type="monotone"
                      dataKey="egresos"
                      name="Egresos"
                      stroke="#D3D6DB"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#corpSilverGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-[#D3D6DB] border border-dashed border-[#626A75] rounded-xl">
                Sin movimientos registrados en el periodo seleccionado.
              </div>
            )}
          </div>

          {/* Top Products Bar Chart */}
          <div className="lg:col-span-5 rounded-2xl bg-[#3B4048] border border-[#626A75] p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold text-white">Productos más entregados</h3>
                <p className="text-xs text-[#D3D6DB]">Dotación nueva vs. reposición</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs font-semibold text-[#E31B36] hover:underline"
              >
                Ver reportes
              </button>
            </div>

            {topDeliveredProducts.length > 0 ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topDeliveredProducts}
                    layout="vertical"
                    margin={{ top: 4, right: 12, left: 4, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#626A75" horizontal={false} />
                    <XAxis type="number" stroke="#D3D6DB" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis
                      type="category"
                      dataKey="code"
                      stroke="#FFFFFF"
                      fontSize={11}
                      width={64}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#30343B',
                        borderColor: '#626A75',
                        borderRadius: '12px',
                        color: '#FFFFFF',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="dotaciones" name="Dotación nueva" stackId="a" fill="#C8102E" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="reposiciones" name="Reposición" stackId="a" fill="#D3D6DB" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-[#D3D6DB] border border-dashed border-[#626A75] rounded-xl">
                Aún no hay entregas registradas en este periodo.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Recent Activity */}
      <section className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Actividad reciente</h2>
            <p className="text-xs text-[#D3D6DB]">Últimos movimientos trazables del almacén</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="text-xs font-semibold text-[#E31B36] hover:underline whitespace-nowrap"
          >
            Ver historial completo
          </button>
        </div>

        {recentActivity.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#626A75] p-8 text-center text-sm text-[#D3D6DB]">
            No hay movimientos registrados todavía. Registra un ingreso o una entrega para ver la actividad en tiempo real.
          </div>
        ) : (
          <div className="divide-y divide-[#626A75]/60">
            {recentActivity.map((mov) => {
              const linkedDelivery = mov.deliveryId
                ? deliveries.find((d) => d.id === mov.deliveryId)
                : undefined;
              const isIntake = mov.type === 'INGRESO';
              const isWear = mov.type === 'REPOSICION_DESGASTE';

              const handleClickActivity = () => {
                if (linkedDelivery) {
                  onOpenDelivery(linkedDelivery);
                } else if (isIntake && onOpenMovementPdf) {
                  onOpenMovementPdf(mov);
                } else {
                  onNavigate('history');
                }
              };

              return (
                <div
                  key={mov.id}
                  onClick={handleClickActivity}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleClickActivity();
                  }}
                  className="py-3.5 px-2 -mx-2 rounded-xl hover:bg-[#454B54]/70 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                        isIntake
                          ? 'bg-[#C8102E]/15 border-[#C8102E]/50 text-[#E31B36]'
                          : isWear
                          ? 'bg-[#FFB84D]/15 border-[#FFB84D]/40 text-[#FFB84D]'
                          : 'bg-[#454B54] border-[#626A75] text-white'
                      }`}
                    >
                      {isIntake ? (
                        <ArrowDownLeft className="w-5 h-5" />
                      ) : (
                        <ArrowUpRight className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-mono-data font-bold text-[#E31B36]">
                        {formatMovementTypeLabel(mov.type).toUpperCase()}
                        {mov.receiptNumber ? ` · ${mov.receiptNumber}` : ''}
                        {mov.status === 'ANULADO' && (
                          <span className="text-[#FF5C70] ml-2">· ANULADO</span>
                        )}
                      </p>
                      <p className="text-sm font-semibold text-white truncate mt-0.5">
                        {mov.workerName ? `${mov.workerName} · ` : ''}
                        {mov.productName} —{' '}
                        <span className="tabular-nums">
                          {mov.quantity} {mov.productUnit}
                        </span>
                      </p>
                      <p className="text-xs text-[#D3D6DB] mt-0.5">
                        {mov.reason || 'Movimiento de almacén'} · Responsable: {mov.responsibleName}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-13 sm:pl-0">
                    <div className="text-left sm:text-right">
                      <p className="text-xs font-mono-data text-white tabular-nums">
                        {formatDateEs(mov.movementDate)}
                      </p>
                      <p className="text-[11px] text-[#D3D6DB] tabular-nums">
                        {formatTimeEs(mov.movementDate)}
                      </p>
                    </div>
                    {linkedDelivery ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-white bg-[#C8102E] px-2.5 py-1 rounded-lg">
                        <FileText className="w-3.5 h-3.5" />
                        Acta PDF
                      </span>
                    ) : isIntake && onOpenMovementPdf ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-white bg-[#C8102E] px-2.5 py-1 rounded-lg">
                        <FileText className="w-3.5 h-3.5" />
                        Ver PDF
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
