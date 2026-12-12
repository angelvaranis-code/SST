import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AiConfig,
  AppNotification,
  AuditLog,
  Category,
  DEFAULT_CATEGORIES,
  Delivery,
  DeliveryEvidence,
  DeliveryType,
  hasUserPermission,
  IntakeDraft,
  IntakeDraftPayload,
  IntakeEvidence,
  IntakeOperationSubtype,
  isAdminAccount,
  Movement,
  MovementType,
  OldPhotoStatus,
  PdfStatus,
  PendingTask,
  PendingTaskPriority,
  PendingTaskStatus,
  PendingTaskType,
  Product,
  ReceiptDocumentType,
  ReminderRecord,
  StockAlert,
  Supplier,
  UserAccount,
  Worker,
  WorkerStatus,
} from '../types';
import {
  boliviaDateAndTimeToUtcIso,
  buildReceiptPdfFilename,
  compressDataUrl,
  computeElapsedTimeLabel,
  computeReminderScheduledUtcIso,
  formatBoliviaDateIso,
  formatDeliveryReasonLabel,
  formatReceiptDocumentTypeLabel,
  normalizeCompareText,
  sanitizeFilenameSegment,
  sanitizeIdSegment,
} from '../utils/imageUtils';
import { fetchBoliviaServerTime, logAccessAuditClient, triggerRemindersSweep, triggerStockAlertEvaluation } from './authClient';
import { FullBackupPayload } from '../utils/exportUtils';
import { buildAutoWorkerCode, computeMaxExistingWorkerSeq } from '../utils/workerCode';

export const INCOMPLETE_INTAKE_EVIDENCE_MESSAGE =
  'Debe adjuntar obligatoriamente la fotografía del producto y la fotografía de la factura, recibo o documento de respaldo para continuar';

const VALID_RECEIPT_DOC_TYPES: ReceiptDocumentType[] = [
  'FACTURA',
  'RECIBO',
  'NOTA_ENTREGA',
  'DOCUMENTO_RECEPCION',
  'OTRO_RESPALDO',
];

export function validateIntakeEvidenceInput(params: {
  productPhotoDataUrl?: string;
  documentPhotoDataUrl?: string;
  documentType?: ReceiptDocumentType;
  documentNumber?: string;
  documentNoNumber?: boolean;
}): void {
  const pPhoto = params.productPhotoDataUrl?.trim() || '';
  const dPhoto = params.documentPhotoDataUrl?.trim() || '';

  if (
    !pPhoto ||
    pPhoto.length < 20 ||
    !pPhoto.startsWith('data:image/') ||
    !dPhoto ||
    dPhoto.length < 20 ||
    !dPhoto.startsWith('data:image/')
  ) {
    throw new Error(`REGISTRO INCOMPLETO: ${INCOMPLETE_INTAKE_EVIDENCE_MESSAGE}`);
  }

  if (!params.documentType || !VALID_RECEIPT_DOC_TYPES.includes(params.documentType)) {
    throw new Error('Selecciona el tipo de documento de respaldo (Factura, Recibo, Nota de entrega, etc.).');
  }

  if (!params.documentNoNumber && !params.documentNumber?.trim()) {
    throw new Error('Ingresa el número del documento o marca "Documento sin numeración".');
  }
}

export function resolveIntakeEvidencePhotos(ev: IntakeEvidence | null | undefined): {
  productPhotoDataUrl?: string;
  documentPhotoDataUrl?: string;
  isLegacySinglePhoto: boolean;
} {
  if (!ev) {
    return {
      productPhotoDataUrl: undefined,
      documentPhotoDataUrl: undefined,
      isLegacySinglePhoto: false,
    };
  }
  const hasDual = Boolean(ev.productPhotoDataUrl || ev.documentPhotoDataUrl);
  if (hasDual) {
    return {
      productPhotoDataUrl: ev.productPhotoDataUrl || ev.photoDataUrl,
      documentPhotoDataUrl: ev.documentPhotoDataUrl,
      isLegacySinglePhoto: false,
    };
  }
  return {
    productPhotoDataUrl: ev.photoDataUrl,
    documentPhotoDataUrl: undefined,
    isLegacySinglePhoto: Boolean(ev.photoDataUrl),
  };
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

function getSafeActorEmail(actor: UserAccount | null | undefined): string {
  const raw = typeof actor?.email === 'string' ? actor.email.trim() : '';
  if (raw && raw.length >= 3) return raw.slice(0, 160);
  const uname = (actor?.username || actor?.uid || 'usuario')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  return `${uname || 'usuario'}@sst-datastock.app`.slice(0, 160);
}

function getSafeActorName(actor: UserAccount | null | undefined): string {
  const raw = typeof actor?.displayName === 'string' ? actor.displayName.trim() : '';
  return (raw || actor?.username || 'Usuario').slice(0, 120);
}


export async function ensureDefaultCategories(actor: UserAccount): Promise<void> {
  try {
    const existingSnap = await getDocs(query(collection(db, 'categories'), limit(5)));
    if (!existingSnap.empty) return;

    const batch = writeBatch(db);
    for (let i = 0; i < DEFAULT_CATEGORIES.length; i++) {
      const cat = DEFAULT_CATEGORIES[i];
      const catId = `cat_${String(i + 1).padStart(2, '0')}_${sanitizeIdSegment(cat.name).slice(0, 20)}`;
      batch.set(doc(db, 'categories', catId), {
        id: catId,
        name: cat.name,
        description: cat.description,
        isDefault: true,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'categories');
  }
}

export async function createCategory(
  name: string,
  description: string,
  actor: UserAccount,
): Promise<Category> {
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) throw new Error('El nombre de la categoría es obligatorio.');
  const catId = makeId('cat');
  const payload = stripUndefined({
    id: catId,
    name: cleanName,
    description: description.trim() ? description.trim().slice(0, 200) : undefined,
    isDefault: false,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'categories', catId), payload);
    return payload as unknown as Category;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `categories/${catId}`);
  }
}

