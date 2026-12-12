import React, { useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Delivery,
  hasUserPermission,
  isAdminAccount,
  Movement,
  Product,
  UserAccount,
  Worker,
} from '../types';
import { logDocumentAccessAudit } from '../services/inventoryService';
import { exportReportExcel } from '../utils/exportUtils';
import { formatBoliviaDateIso } from '../utils/imageUtils';
import { exportSummaryReportPdf } from '../utils/pdfGenerator';

interface ReportsViewProps {
  user: UserAccount;
  products: Product[];
  workers: Worker[];
  movements: Movement[];
  deliveries: Delivery[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  user,
  products,
  workers,
  movements,
  deliveries,
}) => {
  const [dateFrom, setDateFrom] = useState(() => `${formatBoliviaDateIso().slice(0, 7)}-01`);
  const [dateTo, setDateTo] = useState(() => formatBoliviaDateIso());
  const canViewSensitiveDoc = isAdminAccount(user) || hasUserPermission(user, 'workersWrite');

  const filteredDeliveries = useMemo(
    () =>
      deliveries.filter((d) => {
        const dt = formatBoliviaDateIso(d.deliveredAtIso);
        if (dateFrom && dt < dateFrom) return false;
        if (dateTo && dt > dateTo) return false;
        return true;
      }),
    [deliveries, dateFrom, dateTo],
  );

  const filteredMovements = useMemo(
    () =>
      movements.filter((m) => {
        if (m.status === 'ANULADO') return false;
        const dt = formatBoliviaDateIso(m.movementDate);
        if (dateFrom && dt < dateFrom) return false;
        if (dateTo && dt > dateTo) return false;
        return true;
      }),
    [movements, dateFrom, dateTo],
  );

  const metrics = useMemo(() => {
    const totalStock = products.reduce((a, p) => a + Number(p.stock || 0), 0);
    const outOfStock = products.filter((p) => p.stock <= 0).length;
    const lowStock = products.filter((p) => p.stock > 0 && p.stock <= p.minStock).length;
    const intakesQty = filteredMovements
      .filter((m) => m.type === 'INGRESO' || m.type === 'DEVOLUCION')
      .reduce((a, m) => a + Number(m.quantity || 0), 0);
    const outboundQty = filteredMovements
      .filter(
        (m) =>
          m.type === 'EGRESO' ||
          m.type === 'DOTACION' ||
          m.type === 'TRANSFERENCIA' ||
          m.type === 'DOTACION_NUEVA' ||
          m.type === 'REPOSICION_DESGASTE',
      )
      .reduce((a, m) => a + Number(m.quantity || 0), 0);
    const newDotaciones = filteredDeliveries.filter(
      (d) => d.deliveryType === 'DOTACION_NUEVA',
    ).length;
    const wearReplacements = filteredDeliveries.filter(
      (d) =>
        d.deliveryType === 'REPOSICION_DESGASTE' ||
        d.deliveryType === 'REPOSICION_DANO' ||
        d.deliveryType === 'REPOSICION_PERDIDA',
    ).length;

    return {
      totalStock,
      outOfStock,
      lowStock,
      intakesQty,
      outboundQty,
      newDotaciones,
      wearReplacements,
    };
  }, [products, filteredMovements, filteredDeliveries]);

  const byArea = useMemo(() => {
    const map = new Map<string, number>();
    filteredDeliveries.forEach((d) => {
      map.set(d.workerArea, (map.get(d.workerArea) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([area, count]) => ({ area, count }))
      .sort((a, b) => b.count - a.count);
  }, [filteredDeliveries]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { code: string; name: string; units: number }>();
    filteredDeliveries.forEach((d) => {
      const curr = map.get(d.productCode) || { code: d.productCode, name: d.productName, units: 0 };
      curr.units += Number(d.quantity || 0);
      map.set(d.productCode, curr);
    });
    return Array.from(map.values()).sort((a, b) => b.units - a.units);
  }, [filteredDeliveries]);

  const byWorker = useMemo(() => {
    const map = new Map<string, { name: string; code: string; area: string; count: number; units: number }>();
    filteredDeliveries.forEach((d) => {
      const curr = map.get(d.workerId) || {
        name: d.workerName,
        code: d.workerCode,
        area: d.workerArea,
        count: 0,
        units: 0,
      };
      curr.count += 1;
      curr.units += Number(d.quantity || 0);
      map.set(d.workerId, curr);
    });
    return Array.from(map.values()).sort((a, b) => b.units - a.units);
  }, [filteredDeliveries]);

  const pieData = [
    { name: 'Dotaciones nuevas', value: metrics.newDotaciones, color: '#C8102E' },
    { name: 'Reposiciones', value: metrics.wearReplacements, color: '#FFB84D' },
  ].filter((x) => x.value > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Reportes y estadísticas
          </h1>
          <p className="text-sm text-[#D3D6DB] mt-0.5">
            Indicadores de inventario, entregas por área, trabajador y reposiciones por desgaste
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-[#454B54] border border-[#626A75] rounded-xl px-3 py-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="bg-transparent text-xs text-white focus:outline-none"
            />
            <span className="text-[#D3D6DB] text-xs">→</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="bg-transparent text-xs text-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              exportReportExcel({
                products,
                deliveries: filteredDeliveries,
                workers,
                movements: filteredMovements,
                canViewSensitiveDoc,
              });
              logDocumentAccessAudit(
                'REPORTE_EXCEL_EXPORTADO',
                `Exportación de reporte Excel (${dateFrom} a ${dateTo}).`,
                undefined,
                user,
              ).catch(() => undefined);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-xs font-semibold text-white hover:border-[#E31B36] min-h-[42px]"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#E31B36]" />
            Excel completo
          </button>

          <button
            type="button"
            onClick={() => {
              exportSummaryReportPdf({
                periodLabel: `${dateFrom || 'Inicio'} a ${dateTo || 'Hoy'}`,
                totalProducts: products.length,
                totalUnits: metrics.totalStock,
                lowStockCount: metrics.lowStock,
                outOfStockCount: metrics.outOfStock,
                totalDeliveries: filteredDeliveries.length,
                wearReplacements: metrics.wearReplacements,
                totalIntakes: metrics.intakesQty,
                topProducts,
                areaBreakdown: byArea,
                generatedBy: user.displayName,
              });
              logDocumentAccessAudit(
                'REPORTE_PDF_EXPORTADO',
                `Descarga de reporte ejecutivo PDF (${dateFrom} a ${dateTo}).`,
                undefined,
                user,
              ).catch(() => undefined);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-[#C8102E] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#A30E26] min-h-[42px]"
          >
            <FileDown className="w-4 h-4" />
            Exportar PDF
          </button>
        </div>
      </div>

      {/* Summary Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'Stock total', val: metrics.totalStock, accent: 'text-white' },
          { label: 'Agotados', val: metrics.outOfStock, accent: 'text-[#FF5C70]' },
          { label: 'Stock bajo', val: metrics.lowStock, accent: 'text-[#FFB84D]' },
          { label: 'Ingresos (uds)', val: metrics.intakesQty, accent: 'text-white' },
          { label: 'Egresos (uds)', val: metrics.outboundQty, accent: 'text-[#D3D6DB]' },
          { label: 'Dotaciones nuevas', val: metrics.newDotaciones, accent: 'text-[#E31B36]' },
          { label: 'Reposiciones', val: metrics.wearReplacements, accent: 'text-[#FFB84D]' },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4"
          >
            <p className="text-[11px] text-[#D3D6DB]">{item.label}</p>
            <p className={`font-display text-2xl font-extrabold tabular-nums mt-1 ${item.accent}`}>
              {item.val}
            </p>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl bg-[#3B4048] border border-[#626A75] p-5">
          <h2 className="text-sm font-bold text-white mb-4">Entregas por área</h2>
          {byArea.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byArea} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#626A75" vertical={false} />
                  <XAxis dataKey="area" stroke="#D3D6DB" fontSize={11} tickLine={false} axisLine={false} />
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
                  <Bar dataKey="count" name="Entregas" fill="#C8102E" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-xs text-[#D3D6DB]">
              Sin entregas en el rango de fechas seleccionado.
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#3B4048] border border-[#626A75] p-5">
          <h2 className="text-sm font-bold text-white mb-4">Dotaciones nuevas vs. reposiciones</h2>
          {pieData.length > 0 ? (
            <div className="h-64 flex flex-col items-center justify-center">
              <ResponsiveContainer width="100%" height="85%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={4}
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#30343B',
                      borderColor: '#626A75',
                      borderRadius: '12px',
                      color: '#FFFFFF',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex items-center gap-4 text-xs">
                <span className="text-[#E31B36] font-semibold">● Dotación nueva ({metrics.newDotaciones})</span>
                <span className="text-[#FFB84D] font-semibold">● Reposición ({metrics.wearReplacements})</span>
              </div>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-xs text-[#D3D6DB]">
              Sin datos de entregas en el periodo.
            </div>
          )}
        </div>
      </div>

      {/* Breakdown tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-5">
          <h2 className="text-sm font-bold text-white mb-3">Productos más entregados</h2>
          {topProducts.length === 0 ? (
            <p className="text-xs text-[#D3D6DB]">Sin registros en el periodo.</p>
          ) : (
            <div className="divide-y divide-[#626A75] text-xs">
              {topProducts.slice(0, 10).map((p) => (
                <div key={p.code} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono-data text-[#E31B36] font-semibold mr-2">{p.code}</span>
                    <span className="text-white font-semibold">{p.name}</span>
                  </div>
                  <span className="font-bold text-white tabular-nums">{p.units} uds</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-5">
          <h2 className="text-sm font-bold text-white mb-3">Entregas por trabajador</h2>
          {byWorker.length === 0 ? (
            <p className="text-xs text-[#D3D6DB]">Sin registros en el periodo.</p>
          ) : (
            <div className="divide-y divide-[#626A75] text-xs">
              {byWorker.slice(0, 10).map((w) => (
                <div key={w.code} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-white font-semibold">{w.name}</p>
                    <p className="text-[#D3D6DB]">
                      {w.code} · {w.area}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-bold text-[#E31B36]">{w.count} actas</p>
                    <p className="text-[#D3D6DB]">{w.units} uds</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
