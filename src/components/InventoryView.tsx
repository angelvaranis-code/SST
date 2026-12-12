import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderCog,
  History,
  Lock,
  PackagePlus,
  PackageX,
  Plus,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  Category,
  hasUserPermission,
  IntakeDraft,
  IntakeEvidence,
  isAdminAccount,
  Movement,
  MovementType,
  PRODUCT_UNITS,
  Product,
  RECEIPT_DOCUMENT_TYPE_OPTIONS,
  ReceiptDocumentType,
  Supplier,
  UserAccount,
} from '../types';
import {
  createCategory,
  createNewProductWithAutoSku,
  deleteCategory,
  deleteIntakeDraft,
  extractFirestoreTimestampMs,
  findSimilarProducts,
  INCOMPLETE_INTAKE_EVIDENCE_MESSAGE,
  registerAuthorizedAdjustment,
  registerInventoryMovement,
  registerStockIntake,
  saveIntakeDraft,
  SimilarProductMatch,
  updateProduct,
  validateIntakeEvidenceInput,
} from '../services/inventoryService';
import {
  formatBoliviaDateIso,
  formatDateTimeEs,
  formatMovementTypeLabel,
  formatReceiptDocumentTypeLabel,
  getProductStatus,
} from '../utils/imageUtils';
import { downloadIntakeReceiptPdf } from '../utils/pdfGenerator';
import { PhotoInputField } from './CameraCaptureModal';

interface InventoryViewProps {
  user: UserAccount;
  products: Product[];
  categories: Category[];
  suppliers?: Supplier[];
  movements: Movement[];
  drafts?: IntakeDraft[];
  openNewModalSignal: number;
  openIntakeModalSignal: number;
  highlightedProductId?: string | null;
  onStartDeliveryForProduct: (productId: string) => void;
  onOpenMovementPdf?: (
    movement: Movement,
    product?: Product | null,
    evidence?: IntakeEvidence | null,
  ) => void;
  onCreateReplenishmentPending?: (product: Product) => void;
  onNotify: (title: string, description: string, variant: 'success' | 'warning' | 'error' | 'info') => void;
}

type CreateItemMode = 'SELECT' | 'NEW_PRODUCT' | 'EXISTING_PRODUCT';

interface GeneratedReceiptConfirmation {
  movement: Movement;
  product: Product | null;
  evidence: IntakeEvidence | null;
  title: string;
  description: string;
}

function makeOperationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '');
  }
  return `op_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  user,
  products,
  categories,
  suppliers = [],
  movements,
  drafts = [],
  openNewModalSignal,
  openIntakeModalSignal,
  highlightedProductId,
  onStartDeliveryForProduct,
  onOpenMovementPdf,
  onCreateReplenishmentPending,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('TODAS');
  const [statusFilter, setStatusFilter] = useState<
    'TODOS' | 'DISPONIBLE' | 'STOCK_BAJO' | 'AGOTADO' | 'SIN_UMBRAL'
  >('TODOS');

  const [showCreateItemModal, setShowCreateItemModal] = useState(false);
  const [createItemInitialMode, setCreateItemInitialMode] = useState<CreateItemMode>('SELECT');
  const [preselectedExistingId, setPreselectedExistingId] = useState<string | null>(null);
  const [resumingDraft, setResumingDraft] = useState<IntakeDraft | null>(null);

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [intakeProduct, setIntakeProduct] = useState<Product | null>(null);
  const [showIntakeModal, setShowIntakeModal] = useState(false);
  const [movementProduct, setMovementProduct] = useState<Product | null>(null);
  const [showMovementModal, setShowMovementModal] = useState(false);
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [showCategoriesModal, setShowCategoriesModal] = useState(false);
  const [zoomImage, setZoomImage] = useState<{ url: string; title: string } | null>(null);
  const [generatedReceipt, setGeneratedReceipt] = useState<GeneratedReceiptConfirmation | null>(
    null,
  );

  React.useEffect(() => {
    if (highlightedProductId) {
      setSearch('');
      setCategoryFilter('TODAS');
      setStatusFilter('TODOS');
      const el = document.getElementById(`product-card-${highlightedProductId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [highlightedProductId]);

  React.useEffect(() => {
    if (openNewModalSignal > 0) {
      setResumingDraft(null);
      setCreateItemInitialMode('SELECT');
      setPreselectedExistingId(null);
      setShowCreateItemModal(true);
    }
  }, [openNewModalSignal]);

  React.useEffect(() => {
    if (openIntakeModalSignal > 0) {
      setResumingDraft(null);
      setIntakeProduct(products[0] || null);
      setShowIntakeModal(true);
    }
  }, [openIntakeModalSignal, products]);

  const canOperate = hasUserPermission(user, 'inventoryWrite');
  const canDeliver = hasUserPermission(user, 'delivery');
  const isAdmin = isAdminAccount(user);

  const outOfStockAlerts = useMemo(
    () => products.filter((p) => p.stock <= 0),
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'TODAS' && p.category !== categoryFilter) return false;
      const st = getProductStatus(p.stock, p.minStock, p.minStockConfigured);
      if (statusFilter !== 'TODOS' && st !== statusFilter) return false;
      if (!q) return true;
      const sku = (p.sku || p.code).toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        sku.includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.supplierName || '').toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        (p.model || '').toLowerCase().includes(q) ||
        (p.location || '').toLowerCase().includes(q) ||
        (p.rackNumber || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, statusFilter]);

  const handleResumeDraft = (draft: IntakeDraft) => {
    setResumingDraft(draft);
    if (draft.operationSubtype === 'REPOSICION_STOCK' && draft.productId) {
      setCreateItemInitialMode('EXISTING_PRODUCT');
      setPreselectedExistingId(draft.productId);
    } else {
      setCreateItemInitialMode('NEW_PRODUCT');
      setPreselectedExistingId(null);
    }
    setShowCreateItemModal(true);
  };

  const handleDeleteDraft = async (draft: IntakeDraft) => {
    try {
      await deleteIntakeDraft(draft.id);
      onNotify('Borrador eliminado', 'El borrador pendiente fue descartado.', 'info');
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : 'No se pudo eliminar', 'error');
    }
  };

  const handleReceiptConfirmed = (conf: GeneratedReceiptConfirmation) => {
    onNotify(conf.title, conf.description, 'success');
    setGeneratedReceipt(conf);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Inventario de productos
          </h1>
          <p className="text-sm text-[#D3D6DB] mt-0.5">
            Control de existencias, SKU automático SST, evidencias obligatorias y comprobantes PDF
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canOperate && (
            <>
              <button
                type="button"
                onClick={() => setShowCategoriesModal(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-xs font-semibold text-white hover:border-[#C8102E] transition min-h-[44px]"
              >
                <FolderCog className="w-4 h-4 text-[#E31B36]" />
                Categorías
              </button>
              <button
                type="button"
                onClick={() => {
                  setMovementProduct(products[0] || null);
                  setShowMovementModal(true);
                }}
                disabled={products.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-xs font-semibold text-white hover:border-[#C8102E] disabled:opacity-50 transition min-h-[44px]"
              >
                <ArrowLeftRight className="w-4 h-4 text-[#E31B36]" />
                Registrar movimiento
              </button>
              <button
                type="button"
                onClick={() => {
                  setResumingDraft(null);
                  setIntakeProduct(products[0] || null);
                  setShowIntakeModal(true);
                }}
                disabled={products.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-xs font-semibold text-white hover:border-[#C8102E] disabled:opacity-50 transition min-h-[44px]"
              >
                <ArrowDownLeft className="w-4 h-4 text-[#E31B36]" />
                Ingresar stock
              </button>
              <button
                type="button"
                onClick={() => {
                  setResumingDraft(null);
                  setCreateItemInitialMode('SELECT');
                  setPreselectedExistingId(null);
                  setShowCreateItemModal(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-[#C8102E] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#A30E26] transition min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                CREAR ÍTEM
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-[#D3D6DB] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, SKU, proveedor, marca, modelo, rack o ubicación..."
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/70 focus:outline-none focus:border-[#C8102E]"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
            >
              <option value="TODAS">Todas las categorías</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 flex items-center gap-1 p-1 rounded-xl bg-[#30343B] border border-[#626A75] overflow-x-auto">
            {(
              [
                { id: 'TODOS', label: 'Todos' },
                { id: 'DISPONIBLE', label: 'Disponible' },
                { id: 'STOCK_BAJO', label: 'Bajo' },
                { id: 'AGOTADO', label: 'Agotado' },
                { id: 'SIN_UMBRAL', label: 'Sin umbral' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                  statusFilter === s.id
                    ? 'bg-[#C8102E] text-white'
                    : 'text-[#D3D6DB] hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Pending Intake Drafts (BORRADOR) */}
      {canOperate && drafts.length > 0 && (
        <div className="rounded-2xl bg-[#3B4048] border border-[#FFB84D]/50 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Save className="w-4 h-4 text-[#FFB84D]" />
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wide text-[#FFB84D]">
                  Borradores pendientes de evidencias ({drafts.length})
                </p>
                <p className="text-[11px] text-[#D3D6DB]">
                  Los borradores no modifican el stock hasta adjuntar ambas fotografías y confirmar.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {drafts.map((d) => (
              <div
                key={d.id}
                className="rounded-xl bg-[#30343B] border border-[#626A75] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-mono-data font-bold text-[#FFB84D]">
                    BORRADOR ·{' '}
                    {d.operationSubtype === 'REPOSICION_STOCK' ? 'REPOSICIÓN' : 'PRODUCTO NUEVO'}
                  </p>
                  <p className="text-xs font-bold text-white truncate mt-0.5">
                    {d.payload?.productSku ? `${d.payload.productSku} · ` : ''}
                    {d.payload?.productName || d.title}
                  </p>
                  <p className="text-[11px] text-[#D3D6DB] mt-0.5">
                    Cant: {d.payload?.quantity ?? '0'} · Guardado por {d.createdByName}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleResumeDraft(d)}
                    className="px-3 py-1.5 rounded-lg bg-[#C8102E] text-white text-xs font-bold hover:bg-[#A30E26]"
                  >
                    Continuar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteDraft(d)}
                    title="Eliminar borrador"
                    className="p-1.5 rounded-lg bg-[#454B54] border border-[#626A75] text-[#D3D6DB] hover:text-[#FF5C70]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Urgent Out-of-Stock Alert Strip */}
      {outOfStockAlerts.length > 0 && (
        <div className="rounded-2xl bg-[#FF5C70]/10 border border-[#FF5C70]/50 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <PackageX className="w-5 h-5 text-[#FF5C70] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wide text-[#FF5C70]">
                Alerta de productos agotados ({outOfStockAlerts.length})
              </p>
              <p className="text-xs text-[#D3D6DB] mt-0.5">
                {outOfStockAlerts
                  .slice(0, 3)
                  .map((p) => `${p.sku || p.code} (${p.name})`)
                  .join(' · ')}
                {outOfStockAlerts.length > 3 ? ` y ${outOfStockAlerts.length - 3} más` : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setStatusFilter('AGOTADO')}
              className="px-3 py-1.5 rounded-xl bg-[#454B54] border border-[#FF5C70]/50 text-xs font-bold text-white hover:border-[#FF5C70]"
            >
              Ver agotados
            </button>
            {onCreateReplenishmentPending && outOfStockAlerts[0] && (
              <button
                type="button"
                onClick={() => onCreateReplenishmentPending(outOfStockAlerts[0])}
                className="px-3 py-1.5 rounded-xl bg-[#C8102E] text-white text-xs font-extrabold hover:bg-[#A30E26]"
              >
                Crear pendiente de reposición
              </button>
            )}
          </div>
        </div>
      )}

      {/* Product Grid */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-3xl bg-[#3B4048] border border-dashed border-[#626A75] p-10 text-center space-y-3">
          <Boxes className="w-10 h-10 text-[#D3D6DB] mx-auto" />
          <h3 className="font-display text-lg font-bold text-white">No se encontraron productos</h3>
          <p className="text-sm text-[#D3D6DB] max-w-md mx-auto">
            {products.length === 0
              ? 'Utiliza el botón CREAR ÍTEM para registrar un producto nuevo con SKU automático o cargar existencias.'
              : 'Ajusta la búsqueda o los filtros para visualizar otros productos del inventario.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredProducts.map((product) => {
            const sku = product.sku || product.code;
            const health = getProductStatus(product.stock, product.minStock, product.minStockConfigured);
            const isHighlighted = highlightedProductId === product.id;
            const statusConfig = {
              DISPONIBLE: {
                label: 'Disponible',
                color: 'text-white',
                icon: <CheckCircle2 className="w-3.5 h-3.5 text-white shrink-0" />,
              },
              STOCK_BAJO: {
                label: 'Stock bajo',
                color: 'text-[#FFB84D]',
                icon: <AlertTriangle className="w-3.5 h-3.5 text-[#FFB84D] shrink-0" />,
              },
              AGOTADO: {
                label: 'Agotado',
                color: 'text-[#FF5C70]',
                icon: <PackageX className="w-3.5 h-3.5 text-[#FF5C70] shrink-0" />,
              },
              SIN_UMBRAL: {
                label: 'Sin umbral configurado',
                color: 'text-[#D3D6DB]',
                icon: <AlertTriangle className="w-3.5 h-3.5 text-[#D3D6DB] shrink-0" />,
              },
            }[health];

            return (
              <article
                id={`product-card-${product.id}`}
                key={product.id}
                className={`rounded-2xl bg-[#454B54] border overflow-hidden flex flex-col justify-between transition ${
                  isHighlighted
                    ? 'border-[#C8102E] ring-2 ring-[#C8102E]/40'
                    : health === 'AGOTADO'
                    ? 'border-[#FF5C70]/60'
                    : 'border-[#626A75]'
                }`}
              >
                <div>
                  {/* Product Photo */}
                  <div className="relative aspect-[4/3] bg-[#30343B] overflow-hidden group">
                    {product.photoDataUrl ? (
                      <>
                        <img
                          src={product.photoDataUrl}
                          alt={product.name}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setZoomImage({ url: product.photoDataUrl!, title: `${sku} · ${product.name}` })
                          }
                          aria-label={`Ampliar foto de ${product.name}`}
                          className="absolute top-3 right-3 p-2 rounded-xl bg-[#30343B]/85 border border-[#626A75] text-white hover:border-[#C8102E] transition"
                        >
                          <ZoomIn className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-[#D3D6DB] gap-2 bg-gradient-to-br from-[#3B4048] to-[#30343B]">
                        <Boxes className="w-10 h-10 text-[#626A75]" />
                        <span className="text-xs font-mono-data">{sku}</span>
                      </div>
                    )}

                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#30343B] via-[#30343B]/80 to-transparent px-4 py-3 flex items-end justify-between gap-2">
                      <span className="font-mono-data text-xs font-bold text-white bg-[#C8102E] px-2 py-0.5 rounded">
                        {sku}
                      </span>
                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        {statusConfig.icon}
                        <span className={statusConfig.color}>{statusConfig.label}</span>
                      </div>
                    </div>
                  </div>

                  {/* Card Info */}
                  <div className="p-4 space-y-3">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-base font-bold text-white leading-snug">
                          {product.name}
                        </h3>
                        {canOperate && (
                          <button
                            type="button"
                            onClick={() => setEditingProduct(product)}
                            title="Editar ficha de producto (SKU bloqueado)"
                            className="text-[#D3D6DB] hover:text-white p-1.5 rounded-lg shrink-0"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-[#D3D6DB] mt-1">
                        {product.category}
                        {product.subcategory ? ` · ${product.subcategory}` : ''} · {product.unit}
                        {product.location ? ` · ${product.location}` : ''}
                        {product.rackNumber ? ` · Rack ${product.rackNumber}` : ''}
                      </p>
                      {(product.supplierName || product.brand || product.model) && (
                        <p className="text-[11px] text-[#D3D6DB] mt-0.5 truncate">
                          {[
                            product.supplierName ? `Prov: ${product.supplierName}` : null,
                            product.brand ? `Marca: ${product.brand}` : null,
                            product.model ? `Mod: ${product.model}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#626A75]">
                      <div>
                        <p className="text-[11px] text-[#D3D6DB]">Stock actual</p>
                        <p
                          className={`font-display text-2xl font-extrabold tabular-nums ${statusConfig.color}`}
                        >
                          {product.stock}{' '}
                          <span className="text-xs font-normal text-[#D3D6DB]">{product.unit}</span>
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#D3D6DB]">Stock mínimo</p>
                        <p className="font-display text-lg font-bold text-white tabular-nums mt-0.5">
                          {product.minStock}{' '}
                          <span className="text-xs font-normal text-[#D3D6DB]">{product.unit}</span>
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Actions */}
                <div className="px-4 pb-4 pt-1 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={!canOperate}
                    onClick={() => {
                      setIntakeProduct(product);
                      setShowIntakeModal(true);
                    }}
                    className="rounded-xl bg-[#3B4048] border border-[#626A75] py-2.5 px-2 text-xs font-semibold text-white hover:border-[#C8102E] disabled:opacity-40 transition flex items-center justify-center gap-1 min-h-[42px]"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5 text-[#E31B36]" />
                    Ingresar
                  </button>
                  <button
                    type="button"
                    disabled={!canDeliver || product.stock <= 0}
                    onClick={() => onStartDeliveryForProduct(product.id)}
                    className="rounded-xl bg-[#C8102E] py-2.5 px-2 text-xs font-bold text-white hover:bg-[#A30E26] disabled:opacity-40 transition flex items-center justify-center gap-1 min-h-[42px]"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    Entregar
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryProduct(product)}
                    className="rounded-xl bg-[#3B4048] border border-[#626A75] py-2.5 px-2 text-xs font-semibold text-[#D3D6DB] hover:text-white hover:border-[#C8102E] transition flex items-center justify-center gap-1 min-h-[42px]"
                  >
                    <History className="w-3.5 h-3.5" />
                    Historial
                  </button>
                </div>

                {(health === 'AGOTADO' || health === 'STOCK_BAJO') && onCreateReplenishmentPending && (
                  <div className="px-4 pb-2">
                    <button
                      type="button"
                      onClick={() => onCreateReplenishmentPending(product)}
                      className={`w-full py-2 px-3 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 border transition ${
                        health === 'AGOTADO'
                          ? 'bg-[#FF5C70]/15 border-[#FF5C70]/50 text-[#FF5C70] hover:bg-[#FF5C70] hover:text-white'
                          : 'bg-[#FFB84D]/15 border-[#FFB84D]/50 text-[#FFB84D] hover:bg-[#FFB84D] hover:text-[#30343B]'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Crear pendiente de reposición
                    </button>
                  </div>
                )}

                {isAdmin && (
                  <div className="px-4 pb-3">
                    <button
                      type="button"
                      onClick={() => setAdjustProduct(product)}
                      className="w-full py-1.5 text-[11px] font-medium text-[#D3D6DB] hover:text-[#FFB84D] flex items-center justify-center gap-1.5 transition"
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      Ajuste autorizado de stock
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Modal: CREAR ÍTEM (2-Option Flow) */}
      {showCreateItemModal && (
        <CreateItemFlowModal
          user={user}
          products={products}
          categories={categories}
          suppliers={suppliers}
          initialMode={createItemInitialMode}
          preselectedProductId={preselectedExistingId}
          resumingDraft={resumingDraft}
          onClose={() => {
            setShowCreateItemModal(false);
            setResumingDraft(null);
          }}
          onSuccess={(title, desc, receiptInfo) => {
            setShowCreateItemModal(false);
            setResumingDraft(null);
            if (receiptInfo) {
              handleReceiptConfirmed({
                movement: receiptInfo.movement,
                product: receiptInfo.product,
                evidence: receiptInfo.evidence,
                title,
                description: desc,
              });
            } else {
              onNotify(title, desc, 'success');
            }
          }}
          onDraftSaved={(msg) => {
            onNotify('Borrador guardado', msg, 'info');
            setShowCreateItemModal(false);
            setResumingDraft(null);
          }}
          onError={(err) => onNotify('No se pudo completar la operación', err, 'error')}
        />
      )}

      {/* Modal: Editar Producto (SKU locked) */}
      {editingProduct && (
        <EditProductModal
          user={user}
          categories={categories}
          suppliers={suppliers}
          existing={editingProduct}
          onClose={() => setEditingProduct(null)}
          onSaved={(msg) => {
            onNotify(msg, 'El inventario ha sido actualizado correctamente.', 'success');
            setEditingProduct(null);
          }}
          onError={(err) => onNotify('No se pudo actualizar el producto', err, 'error')}
        />
      )}

      {/* Modal: Registrar Ingreso / Reposición de Stock */}
      {showIntakeModal && (
        <StockIntakeModal
          user={user}
          products={products}
          suppliers={suppliers}
          initialProduct={intakeProduct}
          onClose={() => setShowIntakeModal(false)}
          onSuccess={(title, desc, receiptInfo) => {
            setShowIntakeModal(false);
            handleReceiptConfirmed({
              movement: receiptInfo.movement,
              product: receiptInfo.product,
              evidence: receiptInfo.evidence,
              title,
              description: desc,
            });
          }}
          onDraftSaved={(msg) => {
            onNotify('Borrador guardado', msg, 'info');
            setShowIntakeModal(false);
          }}
          onError={(err) => onNotify('Error al registrar ingreso', err, 'error')}
        />
      )}

      {/* Modal: Registrar Movimiento de Inventario */}
      {showMovementModal && (
        <InventoryMovementModal
          user={user}
          products={products}
          suppliers={suppliers}
          initialProduct={movementProduct}
          onClose={() => setShowMovementModal(false)}
          onSuccess={(title, desc, receiptInfo) => {
            setShowMovementModal(false);
            if (receiptInfo) {
              handleReceiptConfirmed({
                movement: receiptInfo.movement,
                product: receiptInfo.product,
                evidence: receiptInfo.evidence,
                title,
                description: desc,
              });
            } else {
              onNotify(title, desc, 'success');
            }
          }}
          onError={(err) => onNotify('Error al registrar movimiento', err, 'error')}
        />
      )}

      {/* Modal: Historial del Producto */}
      {historyProduct && (
        <ProductHistoryModal
          product={historyProduct}
          movements={movements.filter((m) => m.productId === historyProduct.id)}
          onOpenMovementPdf={onOpenMovementPdf}
          onNotify={onNotify}
          onClose={() => setHistoryProduct(null)}
        />
      )}

      {/* Modal: Post-Save Receipt Confirmation (VER PDF / GUARDAR PDF) */}
      {generatedReceipt && (
        <div className="fixed inset-0 z-[91] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-[#3B4048] border border-[#626A75] overflow-hidden shadow-2xl">
            <div className="px-6 py-4 bg-[#C8102E] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <div>
                  <p className="text-[11px] font-mono-data font-bold uppercase tracking-wider">
                    Comprobante generado automáticamente
                  </p>
                  <h3 className="font-display text-base font-extrabold">
                    {generatedReceipt.movement.receiptNumber ||
                      generatedReceipt.movement.movementNumber}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGeneratedReceipt(null)}
                className="p-1.5 rounded-lg bg-[#30343B]/60 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <p className="text-sm font-bold text-white">{generatedReceipt.title}</p>
                <p className="text-xs text-[#D3D6DB] mt-1">{generatedReceipt.description}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#30343B] border border-[#626A75] p-3.5 text-xs">
                <div>
                  <p className="text-[#D3D6DB]">SKU / Producto</p>
                  <p className="font-bold text-white mt-0.5 truncate">
                    {generatedReceipt.movement.productCode} · {generatedReceipt.movement.productName}
                  </p>
                </div>
                <div>
                  <p className="text-[#D3D6DB]">Stock actualizado</p>
                  <p className="font-bold text-[#E31B36] tabular-nums mt-0.5">
                    {generatedReceipt.movement.previousStock} → {generatedReceipt.movement.newStock}{' '}
                    {generatedReceipt.movement.productUnit}
                  </p>
                </div>
                <div>
                  <p className="text-[#D3D6DB]">Documento respaldo</p>
                  <p className="font-semibold text-white mt-0.5">
                    {formatReceiptDocumentTypeLabel(generatedReceipt.movement.documentType)}{' '}
                    {generatedReceipt.movement.documentNoNumber
                      ? '(Sin numeración)'
                      : generatedReceipt.movement.documentNumber || ''}
                  </p>
                </div>
                <div>
                  <p className="text-[#D3D6DB]">Archivo PDF</p>
                  <p className="font-mono-data text-[11px] text-white mt-0.5 truncate">
                    {generatedReceipt.movement.receiptPdfFilename || 'Comprobante.pdf'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setGeneratedReceipt(null)}
                  className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white min-h-[42px]"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const fname = await downloadIntakeReceiptPdf({
                        movement: generatedReceipt.movement,
                        product: generatedReceipt.product,
                        evidence: generatedReceipt.evidence,
                      });
                      onNotify('Comprobante descargado', fname, 'success');
                    } catch (err) {
                      onNotify(
                        'Error al descargar',
                        err instanceof Error ? err.message : 'Error',
                        'error',
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#C8102E] text-xs font-bold text-white min-h-[42px]"
                >
                  <Download className="w-4 h-4" />
                  GUARDAR PDF
                </button>
                {onOpenMovementPdf && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = generatedReceipt;
                      setGeneratedReceipt(null);
                      onOpenMovementPdf(target.movement, target.product, target.evidence);
                    }}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] text-xs font-extrabold text-white min-h-[42px]"
                  >
                    <Eye className="w-4 h-4" />
                    VER PDF
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Ajuste Autorizado (Admin) */}
      {adjustProduct && (
        <AuthorizedAdjustmentModal
          user={user}
          product={adjustProduct}
          onClose={() => setAdjustProduct(null)}
          onSuccess={(desc) => {
            onNotify('Ajuste autorizado aplicado', desc, 'success');
            setAdjustProduct(null);
          }}
          onError={(err) => onNotify('Error en ajuste autorizado', err, 'error')}
        />
      )}

      {/* Modal: Administrar Categorías */}
      {showCategoriesModal && (
        <CategoriesModal
          user={user}
          categories={categories}
          onClose={() => setShowCategoriesModal(false)}
          onNotify={onNotify}
        />
      )}

      {/* Zoom Lightbox */}
      {zoomImage && (
        <div
          onClick={() => setZoomImage(null)}
          className="fixed inset-0 z-[98] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-3xl w-full relative" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-white">{zoomImage.title}</p>
              <button
                type="button"
                onClick={() => setZoomImage(null)}
                className="text-[#D3D6DB] hover:text-white p-1"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            <img
              src={zoomImage.url}
              alt={zoomImage.title}
              className="w-full max-h-[80vh] object-contain rounded-2xl border border-[#626A75]"
            />
          </div>
        </div>
      )}
    </div>
  );
};

/* --- Supplier Smart Autocomplete Input --- */
const SupplierAutocompleteField: React.FC<{
  label?: string;
  value: string;
  onChange: (val: string) => void;
  suppliers: Supplier[];
  placeholder?: string;
}> = ({
  label = 'Proveedor',
  value,
  onChange,
  suppliers,
  placeholder = 'Escribe o selecciona un proveedor...',
}) => {
  const [focused, setFocused] = useState(false);

  const suggestions = useMemo(() => {
    const q = value.trim().toLowerCase();
    const list = suppliers.filter((s) => s.active !== false);
    if (!q) return list.slice(0, 6);
    return list.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 6);
  }, [suppliers, value]);

  return (
    <div className="relative">
      <label className="block text-xs font-semibold text-white mb-1.5">{label}</label>
      <input
        type="text"
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 160)}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
      />
      {focused && suggestions.length > 0 && (
        <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl bg-[#30343B] border border-[#626A75] shadow-xl max-h-44 overflow-y-auto divide-y divide-[#626A75]/60">
          {suggestions.map((s) => (
            <button
              key={s.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(s.name);
                setFocused(false);
              }}
              className="w-full text-left px-3 py-2 text-xs text-white hover:bg-[#454B54] flex items-center justify-between"
            >
              <span>{s.name}</span>
              <span className="text-[10px] text-[#E31B36] font-bold">Guardado</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/* --- Shared Document & Dual Photographic Evidence Subform --- */
const IntakeDocumentAndPhotoSection: React.FC<{
  sectorArea: string;
  onSectorAreaChange: (val: string) => void;
  rackNumber: string;
  onRackNumberChange: (val: string) => void;
  documentType: ReceiptDocumentType;
  onDocumentTypeChange: (val: ReceiptDocumentType) => void;
  documentNumber: string;
  onDocumentNumberChange: (val: string) => void;
  documentNoNumber: boolean;
  onDocumentNoNumberChange: (val: boolean) => void;
  documentDate: string;
  onDocumentDateChange: (val: string) => void;
  productPhotoDataUrl?: string;
  onProductPhotoChange: (val?: string) => void;
  documentPhotoDataUrl?: string;
  onDocumentPhotoChange: (val?: string) => void;
  requireDualPhotos: boolean;
  validationError: string | null;
}> = ({
  sectorArea,
  onSectorAreaChange,
  rackNumber,
  onRackNumberChange,
  documentType,
  onDocumentTypeChange,
  documentNumber,
  onDocumentNumberChange,
  documentNoNumber,
  onDocumentNoNumberChange,
  documentDate,
  onDocumentDateChange,
  productPhotoDataUrl,
  onProductPhotoChange,
  documentPhotoDataUrl,
  onDocumentPhotoChange,
  requireDualPhotos,
  validationError,
}) => {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-white mb-1.5">Sector o área</label>
          <input
            type="text"
            value={sectorArea}
            onChange={(e) => onSectorAreaChange(e.target.value)}
            placeholder="Ej. Almacén Central / Seguridad Industrial"
            className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-white mb-1.5">
            Número de rack (opcional)
          </label>
          <input
            type="text"
            value={rackNumber}
            onChange={(e) => onRackNumberChange(e.target.value)}
            placeholder="Ej. R-04 / Estante B"
            className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
          />
        </div>
      </div>

      {/* Document Backing Metadata */}
      <div className="rounded-2xl bg-[#30343B] border border-[#626A75] p-4 space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-[#E31B36]" />
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-white">
            Documentación de respaldo obligatoria
          </h4>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              Tipo de documento <span className="text-[#E31B36]">*</span>
            </label>
            <select
              value={documentType}
              onChange={(e) => onDocumentTypeChange(e.target.value as ReceiptDocumentType)}
              className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#C8102E]"
            >
              {RECEIPT_DOCUMENT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              Número de documento {!documentNoNumber && <span className="text-[#E31B36]">*</span>}
            </label>
            <input
              type="text"
              disabled={documentNoNumber}
              value={documentNoNumber ? '' : documentNumber}
              onChange={(e) => onDocumentNumberChange(e.target.value)}
              placeholder={documentNoNumber ? 'Documento sin numeración' : 'Ej. FAC-004192'}
              className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2.5 text-xs text-white disabled:opacity-50 focus:outline-none focus:border-[#C8102E]"
            />
            <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-[#D3D6DB] cursor-pointer">
              <input
                type="checkbox"
                checked={documentNoNumber}
                onChange={(e) => onDocumentNoNumberChange(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#C8102E]"
              />
              Documento sin numeración
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              Fecha del documento <span className="text-[#E31B36]">*</span>
            </label>
            <input
              type="date"
              value={documentDate}
              onChange={(e) => onDocumentDateChange(e.target.value)}
              className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#C8102E]"
            />
          </div>
        </div>
      </div>

      {/* Dual Mandatory Photographs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <PhotoInputField
          label="FOTOGRAFÍA 01: PRODUCTO RECIBIDO"
          required={requireDualPhotos}
          helperText={
            requireDualPhotos
              ? 'Obligatoria. Imagen clara del producto físico recibido.'
              : 'Recomendada para catálogo. Obligatoria al ingresar stock > 0.'
          }
          value={productPhotoDataUrl}
          onChange={onProductPhotoChange}
        />

        <PhotoInputField
          label="FOTOGRAFÍA 02: FACTURA, RECIBO O DOCUMENTO DE RESPALDO"
          required={requireDualPhotos}
          helperText={
            requireDualPhotos
              ? 'Obligatoria. Fotografía nítida de factura, recibo o nota de recepción.'
              : 'Obligatoria al registrar ingreso inicial de stock > 0.'
          }
          value={documentPhotoDataUrl}
          onChange={onDocumentPhotoChange}
        />
      </div>

      {validationError && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FF5C70]/15 border-2 border-[#FF5C70] p-4 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-[#FF5C70] shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#FF5C70]">
              REGISTRO INCOMPLETO
            </p>
            <p className="text-xs text-white mt-0.5 leading-relaxed">{validationError}</p>
          </div>
        </div>
      )}
    </div>
  );
};

/* --- Modal: CREAR ÍTEM (2-Option Flow) --- */
interface CreateItemFlowModalProps {
  user: UserAccount;
  products: Product[];
  categories: Category[];
  suppliers: Supplier[];
  initialMode: CreateItemMode;
  preselectedProductId: string | null;
  resumingDraft: IntakeDraft | null;
  onClose: () => void;
  onSuccess: (
    title: string,
    desc: string,
    receiptInfo?: {
      movement: Movement;
      product: Product | null;
      evidence: IntakeEvidence | null;
    },
  ) => void;
  onDraftSaved: (msg: string) => void;
  onError: (err: string) => void;
}

const CreateItemFlowModal: React.FC<CreateItemFlowModalProps> = ({
  user,
  products,
  categories,
  suppliers,
  initialMode,
  preselectedProductId,
  resumingDraft,
  onClose,
  onSuccess,
  onDraftSaved,
  onError,
}) => {
  const draftPayload = resumingDraft?.payload;
  const [mode, setMode] = useState<CreateItemMode>(initialMode);
  const operationIdRef = useRef<string>(makeOperationId());

  // Option A states (prefilled if resuming draft)
  const [name, setName] = useState(draftPayload?.productName || '');
  const [description, setDescription] = useState(draftPayload?.description || '');
  const [supplierName, setSupplierName] = useState(draftPayload?.supplier || '');
  const [brand, setBrand] = useState(draftPayload?.brand || '');
  const [category, setCategory] = useState(
    draftPayload?.category || categories[0]?.name || 'Equipos de protección personal',
  );
  const [customCategory, setCustomCategory] = useState('');
  const [subcategory, setSubcategory] = useState(draftPayload?.subcategory || '');
  const [unit, setUnit] = useState(draftPayload?.unit || 'Unidades');
  const [color, setColor] = useState(draftPayload?.color || '');
  const [model, setModel] = useState(draftPayload?.model || '');
  const [presentation, setPresentation] = useState(draftPayload?.presentation || '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(
    draftPayload?.productPhotoDataUrl,
  );
  const [newDocPhotoDataUrl, setNewDocPhotoDataUrl] = useState<string | undefined>(
    draftPayload?.documentPhotoDataUrl,
  );

  const [initialStock, setInitialStock] = useState(
    draftPayload?.quantity !== undefined ? String(draftPayload.quantity) : '0',
  );
  const [minStock, setMinStock] = useState(
    draftPayload?.minStock !== undefined ? String(draftPayload.minStock) : '5',
  );
  const [minStockConfigured, setMinStockConfigured] = useState(true);
  const [targetStock, setTargetStock] = useState('');
  const [avgDailyConsumption, setAvgDailyConsumption] = useState('');
  const [leadTimeDays, setLeadTimeDays] = useState('');
  const [location, setLocation] = useState(draftPayload?.location || '');
  const [sectorArea, setSectorArea] = useState(draftPayload?.sectorArea || 'Almacén Central');
  const [rackNumber, setRackNumber] = useState(draftPayload?.rackNumber || '');
  const [entryDate, setEntryDate] = useState(draftPayload?.entryDate || (() => formatBoliviaDateIso()));
  const [documentType, setDocumentType] = useState<ReceiptDocumentType>(
    draftPayload?.documentType || 'FACTURA',
  );
  const [documentRef, setDocumentRef] = useState(draftPayload?.documentNumber || '');
  const [documentNoNumber, setDocumentNoNumber] = useState(
    Boolean(draftPayload?.documentNoNumber),
  );
  const [documentDate, setDocumentDate] = useState(
    draftPayload?.documentDate || (() => formatBoliviaDateIso()),
  );
  const [observations, setObservations] = useState(draftPayload?.observations || '');
  const [dismissedSimilarWarning, setDismissedSimilarWarning] = useState(false);

  // Option B states (prefilled if resuming restock draft)
  const [existingSearch, setExistingSearch] = useState('');
  const [selectedExistingId, setSelectedExistingId] = useState<string | null>(
    draftPayload?.productId || preselectedProductId,
  );
  const [intakeQty, setIntakeQty] = useState(
    draftPayload?.quantity !== undefined ? String(draftPayload.quantity) : '10',
  );
  const [intakeDate, setIntakeDate] = useState(
    draftPayload?.entryDate || (() => formatBoliviaDateIso()),
  );
  const [intakeSupplier, setIntakeSupplier] = useState(draftPayload?.supplier || '');
  const [intakeSectorArea, setIntakeSectorArea] = useState(
    draftPayload?.sectorArea || 'Almacén Central',
  );
  const [intakeRackNumber, setIntakeRackNumber] = useState(draftPayload?.rackNumber || '');
  const [intakeDocType, setIntakeDocType] = useState<ReceiptDocumentType>(
    draftPayload?.documentType || 'FACTURA',
  );
  const [intakeDocRef, setIntakeDocRef] = useState(draftPayload?.documentNumber || '');
  const [intakeDocNoNumber, setIntakeDocNoNumber] = useState(
    Boolean(draftPayload?.documentNoNumber),
  );
  const [intakeDocDate, setIntakeDocDate] = useState(
    draftPayload?.documentDate || (() => formatBoliviaDateIso()),
  );
  const [intakeObs, setIntakeObs] = useState(draftPayload?.observations || '');
  const [intakeProductPhoto, setIntakeProductPhoto] = useState<string | undefined>(
    draftPayload?.productPhotoDataUrl,
  );
  const [intakeDocPhoto, setIntakeDocPhoto] = useState<string | undefined>(
    draftPayload?.documentPhotoDataUrl,
  );

  const [validationError, setValidationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedUnitMeta = PRODUCT_UNITS.find((u) => u.label === unit);
  const integerOnly = selectedUnitMeta ? selectedUnitMeta.integerOnly : true;

  const similarMatches: SimilarProductMatch[] = useMemo(() => {
    if (mode !== 'NEW_PRODUCT') return [];
    return findSimilarProducts(
      { name, model, supplierName, presentation, color, unit },
      products,
    );
  }, [mode, name, model, supplierName, presentation, color, unit, products]);

  const filteredExistingProducts = useMemo(() => {
    const q = existingSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!q) return true;
      const sku = (p.sku || p.code).toLowerCase();
      return (
        sku.includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.supplierName || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.model || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      );
    });
  }, [products, existingSearch]);

  const selectedExisting = useMemo(
    () => products.find((p) => p.id === selectedExistingId) || null,
    [products, selectedExistingId],
  );

  const handleSelectExistingProduct = (prod: Product) => {
    setSelectedExistingId(prod.id);
    setIntakeSupplier(prod.supplierName || '');
    setIntakeSectorArea(prod.sectorArea || 'Almacén Central');
    setIntakeRackNumber(prod.rackNumber || '');
    setValidationError(null);
    setMode('EXISTING_PRODUCT');
  };

  const handleSaveDraftNewProduct = async () => {
    setSaving(true);
    setValidationError(null);
    try {
      const effectiveCategory =
        category === '__CUSTOM__' ? customCategory.trim() || 'Otros' : category;
      await saveIntakeDraft(
        {
          draftId: resumingDraft?.id,
          operationSubtype: 'NUEVO_INGRESO',
          title: name.trim() || 'Producto nuevo sin título',
          payload: {
            mode: 'NEW_PRODUCT',
            productName: name.trim(),
            description: description.trim(),
            supplier: supplierName.trim(),
            brand: brand.trim(),
            category: effectiveCategory,
            subcategory: subcategory.trim(),
            unit,
            color: color.trim(),
            model: model.trim(),
            presentation: presentation.trim(),
            minStock: String(minStock || '0'),
            location: location.trim(),
            rackNumber: rackNumber.trim(),
            sectorArea: sectorArea.trim(),
            quantity: String(initialStock || '0'),
            entryDate,
            documentType,
            documentNumber: documentRef.trim(),
            documentNoNumber,
            documentDate,
            observations: observations.trim(),
            productPhotoDataUrl: photoDataUrl,
            documentPhotoDataUrl: newDocPhotoDataUrl,
          },
        },
        user,
      );
      onDraftSaved('El producto se guardó en Borradores sin modificar el inventario.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo guardar el borrador.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraftExisting = async () => {
    if (!selectedExisting) return;
    setSaving(true);
    setValidationError(null);
    try {
      await saveIntakeDraft(
        {
          draftId: resumingDraft?.id,
          operationSubtype: 'REPOSICION_STOCK',
          productId: selectedExisting.id,
          title: `${selectedExisting.sku || selectedExisting.code} · ${selectedExisting.name}`,
          payload: {
            mode: 'EXISTING_PRODUCT',
            productId: selectedExisting.id,
            productSku: selectedExisting.sku || selectedExisting.code,
            productName: selectedExisting.name,
            supplier: intakeSupplier.trim(),
            location: selectedExisting.location || '',
            rackNumber: intakeRackNumber.trim(),
            sectorArea: intakeSectorArea.trim(),
            quantity: String(intakeQty || '0'),
            entryDate: intakeDate,
            documentType: intakeDocType,
            documentNumber: intakeDocRef.trim(),
            documentNoNumber: intakeDocNoNumber,
            documentDate: intakeDocDate,
            observations: intakeObs.trim(),
            productPhotoDataUrl: intakeProductPhoto,
            documentPhotoDataUrl: intakeDocPhoto,
          },
        },
        user,
      );
      onDraftSaved('La reposición quedó guardada como Borrador sin alterar el stock actual.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo guardar el borrador.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateNewProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    const initialQtyNum = Number(initialStock || 0);
    if (initialQtyNum > 0) {
      try {
        validateIntakeEvidenceInput({
          productPhotoDataUrl: photoDataUrl,
          documentPhotoDataUrl: newDocPhotoDataUrl,
          documentType,
          documentNumber: documentRef,
          documentNoNumber,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : INCOMPLETE_INTAKE_EVIDENCE_MESSAGE;
        setValidationError(msg);
        onError(msg);
        return;
      }
    }

    const effectiveCategory =
      category === '__CUSTOM__' ? customCategory.trim() || 'Otros' : category;
    setSaving(true);
    try {
      const res = await createNewProductWithAutoSku(
        {
          name,
          description,
          supplierName,
          brand,
          category: effectiveCategory,
          subcategory,
          unit,
          integerOnly,
          color,
          model,
          presentation,
          photoDataUrl,
          documentPhotoDataUrl: newDocPhotoDataUrl,
          initialStock: initialQtyNum,
          minStock: Number(minStock || 0),
          minStockConfigured: Number(minStock || 0) > 0 ? true : minStockConfigured,
          targetStock: targetStock.trim() ? Number(targetStock) : undefined,
          avgDailyConsumption: avgDailyConsumption.trim() ? Number(avgDailyConsumption) : undefined,
          leadTimeDays: leadTimeDays.trim() ? Number(leadTimeDays) : undefined,
          location,
          rackNumber,
          sectorArea,
          entryDate,
          documentType,
          documentRef,
          documentNoNumber,
          documentDate,
          observations,
          requireEvidence: initialQtyNum > 0,
          operationId: operationIdRef.current,
        },
        user,
      );
      if (resumingDraft?.id) {
        await deleteIntakeDraft(resumingDraft.id).catch(() => undefined);
      }
      onSuccess(
        `Producto creado · SKU ${res.assignedSku}`,
        res.movementNumber
          ? `Se asignó el SKU ${res.assignedSku} con stock inicial registrado (${res.receiptNumber || res.movementNumber}).`
          : `Se asignó el SKU automático e inmutable ${res.assignedSku}.`,
        res.movement
          ? {
              movement: res.movement,
              product: res.product,
              evidence: res.evidence || null,
            }
          : undefined,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo registrar el producto.';
      setValidationError(msg);
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmExistingIntake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExisting) return;
    setValidationError(null);

    try {
      validateIntakeEvidenceInput({
        productPhotoDataUrl: intakeProductPhoto,
        documentPhotoDataUrl: intakeDocPhoto,
        documentType: intakeDocType,
        documentNumber: intakeDocRef,
        documentNoNumber: intakeDocNoNumber,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : INCOMPLETE_INTAKE_EVIDENCE_MESSAGE;
      setValidationError(msg);
      onError(msg);
      return;
    }

    setSaving(true);
    try {
      const qtyNum = Number(intakeQty || 0);
      const res = await registerStockIntake(
        {
          productId: selectedExisting.id,
          quantity: qtyNum,
          dateIso: intakeDate,
          supplier: intakeSupplier,
          sectorArea: intakeSectorArea,
          rackNumber: intakeRackNumber,
          documentType: intakeDocType,
          invoiceRef: intakeDocRef,
          documentNoNumber: intakeDocNoNumber,
          documentDate: intakeDocDate,
          observations: intakeObs,
          productPhotoDataUrl: intakeProductPhoto,
          documentPhotoDataUrl: intakeDocPhoto,
          operationId: operationIdRef.current,
        },
        user,
      );
      if (resumingDraft?.id) {
        await deleteIntakeDraft(resumingDraft.id).catch(() => undefined);
      }
      onSuccess(
        `Reposición confirmada · ${res.receiptNumber}`,
        `${selectedExisting.name}: ${res.previousStock} → ${res.newStock} ${selectedExisting.unit}.`,
        {
          movement: res.movement,
          product: res.product,
          evidence: res.evidence,
        },
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo registrar el ingreso.';
      setValidationError(msg);
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-4xl max-h-[93vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Modal Header */}
        <div className="px-6 py-4 border-b border-[#626A75] flex items-center justify-between gap-3 bg-[#30343B]">
          <div className="flex items-center gap-2.5">
            <PackagePlus className="w-5 h-5 text-[#E31B36]" />
            <div>
              <h2 className="font-display text-lg font-extrabold text-white">
                {mode === 'SELECT'
                  ? 'CREAR ÍTEM — Selecciona una opción'
                  : mode === 'NEW_PRODUCT'
                  ? 'OPCIÓN A: PRODUCTO NUEVO'
                  : 'OPCIÓN B: PRODUCTO EXISTENTE'}
              </h2>
              <p className="text-[11px] text-[#D3D6DB]">
                {mode === 'SELECT'
                  ? 'Elige si vas a crear un producto nuevo con SKU automático o reponer stock a uno existente'
                  : mode === 'NEW_PRODUCT'
                  ? 'Generación automática de SKU (SST-XXXXXX) y evidencias fotográficas obligatorias al ingresar stock'
                  : 'Reposición de stock con doble fotografía obligatoria y comprobante PDF automático'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {mode !== 'SELECT' && !resumingDraft && (
              <button
                type="button"
                onClick={() => {
                  setMode('SELECT');
                  setSelectedExistingId(null);
                  setValidationError(null);
                }}
                className="px-3 py-1.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-[#D3D6DB] hover:text-white"
              >
                Cambiar opción
              </button>
            )}
            <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1.5">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* STEP 1: Mandatory 2-Option Selector */}
        {mode === 'SELECT' && (
          <div className="p-6 sm:p-8 overflow-y-auto space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <button
                type="button"
                onClick={() => setMode('NEW_PRODUCT')}
                className="text-left rounded-3xl bg-[#454B54] border-2 border-[#626A75] hover:border-[#C8102E] p-6 space-y-3 transition group"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-data text-xs font-bold text-[#E31B36]">
                    OPCIÓN A
                  </span>
                  <PackagePlus className="w-6 h-6 text-[#E31B36] group-hover:scale-110 transition" />
                </div>
                <h3 className="font-display text-xl font-extrabold text-white">
                  PRODUCTO NUEVO
                </h3>
                <p className="text-xs text-[#D3D6DB] leading-relaxed">
                  Registra un artículo nuevo con asignación automática de SKU único (<span className="font-mono-data text-white">SST-XXXXXX</span>), ubicación, rack y stock inicial con respaldo fotográfico y documental.
                </p>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white pt-1">
                  Crear producto nuevo →
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMode('EXISTING_PRODUCT')}
                className="text-left rounded-3xl bg-[#454B54] border-2 border-[#626A75] hover:border-[#C8102E] p-6 space-y-3 transition group"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-data text-xs font-bold text-[#E31B36]">
                    OPCIÓN B
                  </span>
                  <ArrowDownLeft className="w-6 h-6 text-[#E31B36] group-hover:scale-110 transition" />
                </div>
                <h3 className="font-display text-xl font-extrabold text-white">
                  PRODUCTO EXISTENTE
                </h3>
                <p className="text-xs text-[#D3D6DB] leading-relaxed">
                  Busca un producto existente por nombre, SKU, proveedor o modelo para reponer unidades con fotografía del producto, factura/recibo y comprobante PDF automático.
                </p>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white pt-1">
                  Buscar producto existente →
                </span>
              </button>
            </div>
          </div>
        )}

        {/* OPTION A: NEW PRODUCT WITH AUTO SKU */}
        {mode === 'NEW_PRODUCT' && (
          <form onSubmit={handleCreateNewProduct} className="p-6 overflow-y-auto space-y-5">
            <div className="rounded-2xl bg-[#30343B] border border-[#C8102E]/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <Lock className="w-4 h-4 text-[#E31B36]" />
                <span className="text-[#D3D6DB]">SKU automático asignado al guardar:</span>
                <span className="font-mono-data font-bold text-white bg-[#C8102E] px-2 py-0.5 rounded">
                  SST-XXXXXX
                </span>
              </div>
              <span className="text-[11px] text-[#D3D6DB]">
                Código secuencial único e inmutable
              </span>
            </div>

            {similarMatches.length > 0 && !dismissedSimilarWarning && (
              <div className="rounded-2xl bg-[#FFB84D]/12 border border-[#FFB84D]/60 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-[#FFB84D] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-[#FFB84D]">
                        Se encontró un producto similar. ¿Desea utilizar el producto existente?
                      </p>
                      <p className="text-[11px] text-[#D3D6DB] mt-0.5">
                        Evita duplicar SKUs agregando el nuevo stock directamente al ítem existente.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDismissedSimilarWarning(true)}
                    className="text-[11px] font-semibold text-[#D3D6DB] hover:text-white underline shrink-0"
                  >
                    Continuar como distinto
                  </button>
                </div>

                <div className="space-y-2">
                  {similarMatches.map(({ product: sim, reasons }) => {
                    const simSku = sim.sku || sim.code;
                    return (
                      <div
                        key={sim.id}
                        className="rounded-xl bg-[#30343B] border border-[#626A75] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white">
                            <span className="font-mono-data text-[#E31B36] mr-2">{simSku}</span>
                            {sim.name}
                          </p>
                          <p className="text-[11px] text-[#D3D6DB] mt-0.5">
                            Stock: <strong className="text-white">{sim.stock} {sim.unit}</strong>
                            {sim.supplierName ? ` · Prov: ${sim.supplierName}` : ''} · Coincidencia:{' '}
                            {reasons.join(', ')}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectExistingProduct(sim)}
                          className="px-3 py-1.5 rounded-xl bg-[#C8102E] text-white text-xs font-bold hover:bg-[#A30E26] shrink-0"
                        >
                          Usar {simSku}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Datos principales */}
            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#E31B36]">
                1. Datos principales del producto
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">
                    Nombre del producto <span className="text-[#E31B36]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setDismissedSimilarWarning(false);
                    }}
                    placeholder="Ej. Botas dieléctricas puntera compuesta"
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>

                <SupplierAutocompleteField
                  label="Proveedor (manual o sugerido)"
                  value={supplierName}
                  onChange={setSupplierName}
                  suppliers={suppliers}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">
                    Categoría <span className="text-[#E31B36]">*</span>
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                    <option value="__CUSTOM__">+ Otra categoría (escribir manual)</option>
                  </select>
                  {category === '__CUSTOM__' && (
                    <input
                      type="text"
                      required
                      value={customCategory}
                      onChange={(e) => setCustomCategory(e.target.value)}
                      placeholder="Nombre de categoría..."
                      className="mt-2 w-full rounded-xl bg-[#30343B] border border-[#C8102E] px-3 py-2 text-xs text-white"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">Subcategoría</label>
                  <input
                    type="text"
                    value={subcategory}
                    onChange={(e) => setSubcategory(e.target.value)}
                    placeholder="Ej. Protección dieléctrica"
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">
                    Unidad de medida <span className="text-[#E31B36]">*</span>
                  </label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  >
                    {PRODUCT_UNITS.map((u) => (
                      <option key={u.label} value={u.label}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">Marca</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="Ej. 3M / MSA"
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">Modelo</label>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="Ej. V-Gard 500"
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">Color / variante</label>
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    placeholder="Ej. Negro / Talla 42"
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">Presentación</label>
                  <input
                    type="text"
                    value={presentation}
                    onChange={(e) => setPresentation(e.target.value)}
                    placeholder="Ej. Caja x 1 par"
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">Descripción</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Norma técnica, material, talla, uso recomendado..."
                  className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                />
              </div>
            </div>

            {/* Datos de inventario */}
            <div className="pt-4 border-t border-[#626A75] space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#E31B36]">
                2. Datos iniciales de inventario y evidencias obligatorias
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">
                    Cantidad inicial ({unit})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={integerOnly ? 1 : 0.1}
                    value={initialStock}
                    onChange={(e) => setInitialStock(e.target.value)}
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm font-bold text-white tabular-nums focus:outline-none focus:border-[#C8102E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">
                    Stock mínimo <span className="text-[#E31B36]">*</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={integerOnly ? 1 : 0.1}
                    required
                    value={minStock}
                    onChange={(e) => setMinStock(e.target.value)}
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white tabular-nums focus:outline-none focus:border-[#C8102E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">Ubicación</label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Ej. Almacén Central · B2"
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">Fecha de ingreso</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-[#30343B] border border-[#626A75] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#E31B36]">
                    Parámetros opcionales de reposición (para sugerencias automáticas)
                  </span>
                  <label className="flex items-center gap-2 text-[11px] text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Number(minStock || 0) > 0 || minStockConfigured}
                      onChange={(e) => setMinStockConfigured(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#C8102E]"
                    />
                    Umbral mínimo configurado
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#D3D6DB] mb-1">Stock objetivo (opcional)</label>
                    <input
                      type="number"
                      min={0}
                      step={integerOnly ? 1 : 0.1}
                      value={targetStock}
                      onChange={(e) => setTargetStock(e.target.value)}
                      placeholder="Ej. 30"
                      className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2 text-xs text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#D3D6DB] mb-1">Consumo promedio/día</label>
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={avgDailyConsumption}
                      onChange={(e) => setAvgDailyConsumption(e.target.value)}
                      placeholder="Ej. 1.5"
                      className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2 text-xs text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#D3D6DB] mb-1">Tiempo reposición (días)</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={leadTimeDays}
                      onChange={(e) => setLeadTimeDays(e.target.value)}
                      placeholder="Ej. 7"
                      className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2 text-xs text-white tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <IntakeDocumentAndPhotoSection
                sectorArea={sectorArea}
                onSectorAreaChange={setSectorArea}
                rackNumber={rackNumber}
                onRackNumberChange={setRackNumber}
                documentType={documentType}
                onDocumentTypeChange={setDocumentType}
                documentNumber={documentRef}
                onDocumentNumberChange={setDocumentRef}
                documentNoNumber={documentNoNumber}
                onDocumentNoNumberChange={setDocumentNoNumber}
                documentDate={documentDate}
                onDocumentDateChange={setDocumentDate}
                productPhotoDataUrl={photoDataUrl}
                onProductPhotoChange={(val) => {
                  setPhotoDataUrl(val);
                  setValidationError(null);
                }}
                documentPhotoDataUrl={newDocPhotoDataUrl}
                onDocumentPhotoChange={(val) => {
                  setNewDocPhotoDataUrl(val);
                  setValidationError(null);
                }}
                requireDualPhotos={Number(initialStock || 0) > 0}
                validationError={validationError}
              />

              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">Observaciones</label>
                <input
                  type="text"
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  placeholder="Notas de recepción o almacenamiento"
                  className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                />
              </div>
            </div>

            <div className="pt-4 flex flex-wrap items-center justify-end gap-3 border-t border-[#626A75]">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-sm font-semibold text-white min-h-[44px]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDraftNewProduct}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#FFB84D]/60 text-sm font-bold text-[#FFB84D] hover:bg-[#FFB84D]/10 disabled:opacity-60 min-h-[44px]"
              >
                <Save className="w-4 h-4" />
                Guardar borrador
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2.5 rounded-xl bg-[#C8102E] text-white text-sm font-extrabold hover:bg-[#A30E26] disabled:opacity-60 min-h-[44px]"
              >
                {saving ? 'Asignando SKU y guardando...' : 'Guardar producto y generar SKU'}
              </button>
            </div>
          </form>
        )}

        {/* OPTION B: EXISTING PRODUCT SEARCH + STOCK RESTOCK */}
        {mode === 'EXISTING_PRODUCT' && (
          <div className="p-6 overflow-y-auto space-y-5">
            {!selectedExisting ? (
              <>
                <div className="relative">
                  <Search className="w-4 h-4 text-[#D3D6DB] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    autoFocus
                    type="text"
                    value={existingSearch}
                    onChange={(e) => setExistingSearch(e.target.value)}
                    placeholder="Buscar por Nombre, SKU (ej. SST-000001), Proveedor, Categoría, Modelo o Descripción..."
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] pl-10 pr-4 py-3 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>

                {filteredExistingProducts.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#626A75] p-8 text-center space-y-3">
                    <p className="text-sm text-[#D3D6DB]">
                      No se encontraron productos existentes con "{existingSearch}".
                    </p>
                    <button
                      type="button"
                      onClick={() => setMode('NEW_PRODUCT')}
                      className="px-4 py-2 rounded-xl bg-[#C8102E] text-white text-xs font-bold"
                    >
                      Ir a Opción A: Crear Producto Nuevo
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#30343B] border border-[#626A75] overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#626A75] text-[11px] uppercase tracking-wider text-[#D3D6DB]">
                          <th className="py-3 px-4">SKU</th>
                          <th className="py-3 px-4">PRODUCTO</th>
                          <th className="py-3 px-4">PROVEEDOR</th>
                          <th className="py-3 px-4">UNIDAD</th>
                          <th className="py-3 px-4 text-right">STOCK ACTUAL</th>
                          <th className="py-3 px-4 text-right">SELECCIONAR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#626A75]/60">
                        {filteredExistingProducts.map((p) => {
                          const sku = p.sku || p.code;
                          return (
                            <tr key={p.id} className="hover:bg-[#3B4048] transition">
                              <td className="py-3 px-4 font-mono-data font-bold text-[#E31B36] whitespace-nowrap">
                                {sku}
                              </td>
                              <td className="py-3 px-4">
                                <p className="font-semibold text-white">{p.name}</p>
                                <p className="text-[11px] text-[#D3D6DB]">
                                  {p.category}
                                  {p.model ? ` · Mod: ${p.model}` : ''}
                                </p>
                              </td>
                              <td className="py-3 px-4 text-[#D3D6DB]">
                                {p.supplierName || 'No especificado'}
                              </td>
                              <td className="py-3 px-4 text-white">{p.unit}</td>
                              <td className="py-3 px-4 text-right font-bold tabular-nums text-white">
                                {p.stock}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleSelectExistingProduct(p)}
                                  className="px-3 py-1.5 rounded-xl bg-[#C8102E] text-white font-bold hover:bg-[#A30E26]"
                                >
                                  Seleccionar
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <form onSubmit={handleConfirmExistingIntake} className="space-y-4">
                <div className="rounded-2xl bg-[#30343B] border border-[#C8102E]/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    {selectedExisting.photoDataUrl ? (
                      <img
                        src={selectedExisting.photoDataUrl}
                        alt={selectedExisting.name}
                        className="w-14 h-14 rounded-xl object-cover border border-[#626A75] shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-[#454B54] flex items-center justify-center shrink-0">
                        <Boxes className="w-6 h-6 text-[#E31B36]" />
                      </div>
                    )}
                    <div>
                      <p className="font-mono-data text-xs font-bold text-[#E31B36]">
                        {selectedExisting.sku || selectedExisting.code}
                      </p>
                      <h3 className="font-display text-base font-bold text-white">
                        {selectedExisting.name}
                      </h3>
                      <p className="text-xs text-[#D3D6DB]">
                        Stock anterior:{' '}
                        <strong className="text-white tabular-nums">
                          {selectedExisting.stock} {selectedExisting.unit}
                        </strong>
                        {selectedExisting.supplierName
                          ? ` · Proveedor: ${selectedExisting.supplierName}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedExistingId(null);
                      setValidationError(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#C8102E] self-start sm:self-center"
                  >
                    Cambiar producto
                  </button>
                </div>

                {/* Live Stock Summary */}
                <div className="grid grid-cols-3 gap-3 rounded-2xl bg-[#30343B] border border-[#626A75] p-3.5">
                  <div>
                    <p className="text-[11px] uppercase font-bold text-[#D3D6DB]">Stock anterior</p>
                    <p className="text-base font-bold text-white tabular-nums mt-0.5">
                      {selectedExisting.stock} {selectedExisting.unit}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase font-bold text-[#E31B36]">Cantidad repuesta</p>
                    <p className="text-base font-extrabold text-[#E31B36] tabular-nums mt-0.5">
                      +{Number(intakeQty || 0)} {selectedExisting.unit}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase font-bold text-[#D3D6DB]">Stock resultante</p>
                    <p className="text-base font-extrabold text-white tabular-nums mt-0.5">
                      {Number(
                        (selectedExisting.stock + (Number(intakeQty) || 0)).toFixed(2),
                      )}{' '}
                      {selectedExisting.unit}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-white mb-1.5">
                      Cantidad a reponer ({selectedExisting.unit}){' '}
                      <span className="text-[#E31B36]">*</span>
                    </label>
                    <input
                      type="number"
                      required
                      min={selectedExisting.integerOnly ? 1 : 0.1}
                      step={selectedExisting.integerOnly ? 1 : 0.1}
                      value={intakeQty}
                      onChange={(e) => setIntakeQty(e.target.value)}
                      className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm font-bold text-white tabular-nums focus:outline-none focus:border-[#C8102E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-white mb-1.5">Fecha de ingreso</label>
                    <input
                      type="date"
                      value={intakeDate}
                      onChange={(e) => setIntakeDate(e.target.value)}
                      className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                    />
                  </div>
                  <SupplierAutocompleteField
                    label="Proveedor de este ingreso"
                    value={intakeSupplier}
                    onChange={setIntakeSupplier}
                    suppliers={suppliers}
                  />
                </div>

                <IntakeDocumentAndPhotoSection
                  sectorArea={intakeSectorArea}
                  onSectorAreaChange={setIntakeSectorArea}
                  rackNumber={intakeRackNumber}
                  onRackNumberChange={setIntakeRackNumber}
                  documentType={intakeDocType}
                  onDocumentTypeChange={setIntakeDocType}
                  documentNumber={intakeDocRef}
                  onDocumentNumberChange={setIntakeDocRef}
                  documentNoNumber={intakeDocNoNumber}
                  onDocumentNoNumberChange={setIntakeDocNoNumber}
                  documentDate={intakeDocDate}
                  onDocumentDateChange={setIntakeDocDate}
                  productPhotoDataUrl={intakeProductPhoto}
                  onProductPhotoChange={(val) => {
                    setIntakeProductPhoto(val);
                    setValidationError(null);
                  }}
                  documentPhotoDataUrl={intakeDocPhoto}
                  onDocumentPhotoChange={(val) => {
                    setIntakeDocPhoto(val);
                    setValidationError(null);
                  }}
                  requireDualPhotos
                  validationError={validationError}
                />

                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">Observaciones</label>
                  <textarea
                    rows={2}
                    value={intakeObs}
                    onChange={(e) => setIntakeObs(e.target.value)}
                    placeholder="Detalles de recepción, lote o tallas..."
                    className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#C8102E]"
                  />
                </div>

                <div className="pt-3 flex flex-wrap items-center justify-end gap-3 border-t border-[#626A75]">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-sm font-semibold text-white min-h-[44px]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveDraftExisting}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#FFB84D]/60 text-sm font-bold text-[#FFB84D] hover:bg-[#FFB84D]/10 disabled:opacity-60 min-h-[44px]"
                  >
                    <Save className="w-4 h-4" />
                    Guardar borrador
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 rounded-xl bg-[#C8102E] text-white text-sm font-extrabold hover:bg-[#A30E26] disabled:opacity-60 min-h-[44px]"
                  >
                    {saving ? 'Registrando reposición...' : 'Confirmar reposición y generar PDF'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* --- Modal: Edit Product (SKU Immutable) --- */
const EditProductModal: React.FC<{
  user: UserAccount;
  categories: Category[];
  suppliers: Supplier[];
  existing: Product;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (err: string) => void;
}> = ({ user, categories, suppliers, existing, onClose, onSaved, onError }) => {
  const lockedSku = existing.sku || existing.code;
  const [initialUpdatedAtMs] = useState<number | null>(() =>
    extractFirestoreTimestampMs(existing.updatedAt),
  );
  const [name, setName] = useState(existing.name);
  const [category, setCategory] = useState(existing.category);
  const [subcategory, setSubcategory] = useState(existing.subcategory || '');
  const [supplierName, setSupplierName] = useState(existing.supplierName || '');
  const [brand, setBrand] = useState(existing.brand || '');
  const [model, setModel] = useState(existing.model || '');
  const [color, setColor] = useState(existing.color || '');
  const [presentation, setPresentation] = useState(existing.presentation || '');
  const [description, setDescription] = useState(existing.description || '');
  const [unit, setUnit] = useState(existing.unit);
  const [minStock, setMinStock] = useState(String(existing.minStock));
  const [minStockConfigured, setMinStockConfigured] = useState(
    existing.minStockConfigured ?? existing.minStock > 0,
  );
  const [targetStock, setTargetStock] = useState(
    existing.targetStock ? String(existing.targetStock) : '',
  );
  const [avgDailyConsumption, setAvgDailyConsumption] = useState(
    existing.avgDailyConsumption ? String(existing.avgDailyConsumption) : '',
  );
  const [leadTimeDays, setLeadTimeDays] = useState(
    existing.leadTimeDays ? String(existing.leadTimeDays) : '',
  );
  const [location, setLocation] = useState(existing.location || '');
  const [sectorArea, setSectorArea] = useState(existing.sectorArea || '');
  const [rackNumber, setRackNumber] = useState(existing.rackNumber || '');
  const [observations, setObservations] = useState(existing.observations || '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(existing.photoDataUrl);
  const [saving, setSaving] = useState(false);

  const selectedUnitMeta = PRODUCT_UNITS.find((u) => u.label === unit);
  const integerOnly = selectedUnitMeta ? selectedUnitMeta.integerOnly : true;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProduct(
        existing.id,
        {
          name,
          category,
          subcategory,
          supplierName,
          brand,
          model,
          color,
          presentation,
          description,
          unit,
          integerOnly,
          minStock: Number(minStock),
          minStockConfigured: Number(minStock) > 0 ? true : minStockConfigured,
          targetStock: targetStock.trim() ? Number(targetStock) : undefined,
          avgDailyConsumption: avgDailyConsumption.trim() ? Number(avgDailyConsumption) : undefined,
          leadTimeDays: leadTimeDays.trim() ? Number(leadTimeDays) : undefined,
          location,
          sectorArea,
          rackNumber,
          observations,
          photoDataUrl,
          active: existing.active,
          expectedUpdatedAtMs: initialUpdatedAtMs,
        },
        user,
      );
      onSaved('Producto actualizado correctamente.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-2xl max-h-[92vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-[#626A75] flex items-center justify-between bg-[#30343B]">
          <h2 className="font-display text-lg font-bold text-white">
            Editar producto · <span className="font-mono-data text-[#E31B36]">{lockedSku}</span>
          </h2>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1.5">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                SKU / Código (Inmutable)
              </label>
              <div className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm font-mono-data text-white flex items-center justify-between opacity-80">
                <span>{lockedSku}</span>
                <Lock className="w-3.5 h-3.5 text-[#D3D6DB]" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Categoría <span className="text-[#E31B36]">*</span>
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
              >
                {!categories.some((c) => c.name === category) && (
                  <option value={category}>{category}</option>
                )}
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Nombre del producto <span className="text-[#E31B36]">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
              />
            </div>

            <SupplierAutocompleteField
              label="Proveedor"
              value={supplierName}
              onChange={setSupplierName}
              suppliers={suppliers}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Subcategoría</label>
              <input
                type="text"
                value={subcategory}
                onChange={(e) => setSubcategory(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Marca</label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Modelo</label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Color / Pres.</label>
              <input
                type="text"
                value={color || presentation}
                onChange={(e) => {
                  setColor(e.target.value);
                  setPresentation(e.target.value);
                }}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Unidad</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white"
              >
                {PRODUCT_UNITS.map((u) => (
                  <option key={u.label} value={u.label}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Stock mínimo</label>
              <input
                type="number"
                min={0}
                step={integerOnly ? 1 : 0.1}
                required
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Ubicación</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Sector o área</label>
              <input
                type="text"
                value={sectorArea}
                onChange={(e) => setSectorArea(e.target.value)}
                placeholder="Ej. Almacén Central"
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Número de rack</label>
              <input
                type="text"
                value={rackNumber}
                onChange={(e) => setRackNumber(e.target.value)}
                placeholder="Ej. R-04"
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white"
              />
            </div>
          </div>

          <div className="rounded-xl bg-[#30343B] border border-[#626A75] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#E31B36]">
                Parámetros opcionales de reposición
              </span>
              <label className="flex items-center gap-2 text-[11px] text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={Number(minStock || 0) > 0 || minStockConfigured}
                  onChange={(e) => setMinStockConfigured(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#C8102E]"
                />
                Umbral mínimo configurado
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-[#D3D6DB] mb-1">Stock objetivo</label>
                <input
                  type="number"
                  min={0}
                  step={integerOnly ? 1 : 0.1}
                  value={targetStock}
                  onChange={(e) => setTargetStock(e.target.value)}
                  placeholder="Opcional"
                  className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2 text-xs text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#D3D6DB] mb-1">Consumo promedio/día</label>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={avgDailyConsumption}
                  onChange={(e) => setAvgDailyConsumption(e.target.value)}
                  placeholder="Opcional"
                  className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2 text-xs text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#D3D6DB] mb-1">Días reposición</label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={leadTimeDays}
                  onChange={(e) => setLeadTimeDays(e.target.value)}
                  placeholder="Opcional"
                  className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2 text-xs text-white tabular-nums"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">Descripción</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2 text-sm text-white"
            />
          </div>

          <PhotoInputField
            label="Fotografía del producto"
            value={photoDataUrl}
            onChange={setPhotoDataUrl}
          />

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">Observaciones</label>
            <input
              type="text"
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white"
            />
          </div>

          <div className="pt-3 flex items-center justify-end gap-3 border-t border-[#626A75]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-sm font-semibold text-white min-h-[44px]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#C8102E] text-white text-sm font-bold hover:bg-[#A30E26] disabled:opacity-60 min-h-[44px]"
            >
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* --- Modal: Stock Intake / Restock --- */
interface StockIntakeModalProps {
  user: UserAccount;
  products: Product[];
  suppliers: Supplier[];
  initialProduct: Product | null;
  onClose: () => void;
  onSuccess: (
    title: string,
    desc: string,
    receiptInfo: {
      movement: Movement;
      product: Product;
      evidence: IntakeEvidence | null;
    },
  ) => void;
  onDraftSaved: (msg: string) => void;
  onError: (err: string) => void;
}

const StockIntakeModal: React.FC<StockIntakeModalProps> = ({
  user,
  products,
  suppliers,
  initialProduct,
  onClose,
  onSuccess,
  onDraftSaved,
  onError,
}) => {
  const operationIdRef = useRef<string>(makeOperationId());
  const [productId, setProductId] = useState(initialProduct?.id || products[0]?.id || '');
  const [quantity, setQuantity] = useState('10');
  const [dateValue, setDateValue] = useState(() => formatBoliviaDateIso());
  const [supplier, setSupplier] = useState(initialProduct?.supplierName || '');
  const [sectorArea, setSectorArea] = useState(initialProduct?.sectorArea || 'Almacén Central');
  const [rackNumber, setRackNumber] = useState(initialProduct?.rackNumber || '');
  const [documentType, setDocumentType] = useState<ReceiptDocumentType>('FACTURA');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [documentNoNumber, setDocumentNoNumber] = useState(false);
  const [documentDate, setDocumentDate] = useState(() => formatBoliviaDateIso());
  const [observations, setObservations] = useState('');
  const [productPhotoDataUrl, setProductPhotoDataUrl] = useState<string | undefined>();
  const [documentPhotoDataUrl, setDocumentPhotoDataUrl] = useState<string | undefined>();
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedProduct = products.find((p) => p.id === productId);
  const qtyNum = Number(quantity || 0);
  const projectedStock = selectedProduct
    ? Number((selectedProduct.stock + (Number.isNaN(qtyNum) ? 0 : qtyNum)).toFixed(2))
    : 0;

  const handleSaveDraft = async () => {
    if (!selectedProduct) return;
    setSaving(true);
    setValidationError(null);
    try {
      await saveIntakeDraft(
        {
          operationSubtype: 'REPOSICION_STOCK',
          productId: selectedProduct.id,
          title: `${selectedProduct.sku || selectedProduct.code} · ${selectedProduct.name}`,
          payload: {
            mode: 'EXISTING_PRODUCT',
            productId: selectedProduct.id,
            productSku: selectedProduct.sku || selectedProduct.code,
            productName: selectedProduct.name,
            supplier: supplier.trim(),
            location: selectedProduct.location || '',
            rackNumber: rackNumber.trim(),
            sectorArea: sectorArea.trim(),
            quantity: String(Number.isNaN(qtyNum) ? 0 : qtyNum),
            entryDate: dateValue,
            documentType,
            documentNumber: invoiceRef.trim(),
            documentNoNumber,
            documentDate,
            observations: observations.trim(),
            productPhotoDataUrl,
            documentPhotoDataUrl,
          },
        },
        user,
      );
      onDraftSaved('La reposición quedó guardada como Borrador sin modificar el stock actual.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo guardar el borrador.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    setValidationError(null);

    try {
      validateIntakeEvidenceInput({
        productPhotoDataUrl,
        documentPhotoDataUrl,
        documentType,
        documentNumber: invoiceRef,
        documentNoNumber,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : INCOMPLETE_INTAKE_EVIDENCE_MESSAGE;
      setValidationError(msg);
      onError(msg);
      return;
    }

    setSaving(true);
    try {
      const res = await registerStockIntake(
        {
          productId: selectedProduct.id,
          quantity: qtyNum,
          dateIso: dateValue,
          supplier,
          sectorArea,
          rackNumber,
          documentType,
          invoiceRef,
          documentNoNumber,
          documentDate,
          observations,
          productPhotoDataUrl,
          documentPhotoDataUrl,
          operationId: operationIdRef.current,
        },
        user,
      );
      onSuccess(
        `Reposición registrada · ${res.receiptNumber}`,
        `${selectedProduct.name}: ${res.previousStock} → ${res.newStock} ${selectedProduct.unit}.`,
        {
          movement: res.movement,
          product: res.product,
          evidence: res.evidence,
        },
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al ingresar stock';
      setValidationError(msg);
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-3xl max-h-[92vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-[#626A75] flex items-center justify-between bg-[#30343B]">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Registrar reposición / ingreso de stock
            </h2>
            <p className="text-[11px] text-[#D3D6DB]">
              Evidencias fotográficas dobles obligatorias y comprobante PDF automático
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1.5">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              Producto <span className="text-[#E31B36]">*</span>
            </label>
            <select
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                const nextP = products.find((p) => p.id === e.target.value);
                if (nextP?.supplierName) setSupplier(nextP.supplierName);
                if (nextP?.sectorArea) setSectorArea(nextP.sectorArea);
                if (nextP?.rackNumber) setRackNumber(nextP.rackNumber);
              }}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku || p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>

          {selectedProduct && (
            <div className="grid grid-cols-3 gap-3 rounded-2xl bg-[#30343B] border border-[#626A75] p-3.5">
              <div>
                <p className="text-[11px] uppercase font-bold text-[#D3D6DB]">Stock anterior</p>
                <p className="text-base font-bold text-white tabular-nums mt-0.5">
                  {selectedProduct.stock} {selectedProduct.unit}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase font-bold text-[#E31B36]">Cantidad repuesta</p>
                <p className="text-base font-extrabold text-[#E31B36] tabular-nums mt-0.5">
                  +{Number.isNaN(qtyNum) ? 0 : qtyNum} {selectedProduct.unit}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase font-bold text-[#D3D6DB]">Stock resultante</p>
                <p className="text-base font-extrabold text-white tabular-nums mt-0.5">
                  {projectedStock} {selectedProduct.unit}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Cantidad a ingresar <span className="text-[#E31B36]">*</span>
              </label>
              <input
                type="number"
                required
                min={selectedProduct?.integerOnly ? 1 : 0.1}
                step={selectedProduct?.integerOnly ? 1 : 0.1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm font-bold text-white tabular-nums focus:outline-none focus:border-[#C8102E]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Fecha (Bolivia)</label>
              <input
                type="date"
                value={dateValue}
                onChange={(e) => setDateValue(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
              />
            </div>

            <SupplierAutocompleteField
              label="Proveedor"
              value={supplier}
              onChange={setSupplier}
              suppliers={suppliers}
            />
          </div>

          <div className="rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-xs text-[#D3D6DB]">
            Responsable del registro: <strong className="text-white">{user.displayName}</strong>
          </div>

          <IntakeDocumentAndPhotoSection
            sectorArea={sectorArea}
            onSectorAreaChange={setSectorArea}
            rackNumber={rackNumber}
            onRackNumberChange={setRackNumber}
            documentType={documentType}
            onDocumentTypeChange={setDocumentType}
            documentNumber={invoiceRef}
            onDocumentNumberChange={setInvoiceRef}
            documentNoNumber={documentNoNumber}
            onDocumentNoNumberChange={setDocumentNoNumber}
            documentDate={documentDate}
            onDocumentDateChange={setDocumentDate}
            productPhotoDataUrl={productPhotoDataUrl}
            onProductPhotoChange={(val) => {
              setProductPhotoDataUrl(val);
              setValidationError(null);
            }}
            documentPhotoDataUrl={documentPhotoDataUrl}
            onDocumentPhotoChange={(val) => {
              setDocumentPhotoDataUrl(val);
              setValidationError(null);
            }}
            requireDualPhotos
            validationError={validationError}
          />

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">Observaciones</label>
            <textarea
              rows={2}
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              placeholder="Notas sobre lote, tallas o recepción en almacén..."
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#C8102E]"
            />
          </div>

          <div className="pt-3 flex flex-wrap items-center justify-end gap-3 border-t border-[#626A75]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-sm font-semibold text-white min-h-[44px]"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || !selectedProduct}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#FFB84D]/60 text-sm font-bold text-[#FFB84D] hover:bg-[#FFB84D]/10 disabled:opacity-60 min-h-[44px]"
            >
              <Save className="w-4 h-4" />
              Guardar borrador
            </button>
            <button
              type="submit"
              disabled={saving || !selectedProduct}
              className="px-5 py-2.5 rounded-xl bg-[#C8102E] text-white text-sm font-bold hover:bg-[#A30E26] disabled:opacity-60 min-h-[44px]"
            >
              {saving ? 'Registrando...' : 'Confirmar ingreso y generar PDF'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* --- Modal: Full 6-Type Inventory Movement --- */
const InventoryMovementModal: React.FC<{
  user: UserAccount;
  products: Product[];
  suppliers: Supplier[];
  initialProduct: Product | null;
  onClose: () => void;
  onSuccess: (
    title: string,
    desc: string,
    receiptInfo?: {
      movement: Movement;
      product: Product;
      evidence: IntakeEvidence | null;
    },
  ) => void;
  onError: (err: string) => void;
}> = ({ user, products, suppliers, initialProduct, onClose, onSuccess, onError }) => {
  const isAdmin = isAdminAccount(user);
  const operationIdRef = useRef<string>(makeOperationId());
  const [productId, setProductId] = useState(initialProduct?.id || products[0]?.id || '');
  const [movementType, setMovementType] = useState<
    Extract<MovementType, 'INGRESO' | 'EGRESO' | 'AJUSTE' | 'DEVOLUCION' | 'DOTACION' | 'TRANSFERENCIA'>
  >('EGRESO');
  const [direction, setDirection] = useState<'IN' | 'OUT'>('OUT');
  const [quantity, setQuantity] = useState('1');
  const [supplier, setSupplier] = useState(initialProduct?.supplierName || '');
  const [documentRef, setDocumentRef] = useState('');
  const [sectorArea, setSectorArea] = useState(initialProduct?.sectorArea || 'Almacén Central');
  const [rackNumber, setRackNumber] = useState(initialProduct?.rackNumber || '');
  const [documentType, setDocumentType] = useState<ReceiptDocumentType>('FACTURA');
  const [documentNoNumber, setDocumentNoNumber] = useState(false);
  const [documentDate, setDocumentDate] = useState(() => formatBoliviaDateIso());
  const [productPhotoDataUrl, setProductPhotoDataUrl] = useState<string | undefined>();
  const [documentPhotoDataUrl, setDocumentPhotoDataUrl] = useState<string | undefined>();
  const [validationError, setValidationError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [observations, setObservations] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedProduct = products.find((p) => p.id === productId);
  const qtyNum = Number(quantity || 0);
  const isInbound =
    movementType === 'INGRESO' ||
    movementType === 'DEVOLUCION' ||
    (movementType === 'AJUSTE' && direction === 'IN');

  const projectedStock = selectedProduct
    ? isInbound
      ? Number((selectedProduct.stock + (Number.isNaN(qtyNum) ? 0 : qtyNum)).toFixed(2))
      : Number((selectedProduct.stock - (Number.isNaN(qtyNum) ? 0 : qtyNum)).toFixed(2))
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    setValidationError(null);

    if (movementType === 'INGRESO') {
      try {
        validateIntakeEvidenceInput({
          productPhotoDataUrl,
          documentPhotoDataUrl,
          documentType,
          documentNumber: documentRef,
          documentNoNumber,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : INCOMPLETE_INTAKE_EVIDENCE_MESSAGE;
        setValidationError(msg);
        onError(msg);
        return;
      }
    }

    setSaving(true);
    try {
      if (movementType === 'INGRESO') {
        const res = await registerStockIntake(
          {
            productId: selectedProduct.id,
            quantity: qtyNum,
            supplier,
            sectorArea,
            rackNumber,
            documentType,
            invoiceRef: documentRef,
            documentNoNumber,
            documentDate,
            observations: observations || reason,
            productPhotoDataUrl,
            documentPhotoDataUrl,
            operationId: operationIdRef.current,
          },
          user,
        );
        onSuccess(
          `Ingreso registrado (${res.receiptNumber})`,
          `${selectedProduct.name}: ${res.previousStock} → ${res.newStock} ${selectedProduct.unit}.`,
          {
            movement: res.movement,
            product: res.product,
            evidence: res.evidence,
          },
        );
      } else {
        const res = await registerInventoryMovement(
          {
            productId: selectedProduct.id,
            type: movementType,
            quantity: qtyNum,
            direction,
            documentRef,
            reason,
            observations,
          },
          user,
        );
        onSuccess(
          `${formatMovementTypeLabel(movementType)} registrado (${res.movementNumber})`,
          `${selectedProduct.name}: ${res.previousStock} → ${res.newStock} ${selectedProduct.unit}.`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo registrar el movimiento';
      setValidationError(msg);
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div
        className={`w-full ${
          movementType === 'INGRESO' ? 'max-w-3xl' : 'max-w-xl'
        } max-h-[92vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden shadow-2xl`}
      >
        <div className="px-6 py-4 border-b border-[#626A75] flex items-center justify-between bg-[#30343B]">
          <h2 className="font-display text-lg font-bold text-white">Registrar movimiento de stock</h2>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1.5">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Producto <span className="text-[#E31B36]">*</span>
              </label>
              <select
                value={productId}
                onChange={(e) => {
                  setProductId(e.target.value);
                  const nextP = products.find((p) => p.id === e.target.value);
                  if (nextP?.supplierName) setSupplier(nextP.supplierName);
                  if (nextP?.sectorArea) setSectorArea(nextP.sectorArea);
                  if (nextP?.rackNumber) setRackNumber(nextP.rackNumber);
                }}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku || p.code} — {p.name} ({p.stock} {p.unit})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Tipo de movimiento <span className="text-[#E31B36]">*</span>
              </label>
              <select
                value={movementType}
                onChange={(e) => {
                  setValidationError(null);
                  setMovementType(
                    e.target.value as Extract<
                      MovementType,
                      'INGRESO' | 'EGRESO' | 'AJUSTE' | 'DEVOLUCION' | 'DOTACION' | 'TRANSFERENCIA'
                    >,
                  );
                }}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8102E]"
              >
                <option value="INGRESO">INGRESO (+)</option>
                <option value="EGRESO">EGRESO (-)</option>
                <option value="DEVOLUCION">DEVOLUCIÓN (+)</option>
                <option value="DOTACION">DOTACIÓN (-)</option>
                <option value="TRANSFERENCIA">TRANSFERENCIA (-)</option>
                {isAdmin && <option value="AJUSTE">AJUSTE (+/-)</option>}
              </select>
            </div>
          </div>

          {movementType === 'AJUSTE' && (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDirection('IN')}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  direction === 'IN'
                    ? 'bg-[#C8102E] text-white border-[#C8102E]'
                    : 'bg-[#30343B] text-[#D3D6DB] border-[#626A75]'
                }`}
              >
                Sumar al stock (+)
              </button>
              <button
                type="button"
                onClick={() => setDirection('OUT')}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  direction === 'OUT'
                    ? 'bg-[#C8102E] text-white border-[#C8102E]'
                    : 'bg-[#30343B] text-[#D3D6DB] border-[#626A75]'
                }`}
              >
                Descontar del stock (-)
              </button>
            </div>
          )}

          {selectedProduct && (
            <div className="grid grid-cols-3 gap-3 rounded-2xl bg-[#30343B] border border-[#626A75] p-3.5 text-xs">
              <div>
                <p className="text-[#D3D6DB]">SKU</p>
                <p className="font-mono-data font-bold text-white mt-0.5">
                  {selectedProduct.sku || selectedProduct.code}
                </p>
              </div>
              <div>
                <p className="text-[#D3D6DB]">Stock actual</p>
                <p className="font-bold text-white tabular-nums mt-0.5">
                  {selectedProduct.stock} {selectedProduct.unit}
                </p>
              </div>
              <div>
                <p className="text-[#D3D6DB]">Stock resultante</p>
                <p
                  className={`font-extrabold tabular-nums mt-0.5 ${
                    projectedStock < 0 ? 'text-[#FF5C70]' : 'text-[#E31B36]'
                  }`}
                >
                  {projectedStock} {selectedProduct.unit}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Cantidad <span className="text-[#E31B36]">*</span>
              </label>
              <input
                type="number"
                required
                min={selectedProduct?.integerOnly ? 1 : 0.1}
                step={selectedProduct?.integerOnly ? 1 : 0.1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white tabular-nums"
              />
            </div>

            {movementType !== 'INGRESO' ? (
              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">
                  Documento de respaldo
                </label>
                <input
                  type="text"
                  value={documentRef}
                  onChange={(e) => setDocumentRef(e.target.value)}
                  placeholder="Ej. DOC-2026-014"
                  className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
            ) : (
              <SupplierAutocompleteField
                label="Proveedor"
                value={supplier}
                onChange={setSupplier}
                suppliers={suppliers}
              />
            )}
          </div>

          {movementType === 'INGRESO' && (
            <IntakeDocumentAndPhotoSection
              sectorArea={sectorArea}
              onSectorAreaChange={setSectorArea}
              rackNumber={rackNumber}
              onRackNumberChange={setRackNumber}
              documentType={documentType}
              onDocumentTypeChange={setDocumentType}
              documentNumber={documentRef}
              onDocumentNumberChange={setDocumentRef}
              documentNoNumber={documentNoNumber}
              onDocumentNoNumberChange={setDocumentNoNumber}
              documentDate={documentDate}
              onDocumentDateChange={setDocumentDate}
              productPhotoDataUrl={productPhotoDataUrl}
              onProductPhotoChange={(val) => {
                setProductPhotoDataUrl(val);
                setValidationError(null);
              }}
              documentPhotoDataUrl={documentPhotoDataUrl}
              onDocumentPhotoChange={(val) => {
                setDocumentPhotoDataUrl(val);
                setValidationError(null);
              }}
              requireDualPhotos
              validationError={validationError}
            />
          )}

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              Motivo / Destino / Origen{' '}
              {movementType !== 'INGRESO' && <span className="text-[#E31B36]">*</span>}
            </label>
            <input
              type="text"
              required={movementType !== 'INGRESO'}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. Transferencia a Sucursal El Alto / Reposición de almacén..."
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">Observaciones</label>
            <textarea
              rows={2}
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2 text-sm text-white"
            />
          </div>

          <div className="pt-3 flex items-center justify-end gap-3 border-t border-[#626A75]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-sm font-semibold text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !selectedProduct || projectedStock < 0}
              className="px-5 py-2.5 rounded-xl bg-[#C8102E] text-white text-sm font-bold hover:bg-[#A30E26] disabled:opacity-50"
            >
              {saving ? 'Registrando...' : 'Confirmar movimiento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* --- Modal: Product History --- */
const ProductHistoryModal: React.FC<{
  product: Product;
  movements: Movement[];
  onOpenMovementPdf?: (
    movement: Movement,
    product?: Product | null,
    evidence?: IntakeEvidence | null,
  ) => void;
  onNotify: (title: string, description: string, variant: 'success' | 'warning' | 'error' | 'info') => void;
  onClose: () => void;
}> = ({ product, movements, onOpenMovementPdf, onNotify, onClose }) => {
  const sku = product.sku || product.code;
  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-3xl max-h-[85vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#626A75] flex items-center justify-between bg-[#30343B]">
          <div>
            <p className="text-xs font-mono-data font-bold text-[#E31B36]">{sku}</p>
            <h2 className="font-display text-lg font-bold text-white">
              Historial · {product.name}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1.5">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto divide-y divide-[#626A75]/60">
          {movements.length === 0 ? (
            <p className="text-sm text-[#D3D6DB] text-center py-8">
              Este producto aún no registra movimientos.
            </p>
          ) : (
            movements.map((m) => {
              const isPlus =
                m.type === 'INGRESO' ||
                m.type === 'DEVOLUCION' ||
                (m.newStock > m.previousStock && m.type !== 'ANULACION_AUTORIZADA');
              const isIntake = m.type === 'INGRESO';
              return (
                <div
                  key={m.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-mono-data font-bold text-[#E31B36]">
                      {m.receiptNumber || m.movementNumber} · {formatMovementTypeLabel(m.type)}
                    </p>
                    <p className="text-sm font-semibold text-white truncate">
                      {m.workerName
                        ? `Receptor: ${m.workerName}`
                        : m.reason || 'Movimiento de inventario'}
                    </p>
                    <p className="text-xs text-[#D3D6DB]">
                      {formatDateTimeEs(m.movementDate)} · Resp: {m.responsibleName}
                      {m.supplier ? ` · Prov: ${m.supplier}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-left sm:text-right">
                      <p className="text-sm font-bold text-white tabular-nums">
                        {isPlus ? '+' : '-'}
                        {m.quantity} {m.productUnit}
                      </p>
                      <p className="text-xs text-[#D3D6DB] tabular-nums">
                        {m.previousStock} → {m.newStock}
                      </p>
                    </div>
                    {isIntake && (
                      <div className="flex items-center gap-1.5">
                        {onOpenMovementPdf && (
                          <button
                            type="button"
                            onClick={() => onOpenMovementPdf(m, product)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C8102E] text-white text-xs font-bold hover:bg-[#A30E26]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            VER PDF
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const { getIntakeEvidence } = await import('../services/inventoryService');
                              const ev = await getIntakeEvidence(m.id).catch(() => null);
                              const fname = await downloadIntakeReceiptPdf({
                                movement: m,
                                product,
                                evidence: ev,
                              });
                              onNotify('Comprobante descargado', fname, 'success');
                            } catch (err) {
                              onNotify(
                                'Error al generar PDF',
                                err instanceof Error ? err.message : 'Error',
                                'error',
                              );
                            }
                          }}
                          title="Guardar comprobante PDF"
                          className="p-2 rounded-lg bg-[#454B54] border border-[#626A75] text-white hover:border-[#C8102E]"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

/* --- Modal: Authorized Adjustment --- */
const AuthorizedAdjustmentModal: React.FC<{
  user: UserAccount;
  product: Product;
  onClose: () => void;
  onSuccess: (desc: string) => void;
  onError: (err: string) => void;
}> = ({ user, product, onClose, onSuccess, onError }) => {
  const [newStock, setNewStock] = useState(String(product.stock));
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await registerAuthorizedAdjustment(product.id, Number(newStock), reason, user);
      onSuccess(`${product.name} actualizado a ${newStock} ${product.unit}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al aplicar ajuste');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-white">Ajuste autorizado</h2>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs text-[#D3D6DB]">
          Producto: <strong className="text-white">{product.name}</strong> ({product.sku || product.code}). Stock actual:{' '}
          <strong className="text-[#E31B36]">{product.stock} {product.unit}</strong>.
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">Nuevo stock real</label>
            <input
              type="number"
              min={0}
              step={product.integerOnly ? 1 : 0.1}
              required
              value={newStock}
              onChange={(e) => setNewStock(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              Motivo auditable <span className="text-[#E31B36]">*</span>
            </label>
            <textarea
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. Conteo físico mensual de auditoría..."
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2 text-sm text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#454B54] text-xs font-semibold text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#FFB84D] text-[#30343B] text-xs font-bold"
            >
              {saving ? 'Aplicando...' : 'Confirmar ajuste'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* --- Modal: Categories --- */
const CategoriesModal: React.FC<{
  user: UserAccount;
  categories: Category[];
  onClose: () => void;
  onNotify: (t: string, d: string, v: 'success' | 'warning' | 'error' | 'info') => void;
}> = ({ user, categories, onClose, onNotify }) => {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await createCategory(name, desc, user);
      setName('');
      setDesc('');
      onNotify('Categoría agregada', `Se creó la categoría "${name}".`, 'success');
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : 'No se pudo crear', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg max-h-[85vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#626A75] flex items-center justify-between bg-[#30343B]">
          <h2 className="font-display text-lg font-bold text-white">Administrar categorías</h2>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto space-y-4">
          <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nueva categoría..."
              className="flex-1 rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2 text-sm text-white"
            />
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#C8102E] text-white text-xs font-bold whitespace-nowrap hover:bg-[#A30E26]"
            >
              Agregar
            </button>
          </form>

          <div className="divide-y divide-[#626A75]/60">
            {categories.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-white">{c.name}</p>
                  {c.description && <p className="text-xs text-[#D3D6DB]">{c.description}</p>}
                </div>
                {!c.isDefault && isAdminAccount(user) ? (
                  <button
                    type="button"
                    onClick={() => deleteCategory(c.id)}
                    className="text-[#FF5C70] hover:bg-[#FF5C70]/10 p-1.5 rounded-lg"
                    title="Eliminar categoría personalizada"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ) : (
                  <span className="text-[11px] text-[#D3D6DB]">
                    {c.isDefault ? 'Predeterminada' : 'Personalizada'}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