export async function deleteCategory(catId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'categories', catId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${catId}`);
  }
}

function normalizeSupplierLockKey(name: string): string {
  const cleaned = sanitizeIdSegment(
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, ''),
  ).slice(0, 40);
  return cleaned;
}

export interface SimilarProductMatch {
  product: Product;
  score: number;
  reasons: string[];
}

export function findSimilarProducts(
  candidate: {
    name: string;
    model?: string;
    supplierName?: string;
    presentation?: string;
    color?: string;
    unit?: string;
  },
  existingProducts: Product[],
): SimilarProductMatch[] {
  const candName = normalizeCompareText(candidate.name);
  if (!candName || candName.length < 2) return [];

  const candModel = normalizeCompareText(candidate.model);
  const candSupplier = normalizeCompareText(candidate.supplierName);
  const candPresentation = normalizeCompareText(candidate.presentation);
  const candColor = normalizeCompareText(candidate.color);
  const candUnit = normalizeCompareText(candidate.unit);

  const matches: SimilarProductMatch[] = [];

  for (const prod of existingProducts) {
    const pName = normalizeCompareText(prod.name);
    if (!pName) continue;

    let score = 0;
    const reasons: string[] = [];

    if (pName === candName) {
      score += 5;
      reasons.push('Nombre idéntico');
    } else if (pName.includes(candName) || candName.includes(pName)) {
      score += 3;
      reasons.push('Nombre muy similar');
    } else {
      const candWords = candName.split(' ').filter((w) => w.length >= 3);
      const pWords = new Set(pName.split(' ').filter((w) => w.length >= 3));
      const overlap = candWords.filter((w) => pWords.has(w)).length;
      if (candWords.length > 0 && overlap >= Math.ceil(candWords.length * 0.7)) {
        score += 2;
        reasons.push('Coincidencia de palabras clave');
      }
    }

    if (score === 0) continue;

    if (candModel && normalizeCompareText(prod.model) === candModel) {
      score += 2;
      reasons.push('Mismo modelo');
    }
    if (candSupplier && normalizeCompareText(prod.supplierName) === candSupplier) {
      score += 2;
      reasons.push('Mismo proveedor');
    }
    if (candPresentation && normalizeCompareText(prod.presentation) === candPresentation) {
      score += 1;
      reasons.push('Misma presentación');
    }
    if (candColor && normalizeCompareText(prod.color) === candColor) {
      score += 1;
      reasons.push('Mismo color/variante');
    }
    if (candUnit && normalizeCompareText(prod.unit) === candUnit) {
      score += 1;
      reasons.push('Misma unidad');
    }

    if (score >= 4) {
      matches.push({ product: prod, score, reasons });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 4);
}

export interface CreateProductInput {
  operationId?: string;
  code?: string;
  name: string;
  category: string;
  subcategory?: string;
  supplierName?: string;
  brand?: string;
  model?: string;
  color?: string;
  presentation?: string;
  description?: string;
  unit: string;
  integerOnly: boolean;
  initialStock?: number;
  minStock: number;
  minStockConfigured?: boolean;
  targetStock?: number;
  avgDailyConsumption?: number;
  leadTimeDays?: number;
  location?: string;
  rackNumber?: string;
  sectorArea?: string;
  entryDate?: string;
  documentRef?: string;
  documentType?: ReceiptDocumentType;
  documentNumber?: string;
  documentDate?: string;
  documentNoNumber?: boolean;
  observations?: string;
  photoDataUrl?: string;
  productPhotoDataUrl?: string;
  documentPhotoDataUrl?: string;
  requireEvidence?: boolean;
}

export async function createNewProductWithAutoSku(
  input: CreateProductInput,
  actor: UserAccount,
): Promise<{
  product: Product;
  assignedSku: string;
  movementNumber?: string;
  receiptNumber?: string;
  movement?: Movement;
  evidence?: IntakeEvidence | null;
}> {
  const cleanName = input.name.trim().slice(0, 120);
  if (!cleanName) throw new Error('El nombre del producto es obligatorio.');
  if (input.minStock < 0 || Number.isNaN(input.minStock)) {
    throw new Error('El stock mínimo no puede ser negativo.');
  }
  const initialQty = Number(input.initialStock ?? 0);
  if (initialQty < 0 || Number.isNaN(initialQty)) {
    throw new Error('La cantidad inicial no puede ser negativa.');
  }
  if (input.integerOnly && initialQty > 0 && !Number.isInteger(initialQty)) {
    throw new Error(`La cantidad inicial debe ser un número entero para ${input.unit}.`);
  }

  const resolvedProductPhoto = (input.productPhotoDataUrl || input.photoDataUrl)?.trim();
  const resolvedDocumentPhoto = input.documentPhotoDataUrl?.trim();
  const mustValidateEvidence = initialQty > 0 || input.requireEvidence === true;

  if (mustValidateEvidence && input.requireEvidence !== false) {
    validateIntakeEvidenceInput({
      productPhotoDataUrl: resolvedProductPhoto,
      documentPhotoDataUrl: resolvedDocumentPhoto,
      documentType: input.documentType || 'FACTURA',
      documentNumber: input.documentNumber || input.documentRef,
      documentNoNumber: input.documentNoNumber,
    });
  }

  const serverTime = await fetchBoliviaServerTime();
  const year = serverTime.year;
  const entryDateIso = input.entryDate?.trim()
    ? `${input.entryDate.slice(0, 10)}T${serverTime.time24}-04:00`
    : serverTime.utcIso;

  const opSuffix = input.operationId ? sanitizeIdSegment(input.operationId) : '';
  const productId = opSuffix ? `prod_${opSuffix}` : makeId('prod');
  const skuCounterRef = doc(db, 'counters', 'product_sku');
  const movCounterRef = doc(db, 'counters', `movement_${year}`);
  const receiptCounterRef = doc(db, 'counters', `receipt_${year}`);
  const prodRef = doc(db, 'products', productId);
  const movId = opSuffix ? `mov_${opSuffix}` : makeId('mov');
  const movRef = doc(db, 'movements', movId);
  const evRef = doc(db, 'intakeEvidences', movId);
  const auditId = makeId('aud');
  const auditRef = doc(db, 'auditLogs', auditId);

  const cleanSupplierName = input.supplierName?.trim().slice(0, 120) || '';
  const supplierKey = cleanSupplierName ? normalizeSupplierLockKey(cleanSupplierName) : '';
  const supplierLockRef = supplierKey ? doc(db, 'supplierCodes', supplierKey) : null;

  const resolvedDocType: ReceiptDocumentType = input.documentType || 'FACTURA';
  const resolvedDocNumber = input.documentNoNumber
    ? 'SIN NUMERACIÓN'
    : (input.documentNumber || input.documentRef || '').trim().slice(0, 80);
  const resolvedDocDate = (input.documentDate?.trim() || input.entryDate?.trim() || serverTime.dateIso).slice(0, 20);

  try {
    const txResult = await runTransaction(db, async (tx) => {
      // ALL READS FIRST (including idempotency check)
      const [existingProdSnap, existingMovSnap, existingEvSnap, skuCounterSnap, movCounterSnap, receiptCounterSnap, supLockSnap] =
        await Promise.all([
          tx.get(prodRef),
          initialQty > 0 ? tx.get(movRef) : Promise.resolve(null),
          initialQty > 0 ? tx.get(evRef) : Promise.resolve(null),
          tx.get(skuCounterRef),
          initialQty > 0 ? tx.get(movCounterRef) : Promise.resolve(null),
          initialQty > 0 ? tx.get(receiptCounterRef) : Promise.resolve(null),
          supplierLockRef ? tx.get(supplierLockRef) : Promise.resolve(null),
        ]);

      if (opSuffix && existingProdSnap.exists()) {
        const existingProduct = existingProdSnap.data() as Product;
        const existingMov = existingMovSnap?.exists() ? (existingMovSnap.data() as Movement) : undefined;
        const existingEv = existingEvSnap?.exists() ? (existingEvSnap.data() as IntakeEvidence) : null;
        return {
          product: existingProduct,
          assignedSku: existingProduct.sku || existingProduct.code,
          movementNumber: existingMov?.movementNumber,
          receiptNumber: existingMov?.receiptNumber,
          movement: existingMov,
          evidence: existingEv,
        };
      }

      let seq = skuCounterSnap.exists() ? Number(skuCounterSnap.data().value || 0) + 1 : 1;
      let assignedSku = `SST-${String(seq).padStart(6, '0')}`;
      let codeRef = doc(db, 'productCodes', assignedSku);
      let codeSnap = await tx.get(codeRef);

      let attempts = 0;
      while (codeSnap.exists() && attempts < 25) {
        seq += 1;
        assignedSku = `SST-${String(seq).padStart(6, '0')}`;
        codeRef = doc(db, 'productCodes', assignedSku);
        codeSnap = await tx.get(codeRef);
        attempts += 1;
      }
      if (codeSnap.exists()) {
        throw new Error('APP_ERR:No se pudo reservar un SKU secuencial libre. Intenta nuevamente.');
      }

      let resolvedSupplierId: string | undefined;
      let createSupplierDoc = false;
      if (cleanSupplierName && supplierKey && supplierLockRef) {
        if (supLockSnap && supLockSnap.exists()) {
          resolvedSupplierId = String(supLockSnap.data().targetId || '');
        } else {
          resolvedSupplierId = makeId('sup');
          createSupplierDoc = true;
        }
      }

      const productData = stripUndefined({
        id: productId,
        code: assignedSku,
        sku: assignedSku,
        name: cleanName,
        category: input.category.trim().slice(0, 60) || 'Otros',
        subcategory: input.subcategory?.trim() ? input.subcategory.trim().slice(0, 60) : undefined,
        supplierId: resolvedSupplierId,
        supplierName: cleanSupplierName || undefined,
        brand: input.brand?.trim() ? input.brand.trim().slice(0, 80) : undefined,
        model: input.model?.trim() ? input.model.trim().slice(0, 80) : undefined,
        color: input.color?.trim() ? input.color.trim().slice(0, 40) : undefined,
        presentation: input.presentation?.trim() ? input.presentation.trim().slice(0, 80) : undefined,
        description: input.description?.trim() ? input.description.trim().slice(0, 500) : undefined,
        unit: input.unit.trim().slice(0, 30) || 'Unidades',
        integerOnly: Boolean(input.integerOnly),
        stock: initialQty,
        minStock: Number(input.minStock),
        minStockConfigured:
          input.minStockConfigured !== undefined
            ? Boolean(input.minStockConfigured)
            : Number(input.minStock) > 0,
        targetStock:
          input.targetStock !== undefined && input.targetStock > 0
            ? Number(input.targetStock)
            : undefined,
        avgDailyConsumption:
          input.avgDailyConsumption !== undefined && input.avgDailyConsumption > 0
            ? Number(input.avgDailyConsumption)
            : undefined,
        leadTimeDays:
          input.leadTimeDays !== undefined && input.leadTimeDays > 0
            ? Number(input.leadTimeDays)
            : undefined,
        location: input.location?.trim() ? input.location.trim().slice(0, 100) : undefined,
        rackNumber: input.rackNumber?.trim() ? input.rackNumber.trim().slice(0, 40) : undefined,
        sectorArea: input.sectorArea?.trim() ? input.sectorArea.trim().slice(0, 80) : undefined,
        observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
        photoDataUrl: resolvedProductPhoto ? resolvedProductPhoto.slice(0, 280000) : undefined,
        active: true,
        createdBy: actor.uid,
        createdByName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      let movementNumber: string | undefined;
      let receiptNumber: string | undefined;
      let nextMovSeq = 0;
      let nextReceiptSeq = 0;

      if (initialQty > 0) {
        nextMovSeq = movCounterSnap?.exists() ? Number(movCounterSnap.data().value || 0) + 1 : 1;
        movementNumber = `MOV-${year}-${String(nextMovSeq).padStart(6, '0')}`;
        nextReceiptSeq = receiptCounterSnap?.exists() ? Number(receiptCounterSnap.data().value || 0) + 1 : 1;
        receiptNumber = `COMP-ING-${year}-${String(nextReceiptSeq).padStart(6, '0')}`;
      }

      // ALL WRITES
      tx.set(skuCounterRef, {
        id: 'product_sku',
        value: seq,
        updatedAt: serverTimestamp(),
      });
      tx.set(codeRef, {
        code: assignedSku,
        targetId: productId,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });

      if (createSupplierDoc && resolvedSupplierId && supplierLockRef) {
        tx.set(supplierLockRef, {
          code: supplierKey,
          targetId: resolvedSupplierId,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
        tx.set(doc(db, 'suppliers', resolvedSupplierId), {
          id: resolvedSupplierId,
          name: cleanSupplierName,
          normalizedName: supplierKey,
          active: true,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(prodRef, productData);

      let createdMovement: Movement | undefined;
      let createdEvidence: IntakeEvidence | null = null;

      if (initialQty > 0 && movementNumber && receiptNumber) {
        tx.set(movCounterRef, { id: `movement_${year}`, value: nextMovSeq, updatedAt: serverTimestamp() });
        tx.set(receiptCounterRef, { id: `receipt_${year}`, value: nextReceiptSeq, updatedAt: serverTimestamp() });

        const pdfFilename = buildReceiptPdfFilename('NUEVO_INGRESO', receiptNumber, movementNumber);
        const hasDualEvidence = Boolean(resolvedProductPhoto && resolvedDocumentPhoto);

        const movementPayload = stripUndefined({
          id: movId,
          movementNumber,
          receiptNumber,
          type: 'INGRESO' as MovementType,
          operationSubtype: 'NUEVO_INGRESO' as IntakeOperationSubtype,
          productId,
          productCode: assignedSku,
          productName: cleanName,
          productUnit: productData.unit,
          productDescription: productData.description,
          productModel: productData.model,
          productColor: productData.color,
          quantity: initialQty,
          previousStock: 0,
          newStock: initialQty,
          reason: resolvedDocNumber
            ? `Nuevo ingreso (${formatReceiptDocumentTypeLabel(resolvedDocType)}: ${resolvedDocNumber})`
            : 'Nuevo ingreso de producto a almacén',
          supplier: cleanSupplierName || undefined,
          invoiceRef: resolvedDocNumber || undefined,
          documentType: resolvedDocType,
          documentNumber: resolvedDocNumber || undefined,
          documentDate: resolvedDocDate,
          documentNoNumber: Boolean(input.documentNoNumber),
          location: productData.location,
          rackNumber: productData.rackNumber,
          sectorArea: productData.sectorArea,
          hasEvidence: hasDualEvidence,
          receiptPdfFilename: pdfFilename,
          operationId: input.operationId?.slice(0, 128),
          observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
          status: 'CONFIRMADO' as const,
          responsibleUid: actor.uid,
          responsibleName: getSafeActorName(actor),
          responsibleEmail: getSafeActorEmail(actor),
          movementDate: entryDateIso,
          createdAt: serverTimestamp(),
        });

        tx.set(movRef, movementPayload);

        if (hasDualEvidence && resolvedProductPhoto && resolvedDocumentPhoto) {
          const evPayload: IntakeEvidence = stripUndefined({
            movementId: movId,
            productPhotoDataUrl: resolvedProductPhoto.slice(0, 280000),
            documentPhotoDataUrl: resolvedDocumentPhoto.slice(0, 280000),
            documentType: resolvedDocType,
            documentNumber: resolvedDocNumber || undefined,
            documentDate: resolvedDocDate,
            uploadedByUid: actor.uid,
            createdAt: serverTimestamp(),
          });
          tx.set(evRef, evPayload);
          createdEvidence = evPayload;
        }

        createdMovement = {
          ...(movementPayload as unknown as Movement),
          createdAt: serverTime.utcIso,
        };
      }

      tx.set(auditRef, {
        id: auditId,
        action: 'PRODUCTO_CREADO',
        detail: `SKU ${assignedSku} (${cleanName}) creado en ${productData.category}${initialQty > 0 ? ` con ingreso ${initialQty} ${productData.unit} (${receiptNumber || ''})` : ''}.`,
        targetId: productId,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });

      return {
        product: {
          ...(productData as unknown as Product),
          createdAt: serverTime.utcIso,
          updatedAt: serverTime.utcIso,
        },
        assignedSku,
        movementNumber,
        receiptNumber,
        movement: createdMovement,
        evidence: createdEvidence,
      };
    });

    triggerStockAlertEvaluation().catch(() => undefined);
    return txResult;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('APP_ERR:')) {
      throw new Error(err.message.replace('APP_ERR:', ''));
    }
    handleFirestoreError(err, OperationType.CREATE, `products/${productId}`);
  }
}

export async function createProduct(
  input: CreateProductInput,
  actor: UserAccount,
): Promise<Product> {
  if (!input.code?.trim()) {
    const res = await createNewProductWithAutoSku(input, actor);
    return res.product;
  }

  const normalizedCode = sanitizeIdSegment(input.code);
  if (!normalizedCode) {
    throw new Error('El código del producto solo puede contener letras, números, guiones o guiones bajos.');
  }
  const cleanName = input.name.trim().slice(0, 120);
  if (!cleanName) throw new Error('El nombre del producto es obligatorio.');
  if (input.minStock < 0 || Number.isNaN(input.minStock)) {
    throw new Error('El stock mínimo no puede ser negativo.');
  }

  const productId = makeId('prod');
  const codeRef = doc(db, 'productCodes', normalizedCode);
  const prodRef = doc(db, 'products', productId);
  const auditId = makeId('aud');
  const auditRef = doc(db, 'auditLogs', auditId);

  const productData = stripUndefined({
    id: productId,
    code: normalizedCode,
    sku: normalizedCode,
    name: cleanName,
    category: input.category.trim().slice(0, 60) || 'Otros',
    subcategory: input.subcategory?.trim() ? input.subcategory.trim().slice(0, 60) : undefined,
    supplierName: input.supplierName?.trim() ? input.supplierName.trim().slice(0, 120) : undefined,
    brand: input.brand?.trim() ? input.brand.trim().slice(0, 80) : undefined,
    model: input.model?.trim() ? input.model.trim().slice(0, 80) : undefined,
    color: input.color?.trim() ? input.color.trim().slice(0, 40) : undefined,
    presentation: input.presentation?.trim() ? input.presentation.trim().slice(0, 80) : undefined,
    description: input.description?.trim() ? input.description.trim().slice(0, 500) : undefined,
    unit: input.unit.trim().slice(0, 30) || 'Unidades',
    integerOnly: Boolean(input.integerOnly),
    stock: 0,
    minStock: Number(input.minStock),
    location: input.location?.trim() ? input.location.trim().slice(0, 100) : undefined,
    observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
    photoDataUrl: input.photoDataUrl ? input.photoDataUrl.slice(0, 280000) : undefined,
    active: true,
    createdBy: actor.uid,
    createdByName: getSafeActorName(actor),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(codeRef);
      if (codeSnap.exists()) {
        throw new Error(`DUPLICATE_CODE:Ya existe un producto con el código ${normalizedCode}.`);
      }
      tx.set(codeRef, {
        code: normalizedCode,
        targetId: productId,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
      tx.set(prodRef, productData);
      tx.set(auditRef, {
        id: auditId,
        action: 'PRODUCTO_CREADO',
        detail: `Producto ${normalizedCode} (${cleanName}) registrado en categoría ${productData.category}.`,
        targetId: productId,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });
    });

    return {
      ...(productData as unknown as Product),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('DUPLICATE_CODE:')) {
      throw new Error(err.message.replace('DUPLICATE_CODE:', ''));
    }
    handleFirestoreError(err, OperationType.CREATE, `products/${productId}`);
  }
}

export function extractFirestoreTimestampMs(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof value === 'object' && value !== null) {
    const obj = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    const secs = obj.seconds ?? obj._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return secs * 1000;
    }
  }
  return null;
}

export async function updateProduct(
  productId: string,
  updates: {
    name: string;
    category: string;
    subcategory?: string;
    supplierName?: string;
    brand?: string;
    model?: string;
    color?: string;
    presentation?: string;
    description?: string;
    unit: string;
    integerOnly: boolean;
    minStock: number;
    minStockConfigured?: boolean;
    targetStock?: number;
    avgDailyConsumption?: number;
    leadTimeDays?: number;
    location?: string;
    rackNumber?: string;
    sectorArea?: string;
    observations?: string;
    photoDataUrl?: string;
    active: boolean;
    expectedUpdatedAtMs?: number | null;
  },
  actor: UserAccount,
): Promise<void> {
  const prodRef = doc(db, 'products', productId);
  const auditId = makeId('aud');
  const cleanSupplierName = updates.supplierName?.trim().slice(0, 120) || '';
  const supplierKey = cleanSupplierName ? normalizeSupplierLockKey(cleanSupplierName) : '';
  const supplierLockRef = supplierKey ? doc(db, 'supplierCodes', supplierKey) : null;

  try {
    await runTransaction(db, async (tx) => {
      const [snap, supLockSnap] = await Promise.all([
        tx.get(prodRef),
        supplierLockRef ? tx.get(supplierLockRef) : Promise.resolve(null),
      ]);
      if (!snap.exists()) throw new Error('Producto no encontrado.');
      const currentUpdatedMs = extractFirestoreTimestampMs(snap.data().updatedAt);
      if (
        updates.expectedUpdatedAtMs &&
        currentUpdatedMs &&
        currentUpdatedMs > updates.expectedUpdatedAtMs + 1500
      ) {
        throw new Error(
          'CONFLICT_ERR:Este producto fue actualizado en otro dispositivo mientras lo editabas. Cierra, revisa los valores vigentes y vuelve a guardar.',
        );
      }

      let resolvedSupplierId: string | undefined;
      let createSupplierDoc = false;
      if (cleanSupplierName && supplierKey && supplierLockRef) {
        if (supLockSnap && supLockSnap.exists()) {
          resolvedSupplierId = String(supLockSnap.data().targetId || '');
        } else {
          resolvedSupplierId = makeId('sup');
          createSupplierDoc = true;
        }
      }

      if (createSupplierDoc && resolvedSupplierId && supplierLockRef) {
        tx.set(supplierLockRef, {
          code: supplierKey,
          targetId: resolvedSupplierId,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
        tx.set(doc(db, 'suppliers', resolvedSupplierId), {
          id: resolvedSupplierId,
          name: cleanSupplierName,
          normalizedName: supplierKey,
          active: true,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(
        prodRef,
        stripUndefined({
          name: updates.name.trim().slice(0, 120),
          category: updates.category.trim().slice(0, 60),
          subcategory: updates.subcategory?.trim() ? updates.subcategory.trim().slice(0, 60) : undefined,
          supplierId: resolvedSupplierId,
          supplierName: cleanSupplierName || undefined,
          brand: updates.brand?.trim() ? updates.brand.trim().slice(0, 80) : undefined,
          model: updates.model?.trim() ? updates.model.trim().slice(0, 80) : undefined,
          color: updates.color?.trim() ? updates.color.trim().slice(0, 40) : undefined,
          presentation: updates.presentation?.trim() ? updates.presentation.trim().slice(0, 80) : undefined,
          description: updates.description?.trim() ? updates.description.trim().slice(0, 500) : undefined,
          unit: updates.unit.trim().slice(0, 30),
          integerOnly: updates.integerOnly,
          minStock: Math.max(0, Number(updates.minStock)),
          minStockConfigured:
            updates.minStockConfigured !== undefined
              ? Boolean(updates.minStockConfigured)
              : Number(updates.minStock) > 0,
          targetStock:
            updates.targetStock !== undefined && updates.targetStock > 0
              ? Number(updates.targetStock)
              : undefined,
          avgDailyConsumption:
            updates.avgDailyConsumption !== undefined && updates.avgDailyConsumption > 0
              ? Number(updates.avgDailyConsumption)
              : undefined,
          leadTimeDays:
            updates.leadTimeDays !== undefined && updates.leadTimeDays > 0
              ? Number(updates.leadTimeDays)
              : undefined,
          location: updates.location?.trim() ? updates.location.trim().slice(0, 100) : undefined,
          rackNumber: updates.rackNumber?.trim() ? updates.rackNumber.trim().slice(0, 40) : undefined,
          sectorArea: updates.sectorArea?.trim() ? updates.sectorArea.trim().slice(0, 80) : undefined,
          observations: updates.observations?.trim() ? updates.observations.trim().slice(0, 500) : undefined,
          photoDataUrl: updates.photoDataUrl ? updates.photoDataUrl.slice(0, 280000) : undefined,
          active: updates.active,
          updatedAt: serverTimestamp(),
        }),
      );
      tx.set(doc(db, 'auditLogs', auditId), {
        id: auditId,
        action: 'PRODUCTO_ACTUALIZADO',
        detail: `Producto ${snap.data().sku || snap.data().code} (${updates.name}) actualizado.`,
        targetId: productId,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });
    });
    triggerStockAlertEvaluation().catch(() => undefined);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('CONFLICT_ERR:')) {
      throw new Error(err.message.replace('CONFLICT_ERR:', ''));
    }
    handleFirestoreError(err, OperationType.UPDATE, `products/${productId}`);
  }
}

export interface StockIntakeInput {
  operationId?: string;
  productId: string;
  quantity: number;
  dateIso?: string;
  supplier?: string;
  invoiceRef?: string;
  documentType?: ReceiptDocumentType;
  documentNumber?: string;
  documentDate?: string;
  documentNoNumber?: boolean;
  sectorArea?: string;
  rackNumber?: string;
  location?: string;
  observations?: string;
  photoDataUrl?: string;
  productPhotoDataUrl?: string;
  documentPhotoDataUrl?: string;
}

export async function registerStockIntake(
  input: StockIntakeInput,
  actor: UserAccount,
  options?: { allowSeedWithoutDualPhotos?: boolean },
): Promise<{
  movementNumber: string;
  receiptNumber: string;
  previousStock: number;
  newStock: number;
  productCode: string;
  movement: Movement;
  evidence: IntakeEvidence | null;
  product: Product;
}> {
  if (input.quantity <= 0 || Number.isNaN(input.quantity)) {
    throw new Error('La cantidad a ingresar debe ser mayor a cero.');
  }

  const productPhoto = (input.productPhotoDataUrl || input.photoDataUrl)?.trim();
  const documentPhoto = input.documentPhotoDataUrl?.trim();

  if (!options?.allowSeedWithoutDualPhotos) {
    validateIntakeEvidenceInput({
      productPhotoDataUrl: productPhoto,
      documentPhotoDataUrl: documentPhoto,
      documentType: input.documentType || 'FACTURA',
      documentNumber: input.documentNumber || input.invoiceRef,
      documentNoNumber: input.documentNoNumber,
    });
  }

  const serverTime = await fetchBoliviaServerTime();
  const year = serverTime.year;
  const counterId = `movement_${year}`;
  const receiptCounterId = `receipt_${year}`;
  const prodRef = doc(db, 'products', input.productId);
  const counterRef = doc(db, 'counters', counterId);
  const receiptCounterRef = doc(db, 'counters', receiptCounterId);
  const opSuffix = input.operationId ? sanitizeIdSegment(input.operationId) : '';
  const movId = opSuffix ? `mov_${opSuffix}` : makeId('mov');
  const movRef = doc(db, 'movements', movId);
  const evRef = doc(db, 'intakeEvidences', movId);
  const auditId = makeId('aud');
  const auditRef = doc(db, 'auditLogs', auditId);

  const cleanSupplierName = input.supplier?.trim().slice(0, 120) || '';
  const supplierKey = cleanSupplierName ? normalizeSupplierLockKey(cleanSupplierName) : '';
  const supplierLockRef = supplierKey ? doc(db, 'supplierCodes', supplierKey) : null;

  const resolvedDocType: ReceiptDocumentType = input.documentType || 'FACTURA';
  const resolvedDocNumber = input.documentNoNumber
    ? 'SIN NUMERACIÓN'
    : (input.documentNumber || input.invoiceRef || '').trim().slice(0, 80);
  const resolvedDocDate = (
    input.documentDate?.trim() ||
    (input.dateIso ? input.dateIso.slice(0, 10) : serverTime.dateIso)
  ).slice(0, 20);

  try {
    const result = await runTransaction(db, async (tx) => {
      // ALL READS FIRST (including idempotency check)
      const [existingMovSnap, existingEvSnap, prodSnap, counterSnap, receiptCounterSnap, supLockSnap] =
        await Promise.all([
          opSuffix ? tx.get(movRef) : Promise.resolve(null),
          opSuffix ? tx.get(evRef) : Promise.resolve(null),
          tx.get(prodRef),
          tx.get(counterRef),
          tx.get(receiptCounterRef),
          supplierLockRef ? tx.get(supplierLockRef) : Promise.resolve(null),
        ]);

      if (!prodSnap.exists()) throw new Error('APP_ERR:El producto seleccionado no existe.');
      const prod = prodSnap.data() as Product;

      if (opSuffix && existingMovSnap?.exists()) {
        const existingMov = existingMovSnap.data() as Movement;
        const existingEv = existingEvSnap?.exists() ? (existingEvSnap.data() as IntakeEvidence) : null;
        return {
          movementNumber: existingMov.movementNumber,
          receiptNumber: existingMov.receiptNumber || existingMov.movementNumber,
          previousStock: existingMov.previousStock,
          newStock: existingMov.newStock,
          productCode: existingMov.productCode,
          movement: existingMov,
          evidence: existingEv,
          product: prod,
        };
      }

      if (prod.integerOnly && !Number.isInteger(input.quantity)) {
        throw new Error(`APP_ERR:El producto "${prod.name}" se controla por ${prod.unit} enteras.`);
      }

      const nextNum = counterSnap.exists() ? Number(counterSnap.data().value || 0) + 1 : 1;
      const movementNumber = `MOV-${year}-${String(nextNum).padStart(6, '0')}`;
      const nextReceiptNum = receiptCounterSnap.exists()
        ? Number(receiptCounterSnap.data().value || 0) + 1
        : 1;
      const receiptNumber = `COMP-REP-${year}-${String(nextReceiptNum).padStart(6, '0')}`;
      const receiptPdfFilename = buildReceiptPdfFilename(
        'REPOSICION_STOCK',
        receiptNumber,
        movementNumber,
      );

      const prevStock = Number(prod.stock || 0);
      const newStock = Number((prevStock + input.quantity).toFixed(2));
      const prodCode = prod.sku || prod.code;

      if (cleanSupplierName && supplierKey && supplierLockRef && !(supLockSnap && supLockSnap.exists())) {
        const supId = makeId('sup');
        tx.set(supplierLockRef, {
          code: supplierKey,
          targetId: supId,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
        tx.set(doc(db, 'suppliers', supId), {
          id: supId,
          name: cleanSupplierName,
          normalizedName: supplierKey,
          active: true,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(counterRef, {
        id: counterId,
        value: nextNum,
        updatedAt: serverTimestamp(),
      });
      tx.set(receiptCounterRef, {
        id: receiptCounterId,
        value: nextReceiptNum,
        updatedAt: serverTimestamp(),
      });

      tx.update(prodRef, {
        stock: newStock,
        updatedAt: serverTimestamp(),
      });

      const movementDateValue = input.dateIso?.trim()
        ? input.dateIso.length === 10
          ? `${input.dateIso}T${serverTime.time24}-04:00`
          : input.dateIso
        : serverTime.utcIso;

      const hasDualEvidence = Boolean(productPhoto && documentPhoto);

      const movementPayload = stripUndefined({
        id: movId,
        movementNumber,
        receiptNumber,
        type: 'INGRESO' as MovementType,
        operationSubtype: 'REPOSICION_STOCK' as IntakeOperationSubtype,
        productId: prod.id,
        productCode: prodCode,
        productName: prod.name,
        productUnit: prod.unit,
        productDescription: prod.description?.slice(0, 500),
        productModel: prod.model?.slice(0, 80),
        productColor: prod.color?.slice(0, 40),
        quantity: input.quantity,
        previousStock: prevStock,
        newStock,
        reason: resolvedDocNumber
          ? `Reposición de stock (${formatReceiptDocumentTypeLabel(resolvedDocType)}: ${resolvedDocNumber})`
          : 'Reposición de inventario a almacén',
        supplier: cleanSupplierName || prod.supplierName || undefined,
        invoiceRef: resolvedDocNumber || undefined,
        documentType: resolvedDocType,
        documentNumber: resolvedDocNumber || undefined,
        documentDate: resolvedDocDate,
        documentNoNumber: Boolean(input.documentNoNumber),
        location: input.location?.trim()?.slice(0, 100) || prod.location,
        rackNumber: input.rackNumber?.trim()?.slice(0, 40) || prod.rackNumber,
        sectorArea: input.sectorArea?.trim()?.slice(0, 80) || prod.sectorArea,
        hasEvidence: hasDualEvidence || Boolean(productPhoto),
        receiptPdfFilename,
        operationId: input.operationId?.slice(0, 128),
        observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
        status: 'CONFIRMADO' as const,
        responsibleUid: actor.uid,
        responsibleName: getSafeActorName(actor),
        responsibleEmail: getSafeActorEmail(actor),
        movementDate: movementDateValue,
        createdAt: serverTimestamp(),
      });

      tx.set(movRef, movementPayload);

      let evidenceObj: IntakeEvidence | null = null;
      if (hasDualEvidence && productPhoto && documentPhoto) {
        const evPayload = stripUndefined({
          movementId: movId,
          productPhotoDataUrl: productPhoto.slice(0, 280000),
          documentPhotoDataUrl: documentPhoto.slice(0, 280000),
          documentType: resolvedDocType,
          documentNumber: resolvedDocNumber || undefined,
          documentDate: resolvedDocDate,
          uploadedByUid: actor.uid,
          createdAt: serverTimestamp(),
        });
        tx.set(evRef, evPayload);
        evidenceObj = evPayload as unknown as IntakeEvidence;
      } else if (productPhoto) {
        const evPayload = stripUndefined({
          movementId: movId,
          photoDataUrl: productPhoto.slice(0, 280000),
          uploadedByUid: actor.uid,
          createdAt: serverTimestamp(),
        });
        tx.set(evRef, evPayload);
        evidenceObj = evPayload as unknown as IntakeEvidence;
      }

      tx.set(auditRef, {
        id: auditId,
        action: 'REPOSICION_STOCK',
        detail: `${movementNumber} (${receiptNumber}): +${input.quantity} ${prod.unit} de ${prodCode} (${prevStock} -> ${newStock}).`,
        targetId: prod.id,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });

      const movementClient: Movement = {
        ...(movementPayload as unknown as Movement),
        createdAt: serverTime.utcIso,
      };

      const updatedProduct: Product = {
        ...prod,
        stock: newStock,
      };

      return {
        movementNumber,
        receiptNumber,
        previousStock: prevStock,
        newStock,
        productCode: prodCode,
        movement: movementClient,
        evidence: evidenceObj,
        product: updatedProduct,
      };
    });

    triggerStockAlertEvaluation().catch(() => undefined);
    return result;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('APP_ERR:')) {
      throw new Error(err.message.replace('APP_ERR:', ''));
    }
    handleFirestoreError(err, OperationType.WRITE, `products/${input.productId}`);
  }
}

export async function saveIntakeDraft(
  params: {
    draftId?: string;
    operationSubtype: IntakeOperationSubtype;
    productId?: string;
    title: string;
    payload: IntakeDraftPayload;
  },
  actor: UserAccount,
): Promise<IntakeDraft> {
  const draftId = params.draftId && sanitizeIdSegment(params.draftId)
    ? params.draftId
    : makeId('drf');
  const nowIso = new Date().toISOString();
  const safePayload = stripUndefined({
    ...params.payload,
    productPhotoDataUrl: params.payload.productPhotoDataUrl
      ? params.payload.productPhotoDataUrl.slice(0, 280000)
      : undefined,
    documentPhotoDataUrl: params.payload.documentPhotoDataUrl
      ? params.payload.documentPhotoDataUrl.slice(0, 280000)
      : undefined,
  });

  const draftDocRef = doc(db, 'intakeDrafts', draftId);
  const existingSnap = params.draftId ? await getDoc(draftDocRef).catch(() => null) : null;

  try {
    if (existingSnap && existingSnap.exists()) {
      const existingData = existingSnap.data() as IntakeDraft;
      const updatePatch = stripUndefined({
        operationSubtype: params.operationSubtype,
        status: 'BORRADOR' as const,
        productId: params.productId || undefined,
        title: params.title.trim().slice(0, 160) || 'Borrador de ingreso',
        payload: safePayload,
        updatedAtIso: nowIso,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(draftDocRef, updatePatch);
      return {
        ...existingData,
        ...(updatePatch as unknown as Partial<IntakeDraft>),
        updatedAt: nowIso,
      };
    }

    const createPayload = stripUndefined({
      id: draftId,
      operationSubtype: params.operationSubtype,
      status: 'BORRADOR' as const,
      productId: params.productId || undefined,
      title: params.title.trim().slice(0, 160) || 'Borrador de ingreso',
      payload: safePayload,
      createdByUid: actor.uid,
      createdByName: getSafeActorName(actor),
      updatedAtIso: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(draftDocRef, createPayload);
    return {
      ...(createPayload as unknown as IntakeDraft),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `intakeDrafts/${draftId}`);
  }
}

export async function deleteIntakeDraft(draftId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'intakeDrafts', draftId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `intakeDrafts/${draftId}`);
  }
}

export async function registerInventoryMovement(
  input: {
    productId: string;
    type: Extract<MovementType, 'EGRESO' | 'DEVOLUCION' | 'TRANSFERENCIA' | 'DOTACION' | 'AJUSTE'>;
    quantity: number;
    direction?: 'IN' | 'OUT';
    documentRef?: string;
    reason: string;
    observations?: string;
  },
  actor: UserAccount,
): Promise<{ movementNumber: string; previousStock: number; newStock: number }> {
  if (input.quantity <= 0 || Number.isNaN(input.quantity)) {
    throw new Error('La cantidad del movimiento debe ser mayor a cero.');
  }
  if (!input.reason.trim()) {
    throw new Error('Debes indicar el motivo o detalle del movimiento.');
  }

  const serverTime = await fetchBoliviaServerTime();
  const year = serverTime.year;
  const counterId = `movement_${year}`;
  const prodRef = doc(db, 'products', input.productId);
  const counterRef = doc(db, 'counters', counterId);
  const movId = makeId('mov');
  const auditId = makeId('aud');

  const isInbound =
    input.type === 'DEVOLUCION' || (input.type === 'AJUSTE' && input.direction === 'IN');

  if (input.type === 'AJUSTE' && !isAdminAccount(actor)) {
    throw new Error('Solo el administrador puede ejecutar movimientos de ajuste directo.');
  }

  try {
    const movRes = await runTransaction(db, async (tx) => {
      const [prodSnap, counterSnap] = await Promise.all([tx.get(prodRef), tx.get(counterRef)]);
      if (!prodSnap.exists()) throw new Error('APP_ERR:Producto no encontrado.');
      const prod = prodSnap.data() as Product;

      if (prod.integerOnly && !Number.isInteger(input.quantity)) {
        throw new Error(`APP_ERR:El producto "${prod.name}" se controla por ${prod.unit} enteras.`);
      }

      const prevStock = Number(prod.stock || 0);
      if (!isInbound && prevStock < input.quantity) {
        throw new Error(
          `APP_ERR:Stock insuficiente para ${prod.name}. Disponible: ${prevStock} ${prod.unit}.`,
        );
      }

      const newStock = isInbound
        ? Number((prevStock + input.quantity).toFixed(2))
        : Number((prevStock - input.quantity).toFixed(2));

      const nextNum = counterSnap.exists() ? Number(counterSnap.data().value || 0) + 1 : 1;
      const movementNumber = `MOV-${year}-${String(nextNum).padStart(6, '0')}`;
      const prodCode = prod.sku || prod.code;

      tx.set(counterRef, { id: counterId, value: nextNum, updatedAt: serverTimestamp() });
      tx.update(prodRef, { stock: newStock, updatedAt: serverTimestamp() });
      tx.set(
        doc(db, 'movements', movId),
        stripUndefined({
          id: movId,
          movementNumber,
          type: input.type,
          productId: prod.id,
          productCode: prodCode,
          productName: prod.name,
          productUnit: prod.unit,
          quantity: input.quantity,
          previousStock: prevStock,
          newStock,
          reason: input.reason.trim().slice(0, 400),
          invoiceRef: input.documentRef?.trim() ? input.documentRef.trim().slice(0, 80) : undefined,
          observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
          status: 'CONFIRMADO',
          responsibleUid: actor.uid,
          responsibleName: getSafeActorName(actor),
          responsibleEmail: getSafeActorEmail(actor),
          movementDate: serverTime.utcIso,
          createdAt: serverTimestamp(),
        }),
      );
      tx.set(doc(db, 'auditLogs', auditId), {
        id: auditId,
        action: `MOVIMIENTO_${input.type}`,
        detail: `${movementNumber}: ${input.type} de ${input.quantity} ${prod.unit} (${prodCode}) · ${prevStock} -> ${newStock}.`,
        targetId: prod.id,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });

      return { movementNumber, previousStock: prevStock, newStock };
    });
    triggerStockAlertEvaluation().catch(() => undefined);
    return movRes;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('APP_ERR:')) {
      throw new Error(err.message.replace('APP_ERR:', ''));
    }
    handleFirestoreError(err, OperationType.WRITE, `products/${input.productId}`);
  }
}

export interface CreateWorkerInput {
  code?: string;
  fullName: string;
  documentId?: string;
  position: string;
  area: string;
  department?: string;
  site?: string;
  photoDataUrl?: string;
  hireDate: string;
  status: WorkerStatus;
  observations?: string;
  minSeqHint?: number;
}

export async function fetchNextWorkerCodeSeq(workers: Pick<Worker, 'code'>[] = []): Promise<number> {
  const localMax = computeMaxExistingWorkerSeq(workers);
  try {
    const snap = await getDoc(doc(db, 'counters', 'worker_code'));
    const counterVal = snap.exists() ? Number(snap.data().value || 0) : 0;
    return Math.max(counterVal, localMax) + 1;
  } catch {
    return localMax + 1;
  }
}

export async function createWorker(
  input: CreateWorkerInput,
  actor: UserAccount,
): Promise<Worker> {
  const cleanName = input.fullName.trim().slice(0, 120);
  if (!cleanName) throw new Error('El nombre completo del trabajador es obligatorio.');
  const cleanPosition = input.position.trim().slice(0, 80);
  if (!cleanPosition) throw new Error('El cargo del trabajador es obligatorio.');
  const cleanArea = input.area.trim().slice(0, 80);
  if (!cleanArea) throw new Error('El área del trabajador es obligatoria.');

  const workerId = makeId('emp');
  const workerCounterRef = doc(db, 'counters', 'worker_code');
  const workerRef = doc(db, 'workers', workerId);
  const auditId = makeId('aud');
  const minSeqHint = Math.max(0, Math.floor(Number(input.minSeqHint || 0)));

  try {
    const createdWorker = await runTransaction(db, async (tx) => {
      // ALL READS FIRST
      const counterSnap = await tx.get(workerCounterRef);
      const currentCounter = counterSnap.exists() ? Number(counterSnap.data().value || 0) : 0;
      let seq = Math.max(currentCounter, minSeqHint) + 1;

      let assignedCode = buildAutoWorkerCode(cleanName, seq);
      let codeRef = doc(db, 'workerCodes', assignedCode);
      let codeSnap = await tx.get(codeRef);

      let attempts = 0;
      while (codeSnap.exists() && attempts < 25) {
        seq += 1;
        assignedCode = buildAutoWorkerCode(cleanName, seq);
        codeRef = doc(db, 'workerCodes', assignedCode);
        codeSnap = await tx.get(codeRef);
        attempts += 1;
      }

      if (codeSnap.exists()) {
        throw new Error('APP_ERR:No se pudo asignar un código correlativo único libre. Intenta nuevamente.');
      }

      const workerData = stripUndefined({
        id: workerId,
        code: assignedCode,
        fullName: cleanName,
        documentId: input.documentId?.trim() ? input.documentId.trim().slice(0, 40) : undefined,
        position: cleanPosition,
        area: cleanArea,
        department: input.department?.trim() ? input.department.trim().slice(0, 80) : undefined,
        site: input.site?.trim() ? input.site.trim().slice(0, 80) : undefined,
        photoDataUrl: input.photoDataUrl ? input.photoDataUrl.slice(0, 280000) : undefined,
        hireDate: input.hireDate || new Date().toISOString().slice(0, 10),
        status: input.status || 'ACTIVO',
        observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
        totalDeliveries: 0,
        totalUnitsDelivered: 0,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // ALL WRITES
      tx.set(workerCounterRef, {
        id: 'worker_code',
        value: seq,
        updatedAt: serverTimestamp(),
      });
      tx.set(codeRef, {
        code: assignedCode,
        targetId: workerId,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
      tx.set(workerRef, workerData);
      tx.set(doc(db, 'auditLogs', auditId), {
        id: auditId,
        action: 'PERSONAL_REGISTRADO',
        detail: `Trabajador ${assignedCode} (${cleanName}) registrado en ${cleanArea}.`,
        targetId: workerId,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });

      return workerData as unknown as Worker;
    });

    return createdWorker;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('APP_ERR:')) {
      throw new Error(err.message.replace('APP_ERR:', ''));
    }
    handleFirestoreError(err, OperationType.CREATE, `workers/${workerId}`);
  }
}

export async function updateWorker(
  workerId: string,
  updates: {
    fullName: string;
    documentId?: string;
    position: string;
    area: string;
    department?: string;
    site?: string;
    photoDataUrl?: string;
    hireDate: string;
    status: WorkerStatus;
    observations?: string;
    expectedUpdatedAtMs?: number | null;
  },
  actor: UserAccount,
): Promise<void> {
  const workerRef = doc(db, 'workers', workerId);
  const auditId = makeId('aud');
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(workerRef);
      if (!snap.exists()) throw new Error('Trabajador no encontrado.');
      const currentUpdatedMs = extractFirestoreTimestampMs(snap.data().updatedAt);
      if (
        updates.expectedUpdatedAtMs &&
        currentUpdatedMs &&
        currentUpdatedMs > updates.expectedUpdatedAtMs + 1500
      ) {
        throw new Error(
          'CONFLICT_ERR:La ficha de este trabajador fue actualizada desde otro equipo. Actualiza los datos antes de guardar cambios.',
        );
      }
      // Permanent worker code is NEVER altered even if fullName is edited
      tx.update(
        workerRef,
        stripUndefined({
          fullName: updates.fullName.trim().slice(0, 120),
          documentId: updates.documentId?.trim() ? updates.documentId.trim().slice(0, 40) : undefined,
          position: updates.position.trim().slice(0, 80),
          area: updates.area.trim().slice(0, 80),
          department: updates.department?.trim() ? updates.department.trim().slice(0, 80) : undefined,
          site: updates.site?.trim() ? updates.site.trim().slice(0, 80) : undefined,
          photoDataUrl: updates.photoDataUrl ? updates.photoDataUrl.slice(0, 280000) : undefined,
          hireDate: updates.hireDate,
          status: updates.status,
          observations: updates.observations?.trim() ? updates.observations.trim().slice(0, 500) : undefined,
          updatedAt: serverTimestamp(),
        }),
      );
      tx.set(doc(db, 'auditLogs', auditId), {
        id: auditId,
        action: 'PERSONAL_ACTUALIZADO',
        detail: `Ficha de ${snap.data().code} (${updates.fullName}) actualizada · Estado: ${updates.status}.`,
        targetId: workerId,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('CONFLICT_ERR:')) {
      throw new Error(err.message.replace('CONFLICT_ERR:', ''));
    }
    handleFirestoreError(err, OperationType.UPDATE, `workers/${workerId}`);
  }
}

export interface RegisterDeliveryInput {
  operationId?: string;
  productId: string;
  workerId: string;
  quantity: number;
  deliveryType: DeliveryType;
  productStatus?: string;
  internalDocNumber?: string;
  workerConformity?: boolean;
  productPhotoDataUrl: string;
  receiverPhotoDataUrl: string;
  wearReason?: string;
  oldProductPhotoDataUrl?: string;
  oldProductPhotoStatus: OldPhotoStatus;
  oldProductPhotoUnavailableReason?: string;
  observations?: string;
  previousDelivery?: Delivery | null;
}

export async function registerDelivery(
  input: RegisterDeliveryInput,
  actor: UserAccount,
): Promise<{ delivery: Delivery; evidence: DeliveryEvidence }> {
  if (!input.productPhotoDataUrl || input.productPhotoDataUrl.length < 20) {
    throw new Error('La fotografía del producto entregado es obligatoria.');
  }
  if (!input.receiverPhotoDataUrl || input.receiverPhotoDataUrl.length < 20) {
    throw new Error('La fotografía de quien recibe es obligatoria.');
  }
  if (input.quantity <= 0 || Number.isNaN(input.quantity)) {
    throw new Error('La cantidad a entregar debe ser mayor a cero.');
  }
  const requiresWearReason =
    input.deliveryType === 'REPOSICION_DESGASTE' || input.deliveryType === 'REPOSICION_DANO';
  if (
    requiresWearReason &&
    input.oldProductPhotoStatus === 'NO_DISPONIBLE' &&
    !input.oldProductPhotoUnavailableReason?.trim()
  ) {
    throw new Error('Indica el motivo por el cual la fotografía del producto anterior no está disponible.');
  }

  const serverTime = await fetchBoliviaServerTime();
  const nowIso = serverTime.utcIso;
  const year = serverTime.year;
  const movCounterRef = doc(db, 'counters', `movement_${year}`);
  const delCounterRef = doc(db, 'counters', `delivery_${year}`);
  const prodRef = doc(db, 'products', input.productId);
  const workerRef = doc(db, 'workers', input.workerId);
  const delId = input.operationId ? sanitizeIdSegment(input.operationId) || makeId('del') : makeId('del');
  const delRef = doc(db, 'deliveries', delId);
  const delEvRef = doc(db, 'deliveryEvidences', delId);
  const movId = makeId('mov');
  const auditId = makeId('aud');

  try {
    const result = await runTransaction(db, async (tx) => {
      // ALL READS FIRST (including idempotency check)
      const [existingDelSnap, existingEvSnap, prodSnap, workerSnap, movCounterSnap, delCounterSnap] =
        await Promise.all([
          tx.get(delRef),
          tx.get(delEvRef),
          tx.get(prodRef),
          tx.get(workerRef),
          tx.get(movCounterRef),
          tx.get(delCounterRef),
        ]);

      if (existingDelSnap.exists()) {
        const existingDel = existingDelSnap.data() as Delivery;
        const existingEv = existingEvSnap.exists()
          ? (existingEvSnap.data() as DeliveryEvidence)
          : {
              deliveryId: existingDel.id,
              productPhotoDataUrl: input.productPhotoDataUrl.slice(0, 280000),
              receiverPhotoDataUrl: input.receiverPhotoDataUrl.slice(0, 280000),
              uploadedByUid: actor.uid,
            };
        return { delivery: existingDel, evidence: existingEv };
      }

      if (!prodSnap.exists()) throw new Error('APP_ERR:El producto seleccionado no existe.');
      if (!workerSnap.exists()) throw new Error('APP_ERR:El trabajador seleccionado no existe.');

      const prod = prodSnap.data() as Product;
      const worker = workerSnap.data() as Worker;
      const prodCode = prod.sku || prod.code;

      if (worker.status !== 'ACTIVO') {
        throw new Error(`APP_ERR:El trabajador ${worker.fullName} se encuentra INACTIVO y no puede recibir dotaciones.`);
      }
      if (prod.integerOnly && !Number.isInteger(input.quantity)) {
        throw new Error(`APP_ERR:El producto "${prod.name}" se controla por ${prod.unit} enteras.`);
      }
      const prevStock = Number(prod.stock || 0);
      if (prevStock <= 0) {
        throw new Error(`APP_ERR:Este producto está agotado (${prod.name}).`);
      }
      if (prevStock < input.quantity) {
        throw new Error(
          `APP_ERR:Stock insuficiente. Disponible: ${prevStock} ${prod.unit}, solicitado: ${input.quantity}.`,
        );
      }

      const nextMovSeq = movCounterSnap.exists() ? Number(movCounterSnap.data().value || 0) + 1 : 1;
      const nextDelSeq = delCounterSnap.exists() ? Number(delCounterSnap.data().value || 0) + 1 : 1;
      const movementNumber = `MOV-${year}-${String(nextMovSeq).padStart(6, '0')}`;
      const actaNumber = `SST-ENT-${year}-${String(nextDelSeq).padStart(6, '0')}`;
      const newStock = Number((prevStock - input.quantity).toFixed(2));
      const delSeqPadded = String(nextDelSeq).padStart(4, '0');
      const pdfFilename = `SST_DOTACION_${sanitizeFilenameSegment(worker.fullName)}_${serverTime.dateIso}_${delSeqPadded}.pdf`;
      const verificationCode = `VER-${year}-${delSeqPadded}-${delId.slice(-6).toUpperCase()}`;

      const elapsedLabel = input.previousDelivery
        ? computeElapsedTimeLabel(input.previousDelivery.deliveredAtIso, nowIso)
        : undefined;

      const reasonLabel = formatDeliveryReasonLabel(input.deliveryType);
      const hasOldPhoto = Boolean(input.oldProductPhotoDataUrl);
      const oldPhotoStatusFinal: OldPhotoStatus =
        input.deliveryType === 'DOTACION_NUEVA' && !hasOldPhoto
          ? 'NO_APLICA'
          : hasOldPhoto
          ? 'DISPONIBLE'
          : input.oldProductPhotoStatus;

      const deliveryRecord: Delivery = stripUndefined({
        id: delId,
        actaNumber,
        movementId: movId,
        productId: prod.id,
        productCode: prodCode,
        productName: prod.name,
        productCategory: prod.category,
        productUnit: prod.unit,
        quantity: input.quantity,
        previousStock: prevStock,
        newStock,
        workerId: worker.id,
        workerCode: worker.code,
        workerName: worker.fullName,
        workerDocumentId: worker.documentId || undefined,
        workerPosition: worker.position,
        workerArea: worker.area,
        workerDepartment: worker.department || undefined,
        workerSite: worker.site || undefined,
        deliveryType: input.deliveryType,
        productStatus: input.productStatus?.trim() ? input.productStatus.trim().slice(0, 60) : 'Nuevo / Óptimo',
        internalDocNumber: input.internalDocNumber?.trim()
          ? input.internalDocNumber.trim().slice(0, 80)
          : undefined,
        workerConformity: Boolean(input.workerConformity),
        verificationCode,
        wearReason: input.wearReason?.trim() ? input.wearReason.trim().slice(0, 300) : undefined,
        previousDeliveryId: input.previousDelivery?.id,
        previousDeliveryDate: input.previousDelivery?.deliveredAtIso,
        previousDeliveryQty: input.previousDelivery?.quantity,
        elapsedTimeLabel: elapsedLabel,
        observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
        oldProductPhotoStatus: oldPhotoStatusFinal,
        oldProductPhotoUnavailableReason:
          oldPhotoStatusFinal === 'NO_DISPONIBLE'
            ? input.oldProductPhotoUnavailableReason?.trim().slice(0, 250)
            : undefined,
        pdfStatus: 'GENERADO' as PdfStatus,
        pdfFilename,
        responsibleUid: actor.uid,
        responsibleName: getSafeActorName(actor),
        responsibleEmail: getSafeActorEmail(actor),
        deliveredAtIso: nowIso,
        createdAt: serverTimestamp(),
      });

      const evidenceRecord: DeliveryEvidence = stripUndefined({
        deliveryId: delId,
        productPhotoDataUrl: input.productPhotoDataUrl.slice(0, 280000),
        receiverPhotoDataUrl: input.receiverPhotoDataUrl.slice(0, 280000),
        oldProductPhotoDataUrl: hasOldPhoto
          ? input.oldProductPhotoDataUrl!.slice(0, 280000)
          : undefined,
        uploadedByUid: actor.uid,
        createdAt: serverTimestamp(),
      });

      const movType: MovementType =
        input.deliveryType === 'DOTACION_NUEVA' || input.deliveryType === 'REPOSICION_DESGASTE'
          ? input.deliveryType
          : 'DOTACION';

      const movementRecord = stripUndefined({
        id: movId,
        movementNumber,
        type: movType,
        productId: prod.id,
        productCode: prodCode,
        productName: prod.name,
        productUnit: prod.unit,
        quantity: input.quantity,
        previousStock: prevStock,
        newStock,
        workerId: worker.id,
        workerCode: worker.code,
        workerName: worker.fullName,
        workerArea: worker.area,
        reason: `${reasonLabel}${input.wearReason ? `: ${input.wearReason.trim()}` : ''}`.slice(0, 400),
        invoiceRef: input.internalDocNumber?.trim()
          ? input.internalDocNumber.trim().slice(0, 80)
          : undefined,
        observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
        deliveryId: delId,
        actaNumber,
        status: 'CONFIRMADO',
        responsibleUid: actor.uid,
        responsibleName: getSafeActorName(actor),
        responsibleEmail: getSafeActorEmail(actor),
        movementDate: nowIso,
        createdAt: serverTimestamp(),
      });

      // ALL WRITES
      tx.set(movCounterRef, { id: `movement_${year}`, value: nextMovSeq, updatedAt: serverTimestamp() });
      tx.set(delCounterRef, { id: `delivery_${year}`, value: nextDelSeq, updatedAt: serverTimestamp() });

      tx.update(prodRef, { stock: newStock, updatedAt: serverTimestamp() });
      tx.update(workerRef, {
        totalDeliveries: Number(worker.totalDeliveries || 0) + 1,
        totalUnitsDelivered: Number((Number(worker.totalUnitsDelivered || 0) + input.quantity).toFixed(2)),
        lastDeliveryDate: nowIso,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'movements', movId), movementRecord);
      tx.set(delEvRef, evidenceRecord);
      tx.set(delRef, deliveryRecord);
      tx.set(doc(db, 'auditLogs', auditId), {
        id: auditId,
        action: 'ENTREGA_DOTACION',
        detail: `${actaNumber}: ${input.quantity} ${prod.unit} de ${prodCode} a ${worker.fullName} (${worker.code}) · ${reasonLabel}. Stock: ${prevStock} -> ${newStock}.`,
        targetId: delId,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });

      return { delivery: deliveryRecord, evidence: evidenceRecord };
    });

    triggerStockAlertEvaluation().catch(() => undefined);
    return result;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('APP_ERR:')) {
      throw new Error(err.message.replace('APP_ERR:', ''));
    }
    handleFirestoreError(err, OperationType.WRITE, `deliveries/${delId}`);
  }
}

export async function logDocumentAccessAudit(
  action: string,
  detail: string,
  targetId: string | undefined,
  actor: UserAccount,
): Promise<void> {
  const auditId = makeId('aud');
  await Promise.allSettled([
    setDoc(
      doc(db, 'auditLogs', auditId),
      stripUndefined({
        id: auditId,
        action: action.slice(0, 80),
        detail: detail.slice(0, 400),
        targetId: targetId?.slice(0, 128),
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      }),
    ),
    logAccessAuditClient(action, detail),
  ]);
}

export async function updateDeliveryPdfStatus(deliveryId: string, pdfStatus: PdfStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'deliveries', deliveryId), { pdfStatus });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `deliveries/${deliveryId}`);
  }
}

export async function getDeliveryEvidence(deliveryId: string): Promise<DeliveryEvidence | null> {
  try {
    const snap = await getDoc(doc(db, 'deliveryEvidences', deliveryId));
    return snap.exists() ? (snap.data() as DeliveryEvidence) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `deliveryEvidences/${deliveryId}`);
  }
}

export async function getIntakeEvidence(movementId: string): Promise<IntakeEvidence | null> {
  try {
    const snap = await getDoc(doc(db, 'intakeEvidences', movementId));
    return snap.exists() ? (snap.data() as IntakeEvidence) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `intakeEvidences/${movementId}`);
  }
}

export async function registerAuthorizedAdjustment(
  productId: string,
  newStockValue: number,
  reason: string,
  actor: UserAccount,
): Promise<void> {
  if (!isAdminAccount(actor)) {
    throw new Error('Solo un administrador puede realizar ajustes autorizados de inventario.');
  }
  if (newStockValue < 0 || Number.isNaN(newStockValue)) {
    throw new Error('El stock ajustado no puede ser negativo.');
  }
  if (!reason.trim()) {
    throw new Error('Debes indicar el motivo del ajuste autorizado.');
  }

  const year = new Date().getFullYear();
  const counterRef = doc(db, 'counters', `movement_${year}`);
  const prodRef = doc(db, 'products', productId);
  const movId = makeId('mov');
  const auditId = makeId('aud');

  try {
    await runTransaction(db, async (tx) => {
      const [prodSnap, counterSnap] = await Promise.all([tx.get(prodRef), tx.get(counterRef)]);
      if (!prodSnap.exists()) throw new Error('Producto no encontrado.');
      const prod = prodSnap.data() as Product;
      if (prod.integerOnly && !Number.isInteger(newStockValue)) {
        throw new Error(`El producto ${prod.name} solo admite cantidades enteras.`);
      }
      const prevStock = Number(prod.stock || 0);
      const diff = Math.abs(newStockValue - prevStock);
      if (diff === 0) throw new Error('El stock ingresado coincide con el actual.');

      const nextNum = counterSnap.exists() ? Number(counterSnap.data().value || 0) + 1 : 1;
      const movementNumber = `MOV-${year}-${String(nextNum).padStart(6, '0')}`;

      tx.set(counterRef, { id: `movement_${year}`, value: nextNum, updatedAt: serverTimestamp() });
      tx.update(prodRef, { stock: newStockValue, updatedAt: serverTimestamp() });
      tx.set(doc(db, 'movements', movId), {
        id: movId,
        movementNumber,
        type: 'AJUSTE_AUTORIZADO',
        productId: prod.id,
        productCode: prod.code,
        productName: prod.name,
        productUnit: prod.unit,
        quantity: Number(diff.toFixed(2)),
        previousStock: prevStock,
        newStock: newStockValue,
        reason: reason.trim().slice(0, 400),
        status: 'CONFIRMADO',
        responsibleUid: actor.uid,
        responsibleName: getSafeActorName(actor),
        responsibleEmail: getSafeActorEmail(actor),
        movementDate: new Date().toISOString(),
        createdAt: serverTimestamp(),
      });
      tx.set(doc(db, 'auditLogs', auditId), {
        id: auditId,
        action: 'AJUSTE_AUTORIZADO',
        detail: `${movementNumber}: ${prod.code} ajustado de ${prevStock} a ${newStockValue}. Motivo: ${reason.trim()}`,
        targetId: prod.id,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });
    });
    triggerStockAlertEvaluation().catch(() => undefined);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${productId}`);
  }
}

