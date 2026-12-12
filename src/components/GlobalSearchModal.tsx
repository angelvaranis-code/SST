import React, { useMemo, useState } from 'react';
import { Boxes, FileText, Search, Users, X } from 'lucide-react';
import { Delivery, Movement, Product, ViewId, Worker } from '../types';
import { formatDateEs } from '../utils/imageUtils';

interface GlobalSearchModalProps {
  products: Product[];
  workers: Worker[];
  movements: Movement[];
  deliveries: Delivery[];
  onClose: () => void;
  onNavigate: (view: ViewId) => void;
  onOpenDelivery: (delivery: Delivery) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  products,
  workers,
  movements,
  deliveries,
  onClose,
  onNavigate,
  onOpenDelivery,
}) => {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<'TODO' | 'PRODUCTOS' | 'PERSONAL' | 'ACTAS'>('TODO');

  const queryText = q.trim().toLowerCase();

  const results = useMemo(() => {
    const prodMatches =
      scope === 'TODO' || scope === 'PRODUCTOS'
        ? products
            .filter(
              (p) =>
                !queryText ||
                p.name.toLowerCase().includes(queryText) ||
                (p.sku || p.code).toLowerCase().includes(queryText) ||
                p.code.toLowerCase().includes(queryText) ||
                (p.supplierName || '').toLowerCase().includes(queryText) ||
                (p.brand || '').toLowerCase().includes(queryText) ||
                (p.model || '').toLowerCase().includes(queryText) ||
                p.category.toLowerCase().includes(queryText),
            )
            .slice(0, 6)
        : [];

    const workerMatches =
      scope === 'TODO' || scope === 'PERSONAL'
        ? workers
            .filter(
              (w) =>
                !queryText ||
                w.fullName.toLowerCase().includes(queryText) ||
                w.code.toLowerCase().includes(queryText) ||
                w.area.toLowerCase().includes(queryText) ||
                w.position.toLowerCase().includes(queryText),
            )
            .slice(0, 6)
        : [];

    const deliveryMatches =
      scope === 'TODO' || scope === 'ACTAS'
        ? deliveries
            .filter(
              (d) =>
                !queryText ||
                d.actaNumber.toLowerCase().includes(queryText) ||
                d.workerName.toLowerCase().includes(queryText) ||
                d.productName.toLowerCase().includes(queryText) ||
                d.productCode.toLowerCase().includes(queryText),
            )
            .slice(0, 6)
        : [];

    const movMatches =
      scope === 'TODO'
        ? movements
            .filter(
              (m) =>
                !queryText ||
                m.movementNumber.toLowerCase().includes(queryText) ||
                m.productName.toLowerCase().includes(queryText) ||
                m.productCode.toLowerCase().includes(queryText) ||
                (m.workerName || '').toLowerCase().includes(queryText),
            )
            .slice(0, 5)
        : [];

    return { prodMatches, workerMatches, deliveryMatches, movMatches };
  }, [q, scope, products, workers, deliveries, movements, queryText]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[94] bg-black/75 backdrop-blur-sm flex items-start justify-center p-4 pt-14 sm:pt-20"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-3xl bg-[#3B4048] border border-[#626A75] overflow-hidden shadow-2xl"
      >
        <div className="p-4 border-b border-[#626A75] flex items-center gap-3">
          <Search className="w-5 h-5 text-[#E31B36] shrink-0" />
          <input
            autoFocus
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar productos, SKU, proveedores, trabajadores, áreas, movimientos o actas..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none"
          />
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 py-2 border-b border-[#626A75] flex items-center gap-1.5 bg-[#30343B]">
          {(['TODO', 'PRODUCTOS', 'PERSONAL', 'ACTAS'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setScope(s)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                scope === s ? 'bg-[#C8102E] text-white' : 'text-[#D3D6DB] hover:text-white'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-4 space-y-5">
          {results.prodMatches.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D3D6DB]">
                Productos
              </p>
              {results.prodMatches.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onNavigate('inventory');
                    onClose();
                  }}
                  className="w-full text-left rounded-xl px-3 py-2.5 hover:bg-[#454B54] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Boxes className="w-4 h-4 text-[#E31B36] shrink-0" />
                    <span className="font-mono-data text-xs text-[#E31B36] font-semibold">{p.sku || p.code}</span>
                    <span className="text-sm text-white truncate">{p.name}</span>
                  </div>
                  <span className="text-xs text-[#D3D6DB] tabular-nums shrink-0">
                    {p.stock} {p.unit}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.workerMatches.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D3D6DB]">
                Personal
              </p>
              {results.workerMatches.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    onNavigate('workers');
                    onClose();
                  }}
                  className="w-full text-left rounded-xl px-3 py-2.5 hover:bg-[#454B54] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Users className="w-4 h-4 text-white shrink-0" />
                    <span className="font-mono-data text-xs text-[#E31B36] font-semibold">{w.code}</span>
                    <span className="text-sm text-white truncate">{w.fullName}</span>
                  </div>
                  <span className="text-xs text-[#D3D6DB] truncate">
                    {w.position} · {w.area}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.deliveryMatches.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D3D6DB]">
                Actas PDF de entrega
              </p>
              {results.deliveryMatches.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    onOpenDelivery(d);
                    onClose();
                  }}
                  className="w-full text-left rounded-xl px-3 py-2.5 hover:bg-[#454B54] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-[#E31B36] shrink-0" />
                    <span className="font-mono-data text-xs text-[#E31B36] font-semibold">{d.actaNumber}</span>
                    <span className="text-sm text-white truncate">
                      {d.workerName} · {d.productName}
                    </span>
                  </div>
                  <span className="text-xs text-[#D3D6DB] shrink-0">
                    {formatDateEs(d.deliveredAtIso)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.prodMatches.length === 0 &&
            results.workerMatches.length === 0 &&
            results.deliveryMatches.length === 0 && (
              <p className="text-sm text-[#D3D6DB] text-center py-8">
                No se encontraron coincidencias para "{q}".
              </p>
            )}
        </div>
      </div>
    </div>
  );
};