export async function annulMovement(
  movement: Movement,
  reason: string,
  actor: UserAccount,
): Promise<void> {
  if (!isAdminAccount(actor)) {
    throw new Error('Solo un administrador puede anular movimientos confirmados.');
  }
  if (movement.status === 'ANULADO') {
    throw new Error('Este movimiento ya fue anulado anteriormente.');
  }
  if (!reason.trim()) {
    throw new Error('Debes indicar el motivo de la anulación.');
  }

  const year = new Date().getFullYear();
  const counterRef = doc(db, 'counters', `movement_${year}`);
  const prodRef = doc(db, 'products', movement.productId);
  const origMovRef = doc(db, 'movements', movement.id);
  const revMovId = makeId('mov');
  const auditId = makeId('aud');

  try {
    await runTransaction(db, async (tx) => {
      const [prodSnap, origSnap, counterSnap] = await Promise.all([
        tx.get(prodRef),
        tx.get(origMovRef),
        tx.get(counterRef),
      ]);
      if (!prodSnap.exists() || !origSnap.exists()) {
        throw new Error('No se encontró el movimiento o producto asociado.');
      }
      if (origSnap.data().status === 'ANULADO') {
        throw new Error('Este movimiento ya fue anulado.');
      }

      const prod = prodSnap.data() as Product;
      const prevStock = Number(prod.stock || 0);
      const isOutbound =
        movement.type === 'EGRESO' ||
        movement.type === 'DOTACION' ||
        movement.type === 'TRANSFERENCIA' ||
        movement.type === 'DOTACION_NUEVA' ||
        movement.type === 'REPOSICION_DESGASTE';
      const newStock = isOutbound
        ? Number((prevStock + movement.quantity).toFixed(2))
        : Math.max(0, Number((prevStock - movement.quantity).toFixed(2)));

      const nextNum = counterSnap.exists() ? Number(counterSnap.data().value || 0) + 1 : 1;
      const revNumber = `MOV-${year}-${String(nextNum).padStart(6, '0')}`;

      tx.set(counterRef, { id: `movement_${year}`, value: nextNum, updatedAt: serverTimestamp() });
      tx.update(prodRef, { stock: newStock, updatedAt: serverTimestamp() });
      tx.update(origMovRef, {
        status: 'ANULADO',
        observations: `${origSnap.data().observations ? origSnap.data().observations + ' | ' : ''}ANULADO por ${actor.displayName}: ${reason.trim()}`.slice(0, 500),
      });
      tx.set(
        doc(db, 'movements', revMovId),
        stripUndefined({
          id: revMovId,
          movementNumber: revNumber,
          type: 'ANULACION_AUTORIZADA',
          productId: prod.id,
          productCode: prod.code,
          productName: prod.name,
          productUnit: prod.unit,
          quantity: movement.quantity,
          previousStock: prevStock,
          newStock,
          workerId: movement.workerId,
          workerCode: movement.workerCode,
          workerName: movement.workerName,
          workerArea: movement.workerArea,
          reason: `Anulación de ${movement.movementNumber}: ${reason.trim()}`.slice(0, 400),
          status: 'CONFIRMADO',
          responsibleUid: actor.uid,
          responsibleName: getSafeActorName(actor),
          responsibleEmail: getSafeActorEmail(actor),
          movementDate: new Date().toISOString(),
          createdAt: serverTimestamp(),
        }),
      );
      tx.set(doc(db, 'auditLogs', auditId), {
        id: auditId,
        action: 'ANULACION_MOVIMIENTO',
        detail: `${movement.movementNumber} anulado (${revNumber}). Motivo: ${reason.trim()}`,
        targetId: movement.id,
        actorUid: actor.uid,
        actorEmail: getSafeActorEmail(actor),
        actorName: getSafeActorName(actor),
        createdAt: serverTimestamp(),
      });
    });
    triggerStockAlertEvaluation().catch(() => undefined);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `movements/${movement.id}`);
  }
}

export async function exportAllCollectionsForBackup(actor: UserAccount): Promise<FullBackupPayload> {
  try {
    const adminUser = isAdminAccount(actor);
    const canListAllPending =
      adminUser || hasUserPermission(actor, 'dashboard') || hasUserPermission(actor, 'workersRead');
    const canReadAlerts =
      hasUserPermission(actor, 'inventoryRead') || hasUserPermission(actor, 'dashboard');

    const [
      catSnap,
      supSnap,
      prodSnap,
      workSnap,
      movSnap,
      delSnap,
      delEvSnap,
      intEvSnap,
      audSnap,
      pendingSnap,
      pendingCreatedSnap,
      remSnap,
      alertSnap,
      notifSnap,
      aiCfgSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'categories'), limit(200))),
      getDocs(query(collection(db, 'suppliers'), limit(200))),
      getDocs(query(collection(db, 'products'), limit(500))),
      getDocs(query(collection(db, 'workers'), limit(500))),
      getDocs(query(collection(db, 'movements'), orderBy('createdAt', 'desc'), limit(1000))),
      getDocs(query(collection(db, 'deliveries'), orderBy('createdAt', 'desc'), limit(1000))),
      getDocs(query(collection(db, 'deliveryEvidences'), limit(1000))),
      getDocs(query(collection(db, 'intakeEvidences'), limit(500))),
      adminUser
        ? getDocs(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(1000)))
        : Promise.resolve(null),
      canListAllPending
        ? getDocs(query(collection(db, 'pendingTasks'), limit(500))).catch(() => null)
        : getDocs(query(collection(db, 'pendingTasks'), where('responsibleUid', '==', actor.uid), limit(500))).catch(() => null),
      !canListAllPending
        ? getDocs(query(collection(db, 'pendingTasks'), where('createdBy', '==', actor.uid), limit(500))).catch(() => null)
        : Promise.resolve(null),
      adminUser
        ? getDocs(query(collection(db, 'reminders'), limit(500))).catch(() => null)
        : getDocs(query(collection(db, 'reminders'), where('targetUid', '==', actor.uid), limit(500))).catch(() => null),
      canReadAlerts
        ? getDocs(query(collection(db, 'stockAlerts'), limit(300))).catch(() => null)
        : Promise.resolve(null),
      adminUser
        ? getDocs(query(collection(db, 'notifications'), limit(500))).catch(() => null)
        : getDocs(query(collection(db, 'notifications'), where('targetUid', '==', actor.uid), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'aiConfig'), limit(20))).catch(() => null),
    ]);

    const categories = catSnap.docs.map((d) => d.data() as Category);
    const suppliers = supSnap.docs.map((d) => d.data() as Supplier);
    const products = prodSnap.docs.map((d) => d.data() as Product);
    const workers = workSnap.docs.map((d) => d.data() as Worker);
    const movements = movSnap.docs.map((d) => d.data() as Movement);
    const deliveries = delSnap.docs.map((d) => d.data() as Delivery);
    const deliveryEvidences = delEvSnap.docs.map((d) => d.data() as DeliveryEvidence);
    const intakeEvidences = intEvSnap.docs.map((d) => d.data() as IntakeEvidence);
    const auditLogs = audSnap ? audSnap.docs.map((d) => d.data() as AuditLog) : [];

    const pendingMap = new Map<string, PendingTask>();
    pendingSnap?.docs.forEach((d) => {
      const item = d.data() as PendingTask;
      pendingMap.set(item.id, item);
    });
    pendingCreatedSnap?.docs.forEach((d) => {
      const item = d.data() as PendingTask;
      pendingMap.set(item.id, item);
    });
    const pendingTasks = Array.from(pendingMap.values());
    const reminders = remSnap ? remSnap.docs.map((d) => d.data() as ReminderRecord) : [];
    const stockAlerts = alertSnap ? alertSnap.docs.map((d) => d.data() as StockAlert) : [];
    const notifications = notifSnap ? notifSnap.docs.map((d) => d.data() as AppNotification) : [];
    const aiConfig = aiCfgSnap ? aiCfgSnap.docs.map((d) => d.data() as AiConfig) : [];

    const auditId = makeId('aud');
    await setDoc(doc(db, 'auditLogs', auditId), {
      id: auditId,
      action: 'RESPALDO_EXPORTADO',
      detail: `Respaldo completo v2 generado (${products.length} productos, ${workers.length} trabajadores, ${deliveries.length} actas, ${pendingTasks.length} pendientes, ${reminders.length} recordatorios, ${stockAlerts.length} alertas).`,
      actorUid: actor.uid,
      actorEmail: getSafeActorEmail(actor),
      actorName: getSafeActorName(actor),
      createdAt: serverTimestamp(),
    });

    return {
      system: 'SST DATASTOCK',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      exportedBy: `${getSafeActorName(actor)} (${getSafeActorEmail(actor)})`,
      summary: {
        categories: categories.length,
        suppliers: suppliers.length,
        products: products.length,
        workers: workers.length,
        movements: movements.length,
        deliveries: deliveries.length,
        deliveryEvidences: deliveryEvidences.length,
        intakeEvidences: intakeEvidences.length,
        auditLogs: auditLogs.length,
        pendingTasks: pendingTasks.length,
        reminders: reminders.length,
        stockAlerts: stockAlerts.length,
        notifications: notifications.length,
        aiConfig: aiConfig.length,
      },
      data: {
        categories,
        suppliers,
        products,
        workers,
        movements,
        deliveries,
        deliveryEvidences,
        intakeEvidences,
        auditLogs,
        pendingTasks,
        reminders,
        stockAlerts,
        notifications,
        aiConfig,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'backup');
  }
}

export async function restoreFromBackup(
  payload: FullBackupPayload,
  actor: UserAccount,
): Promise<{ restoredCount: number }> {
  if (!isAdminAccount(actor)) {
    throw new Error('Solo un administrador puede restaurar respaldos del sistema.');
  }

  let restoredCount = 0;

  try {
    for (const sup of payload.data.suppliers || []) {
      const supRef = doc(db, 'suppliers', sup.id);
      const lockKey = sup.normalizedName || normalizeSupplierLockKey(sup.name || '');
      const lockRef = lockKey ? doc(db, 'supplierCodes', lockKey) : null;
      const snap = await getDoc(supRef);
      if (!snap.exists()) {
        await runTransaction(db, async (tx) => {
          const lockSnap = lockRef ? await tx.get(lockRef) : null;
          if (lockRef && lockSnap && !lockSnap.exists()) {
            tx.set(lockRef, {
              code: lockKey,
              targetId: sup.id,
              createdBy: actor.uid,
              createdAt: serverTimestamp(),
            });
          }
          tx.set(
            supRef,
            stripUndefined({
              ...sup,
              normalizedName: lockKey || sup.normalizedName,
              createdBy: actor.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
        });
        restoredCount++;
      }
    }

    for (const cat of payload.data.categories) {
      const catRef = doc(db, 'categories', cat.id);
      const snap = await getDoc(catRef);
      if (!snap.exists()) {
        await setDoc(
          catRef,
          stripUndefined({
            id: cat.id,
            name: cat.name,
            description: cat.description,
            isDefault: Boolean(cat.isDefault),
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
        restoredCount++;
      }
    }

    for (const prod of payload.data.products) {
      const prodRef = doc(db, 'products', prod.id);
      const codeRef = doc(db, 'productCodes', prod.code);
      const snap = await getDoc(prodRef);
      if (!snap.exists()) {
        await runTransaction(db, async (tx) => {
          const codeSnap = await tx.get(codeRef);
          if (!codeSnap.exists()) {
            tx.set(codeRef, {
              code: prod.code,
              targetId: prod.id,
              createdBy: actor.uid,
              createdAt: serverTimestamp(),
            });
          }
          tx.set(
            prodRef,
            stripUndefined({
              ...prod,
              createdBy: actor.uid,
              createdByName: prod.createdByName || actor.displayName,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
        });
        restoredCount++;
      }
    }

    for (const worker of payload.data.workers) {
      const wRef = doc(db, 'workers', worker.id);
      const codeRef = doc(db, 'workerCodes', worker.code);
      const snap = await getDoc(wRef);
      if (!snap.exists()) {
        await runTransaction(db, async (tx) => {
          const codeSnap = await tx.get(codeRef);
          if (!codeSnap.exists()) {
            tx.set(codeRef, {
              code: worker.code,
              targetId: worker.id,
              createdBy: actor.uid,
              createdAt: serverTimestamp(),
            });
          }
          tx.set(
            wRef,
            stripUndefined({
              ...worker,
              createdBy: actor.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
        });
        restoredCount++;
      }
    }

    const evMap = new Map(payload.data.deliveryEvidences.map((e) => [e.deliveryId, e]));
    const movMap = new Map(payload.data.movements.map((m) => [m.id, m]));

    for (const mov of payload.data.movements) {
      const mRef = doc(db, 'movements', mov.id);
      const snap = await getDoc(mRef);
      if (!snap.exists()) {
        await setDoc(
          mRef,
          stripUndefined({
            ...mov,
            status: 'CONFIRMADO',
            responsibleUid: actor.uid,
            createdAt: serverTimestamp(),
          }),
        );
        restoredCount++;
      }
    }

    for (const del of payload.data.deliveries) {
      const dRef = doc(db, 'deliveries', del.id);
      const snap = await getDoc(dRef);
      if (!snap.exists()) {
        const ev = evMap.get(del.id);
        const linkedMov = movMap.get(del.movementId);
        if (ev && linkedMov) {
          await runTransaction(db, async (tx) => {
            tx.set(
              doc(db, 'deliveryEvidences', del.id),
              stripUndefined({
                ...ev,
                uploadedByUid: actor.uid,
                createdAt: serverTimestamp(),
              }),
            );
            tx.set(
              dRef,
              stripUndefined({
                ...del,
                responsibleUid: actor.uid,
                createdAt: serverTimestamp(),
              }),
            );
          });
          restoredCount++;
        }
      }
    }

    for (const task of payload.data.pendingTasks || []) {
      if (!task?.id) continue;
      const tRef = doc(db, 'pendingTasks', task.id);
      const snap = await getDoc(tRef);
      if (!snap.exists()) {
        await setDoc(
          tRef,
          stripUndefined({
            ...task,
            createdBy: actor.uid,
            createdByName: task.createdByName || actor.displayName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
        restoredCount++;
      }
    }

    for (const rem of payload.data.reminders || []) {
      if (!rem?.id || !rem?.taskId) continue;
      const rRef = doc(db, 'reminders', rem.id);
      const snap = await getDoc(rRef);
      if (!snap.exists()) {
        await setDoc(
          rRef,
          stripUndefined({
            ...rem,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
        restoredCount++;
      }
    }

    for (const alert of payload.data.stockAlerts || []) {
      if (!alert?.id || !alert?.productId) continue;
      const aRef = doc(db, 'stockAlerts', alert.id);
      const snap = await getDoc(aRef);
      if (!snap.exists()) {
        await setDoc(
          aRef,
          stripUndefined({
            ...alert,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
        restoredCount++;
      }
    }

    for (const notif of payload.data.notifications || []) {
      if (!notif?.id) continue;
      const nRef = doc(db, 'notifications', notif.id);
      const snap = await getDoc(nRef);
      if (!snap.exists()) {
        await setDoc(
          nRef,
          stripUndefined({
            ...notif,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
        restoredCount++;
      }
    }

    const auditId = makeId('aud');
    await setDoc(doc(db, 'auditLogs', auditId), {
      id: auditId,
      action: 'RESPALDO_RESTAURADO',
      detail: `Restauración completada (${restoredCount} registros incorporados sin sobrescribir existentes).`,
      actorUid: actor.uid,
      actorEmail: getSafeActorEmail(actor),
      actorName: getSafeActorName(actor),
      createdAt: serverTimestamp(),
    });

    return { restoredCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'restore');
  }
}

export async function seedSampleCatalog(actor: UserAccount): Promise<number> {
  const sampleProducts = [
    {
      code: 'CAS-010',
      name: 'Casco de seguridad industrial ventilado',
      category: 'Cascos',
      description: 'Casco en ABS de alta resistencia con ajuste de rachet y barbuquejo de 4 puntos.',
      unit: 'Unidades',
      integerOnly: true,
      minStock: 8,
      initialStock: 24,
      location: 'Estantería A-01',
      imageUrl: '/src/assets/images/ppe_safety_helmet_1796430970468.jpg',
    },
    {
      code: 'GUA-010',
      name: 'Guantes anticorte nitrilo alta adherencia',
      category: 'Guantes',
      description: 'Guantes nivel 5 anticorte con palma recubierta para maniobras mecánicas.',
      unit: 'Pares',
      integerOnly: true,
      minStock: 15,
      initialStock: 40,
      location: 'Estantería B-03',
      imageUrl: '/src/assets/images/ppe_safety_gloves_1796430971442.jpg',
    },
    {
      code: 'CHA-010',
      name: 'Chaleco reflectivo alta visibilidad',
      category: 'Equipos de protección personal',
      description: 'Chaleco en malla respirable color lima con bandas reflectivas de 5 cm.',
      unit: 'Unidades',
      integerOnly: true,
      minStock: 10,
      initialStock: 7,
      location: 'Estantería C-02',
      imageUrl: '/src/assets/images/ppe_safety_vest_1796430972084.jpg',
    },
    {
      code: 'BOT-010',
      name: 'Botas dieléctricas puntera compuesta',
      category: 'Calzado',
      description: 'Calzado industrial en cuero hidrofugado, suela antideslizante resistente a hidrocarburos.',
      unit: 'Pares',
      integerOnly: true,
      minStock: 6,
      initialStock: 18,
      location: 'Estantería D-01',
      imageUrl: '/src/assets/images/ppe_safety_boots_1796430970979.jpg',
    },
  ];

  let created = 0;
  for (const item of sampleProducts) {
    const codeCheck = await getDoc(doc(db, 'productCodes', item.code));
    if (codeCheck.exists()) continue;
    let photoDataUrl: string | undefined;
    try {
      photoDataUrl = await compressDataUrl(item.imageUrl, 640, 0.72);
    } catch {
      photoDataUrl = undefined;
    }
    const createdProd = await createProduct(
      {
        code: item.code,
        name: item.name,
        category: item.category,
        description: item.description,
        unit: item.unit,
        integerOnly: item.integerOnly,
        minStock: item.minStock,
        location: item.location,
        photoDataUrl,
      },
      actor,
    );
    await registerStockIntake(
      {
        productId: createdProd.id,
        quantity: item.initialStock,
        dateIso: new Date().toISOString(),
        supplier: 'Dotaciones Industriales S.A.',
        invoiceRef: `FAC-INIT-${item.code}`,
        documentType: 'FACTURA',
        documentNumber: `FAC-INIT-${item.code}`,
        documentDate: formatBoliviaDateIso(),
        observations: 'Carga inicial de catálogo operativo SST DATASTOCK',
      },
      actor,
      { allowSeedWithoutDualPhotos: true },
    );
    created++;
  }

  const existingWorkersSnap = await getDocs(query(collection(db, 'workers'), limit(5)));
  if (existingWorkersSnap.empty) {
    let workerPhoto: string | undefined;
    try {
      workerPhoto = await compressDataUrl('/src/assets/images/worker_avatar_portrait_1796430972209.jpg', 480, 0.72);
    } catch {
      workerPhoto = undefined;
    }
    await createWorker(
      {
        fullName: 'Miguel Ángel Torres',
        documentId: '1045892310',
        position: 'Técnico de Mantenimiento',
        area: 'Mantenimiento',
        photoDataUrl: workerPhoto,
        hireDate: '2024-03-15',
        status: 'ACTIVO',
        observations: 'Personal técnico certificado en trabajos en altura',
      },
      actor,
    );
    created++;
  }

  return created;
}

export async function fetchPendingUsersCount(): Promise<number> {
  try {
    const snap = await getDocs(
      query(collection(db, 'users'), where('role', '==', 'PENDIENTE'), limit(50)),
    );
    return snap.size;
  } catch {
    return 0;
  }
}

// =========================================================================
// PENDIENTES, RECORDATORIOS AUTOMÁTICOS, NOTIFICACIONES Y ALERTAS DE STOCK
// =========================================================================

export interface UpsertPendingTaskInput {
  title: string;
  description?: string;
  taskType: PendingTaskType;
  responsibleUid: string;
  responsibleName: string;
  area?: string;
  scheduledDate: string;
  scheduledTime: string;
  priority: PendingTaskPriority;
  status?: PendingTaskStatus;
  productId?: string;
  productName?: string;
  productCode?: string;
  workerId?: string;
  workerName?: string;
  pendingQuantity?: number;
  observations?: string;
  reminderOffsets: string[];
}

export async function createPendingTaskWithReminders(
  input: UpsertPendingTaskInput,
  actor: UserAccount,
): Promise<PendingTask> {
  const cleanTitle = input.title.trim().slice(0, 160);
  if (!cleanTitle) throw new Error('El título del pendiente es obligatorio.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.scheduledDate)) {
    throw new Error('Selecciona una fecha programada válida.');
  }
  if (!/^\d{2}:\d{2}$/.test(input.scheduledTime)) {
    throw new Error('Selecciona una hora programada válida.');
  }

  const taskId = makeId('tsk');
  const scheduledAtIso = boliviaDateAndTimeToUtcIso(input.scheduledDate, input.scheduledTime);
  const offsets = Array.from(new Set((input.reminderOffsets || []).filter(Boolean))).slice(0, 10);
  const targetUid = input.responsibleUid || actor.uid;
  const targetName = (input.responsibleName || actor.displayName).trim().slice(0, 120);

  const taskPayload = stripUndefined({
    id: taskId,
    title: cleanTitle,
    description: input.description?.trim() ? input.description.trim().slice(0, 600) : undefined,
    taskType: input.taskType,
    responsibleUid: targetUid,
    responsibleName: targetName,
    area: input.area?.trim() ? input.area.trim().slice(0, 80) : undefined,
    scheduledDate: input.scheduledDate,
    scheduledTime: input.scheduledTime,
    scheduledAtIso,
    priority: input.priority || 'MEDIA',
    status: input.status || 'PENDIENTE',
    productId: input.productId || undefined,
    productName: input.productName?.trim() ? input.productName.trim().slice(0, 120) : undefined,
    productCode: input.productCode?.trim() ? input.productCode.trim().slice(0, 40) : undefined,
    workerId: input.workerId || undefined,
    workerName: input.workerName?.trim() ? input.workerName.trim().slice(0, 120) : undefined,
    pendingQuantity:
      input.pendingQuantity !== undefined && input.pendingQuantity > 0
        ? Number(input.pendingQuantity)
        : undefined,
    observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
    reminderOffsets: offsets,
    createdBy: actor.uid,
    createdByName: actor.displayName.slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'pendingTasks', taskId), taskPayload);

    for (const offsetCode of offsets) {
      const scheduledForIso = computeReminderScheduledUtcIso(scheduledAtIso, offsetCode);
      if (!scheduledForIso) continue;
      const remId = makeId('rem');
      const remPayload: Omit<ReminderRecord, 'createdAt' | 'updatedAt'> & {
        createdAt: unknown;
        updatedAt: unknown;
      } = {
        id: remId,
        taskId,
        taskTitle: cleanTitle,
        targetUid,
        targetName,
        offsetCode: offsetCode.slice(0, 40),
        scheduledForIso,
        status: 'PROGRAMADO',
        channel: 'PUSH_Y_IN_APP',
        attempts: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'reminders', remId), remPayload);
    }

    const auditId = makeId('aud');
    batch.set(doc(db, 'auditLogs', auditId), {
      id: auditId,
      action: 'PENDIENTE_CREADO',
      detail: `Pendiente "${cleanTitle}" programado para ${input.scheduledDate} ${input.scheduledTime} (${targetName}) con ${offsets.length} recordatorio(s).`,
      targetId: taskId,
      actorUid: actor.uid,
      actorEmail: getSafeActorEmail(actor),
      actorName: getSafeActorName(actor),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    triggerRemindersSweep().catch(() => undefined);

    return {
      ...(taskPayload as unknown as PendingTask),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `pendingTasks/${taskId}`);
  }
}

export async function updatePendingTaskStatus(
  task: PendingTask,
  nextStatus: PendingTaskStatus,
  actor: UserAccount,
  observations?: string,
): Promise<void> {
  try {
    const adminUser = isAdminAccount(actor);
    const shouldCancelReminders = nextStatus === 'COMPLETADO' || nextStatus === 'CANCELADO';
    const remSnap = shouldCancelReminders
      ? await getDocs(
          adminUser
            ? query(collection(db, 'reminders'), where('taskId', '==', task.id), limit(25))
            : query(
                collection(db, 'reminders'),
                where('taskId', '==', task.id),
                where('targetUid', '==', actor.uid),
                limit(25),
              ),
        ).catch(() => null)
      : null;

    const batch = writeBatch(db);
    const patch = stripUndefined({
      status: nextStatus,
      completedAtIso: nextStatus === 'COMPLETADO' ? new Date().toISOString() : task.completedAtIso,
      observations: observations !== undefined ? observations.trim().slice(0, 500) : task.observations,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'pendingTasks', task.id), patch);

    if (remSnap && !remSnap.empty) {
      remSnap.docs.forEach((d) => {
        const r = d.data() as ReminderRecord;
        if (r.status === 'PROGRAMADO') {
          batch.update(d.ref, { status: 'CANCELADO', updatedAt: serverTimestamp() });
        }
      });
    }

    const auditId = makeId('aud');
    batch.set(doc(db, 'auditLogs', auditId), {
      id: auditId,
      action: 'PENDIENTE_ESTADO_ACTUALIZADO',
      detail: `Pendiente "${task.title}" cambió a estado ${nextStatus}.`,
      targetId: task.id,
      actorUid: actor.uid,
      actorEmail: getSafeActorEmail(actor),
      actorName: getSafeActorName(actor),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `pendingTasks/${task.id}`);
  }
}

export async function updatePendingTaskDetails(
  taskId: string,
  input: UpsertPendingTaskInput,
  actor: UserAccount,
): Promise<void> {
  const cleanTitle = input.title.trim().slice(0, 160);
  if (!cleanTitle) throw new Error('El título del pendiente es obligatorio.');
  const scheduledAtIso = boliviaDateAndTimeToUtcIso(input.scheduledDate, input.scheduledTime);
  const offsets = Array.from(new Set((input.reminderOffsets || []).filter(Boolean))).slice(0, 10);
  const adminUser = isAdminAccount(actor);

  try {
    const remSnap = await getDocs(
      adminUser
        ? query(collection(db, 'reminders'), where('taskId', '==', taskId), limit(25))
        : query(
            collection(db, 'reminders'),
            where('taskId', '==', taskId),
            where('targetUid', '==', actor.uid),
            limit(25),
          ),
    ).catch(() => null);

    const batch = writeBatch(db);
    batch.update(
      doc(db, 'pendingTasks', taskId),
      stripUndefined({
        title: cleanTitle,
        description: input.description?.trim() ? input.description.trim().slice(0, 600) : undefined,
        taskType: input.taskType,
        responsibleUid: input.responsibleUid || actor.uid,
        responsibleName: (input.responsibleName || actor.displayName).trim().slice(0, 120),
        area: input.area?.trim() ? input.area.trim().slice(0, 80) : undefined,
        scheduledDate: input.scheduledDate,
        scheduledTime: input.scheduledTime,
        scheduledAtIso,
        priority: input.priority || 'MEDIA',
        status: input.status || 'PENDIENTE',
        productId: input.productId || undefined,
        productName: input.productName?.trim() ? input.productName.trim().slice(0, 120) : undefined,
        productCode: input.productCode?.trim() ? input.productCode.trim().slice(0, 40) : undefined,
        workerId: input.workerId || undefined,
        workerName: input.workerName?.trim() ? input.workerName.trim().slice(0, 120) : undefined,
        pendingQuantity:
          input.pendingQuantity !== undefined && input.pendingQuantity > 0
            ? Number(input.pendingQuantity)
            : undefined,
        observations: input.observations?.trim() ? input.observations.trim().slice(0, 500) : undefined,
        reminderOffsets: offsets,
        updatedAt: serverTimestamp(),
      }),
    );

    if (remSnap && !remSnap.empty) {
      remSnap.docs.forEach((d) => {
        const r = d.data() as ReminderRecord;
        if (r.status === 'PROGRAMADO') {
          batch.update(d.ref, { status: 'CANCELADO', updatedAt: serverTimestamp() });
        }
      });
    }
    const nextStatus = input.status || 'PENDIENTE';
    if (nextStatus !== 'COMPLETADO' && nextStatus !== 'CANCELADO') {
      for (const offsetCode of offsets) {
        const scheduledForIso = computeReminderScheduledUtcIso(scheduledAtIso, offsetCode);
        if (!scheduledForIso) continue;
        const remId = makeId('rem');
        batch.set(doc(db, 'reminders', remId), {
          id: remId,
          taskId,
          taskTitle: cleanTitle,
          targetUid: input.responsibleUid || actor.uid,
          targetName: (input.responsibleName || actor.displayName).trim().slice(0, 120),
          offsetCode: offsetCode.slice(0, 40),
          scheduledForIso,
          status: 'PROGRAMADO',
          channel: 'PUSH_Y_IN_APP',
          attempts: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const auditId = makeId('aud');
    batch.set(doc(db, 'auditLogs', auditId), {
      id: auditId,
      action: 'PENDIENTE_ACTUALIZADO',
      detail: `Pendiente "${cleanTitle}" actualizado (${input.scheduledDate} ${input.scheduledTime}) · ${offsets.length} recordatorio(s).`,
      targetId: taskId,
      actorUid: actor.uid,
      actorEmail: getSafeActorEmail(actor),
      actorName: getSafeActorName(actor),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    triggerRemindersSweep().catch(() => undefined);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `pendingTasks/${taskId}`);
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), {
      isRead: true,
      readAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

export async function archiveNotification(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), {
      isRead: true,
      archived: true,
      readAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

export async function markAllNotificationsRead(notifs: AppNotification[]): Promise<void> {
  const unread = notifs.filter((n) => !n.isRead && !n.archived);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    unread.slice(0, 100).forEach((n) => {
      batch.update(doc(db, 'notifications', n.id), {
        isRead: true,
        readAtIso: nowIso,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

export async function acknowledgeStockAlert(productId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'stockAlerts', productId), {
      status: 'ATENDIDA',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical if alert resolved concurrently
  }
}

