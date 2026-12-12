/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, testFirestoreConnection } from './firebase';
import {
  AppNotification,
  Category,
  Delivery,
  hasUserPermission,
  IntakeDraft,
  IntakeEvidence,
  isAdminAccount,
  Movement,
  PendingTask,
  PendingTaskDraft,
  Product,
  ReminderRecord,
  StockAlert,
  Supplier,
  ToastMessage,
  ToastVariant,
  UserAccount,
  ViewId,
  Worker,
} from './types';
import { ensureDefaultCategories, seedSampleCatalog } from './services/inventoryService';
import {
  claimInitialAdminClient,
  fetchCurrentSessionStatus,
  loginWithUsername,
  logoutSessionClient,
} from './services/authClient';
import { syncManager } from './services/syncService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer } from './components/ToastContainer';
import {
  AuthScreen,
  ChangePasswordModal,
  PendingAccessScreen,
  SplashLoader,
} from './components/AuthScreen';
import { Layout } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { SstAiView } from './components/SstAiView';
import { PendingTasksView } from './components/PendingTasksView';
import { InventoryView } from './components/InventoryView';
import { WorkersView } from './components/WorkersView';
import { DeliveryFormView } from './components/DeliveryFormView';
import { HistoryView } from './components/HistoryView';
import { ReportsView } from './components/ReportsView';
import { UsersSecurityView } from './components/UsersSecurityView';
import { BackupsView } from './components/BackupsView';
import { SyncCenterView } from './components/SyncCenterView';
import { PdfPreviewModal, PdfPreviewTarget } from './components/PdfPreviewModal';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { SstAiProvider } from './contexts/SstAiContext';
import { SstAiFloatingWidget } from './components/SstAiFloatingWidget';
import { calculateSuggestedReplenishment, formatBoliviaDateIso } from './utils/imageUtils';
import { ShieldAlert } from 'lucide-react';

function canAccessView(user: UserAccount, view: ViewId): boolean {
  if (view === 'dashboard') return hasUserPermission(user, 'dashboard');
  if (view === 'sst_ai') return hasUserPermission(user, 'aiAssistant');
  if (view === 'pending') return hasUserPermission(user, 'pendingTasks');
  if (view === 'inventory') return hasUserPermission(user, 'inventoryRead');
  if (view === 'workers') return hasUserPermission(user, 'workersRead');
  if (view === 'delivery') return hasUserPermission(user, 'delivery');
  if (view === 'history') return hasUserPermission(user, 'historyRead');
  if (view === 'reports') return hasUserPermission(user, 'reports');
  if (view === 'backups') return hasUserPermission(user, 'backups');
  if (view === 'users') return isAdminAccount(user);
  if (view === 'sync_center') return isAdminAccount(user);
  return false;
}

function getFirstAllowedView(user: UserAccount): ViewId {
  const order: ViewId[] = [
    'dashboard',
    'sst_ai',
    'pending',
    'inventory',
    'workers',
    'history',
    'reports',
    'delivery',
    'backups',
    'users',
  ];
  return order.find((v) => canAccessView(user, v)) || 'dashboard';
}

function haveSameUserProfile(a: UserAccount | null, b: UserAccount | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.uid === b.uid &&
    a.username === b.username &&
    a.email === b.email &&
    a.displayName === b.displayName &&
    a.role === b.role &&
    a.activo === b.activo &&
    a.estado === b.estado &&
    Boolean(a.mustChangePassword) === Boolean(b.mustChangePassword) &&
    JSON.stringify(a.permissions || null) === JSON.stringify(b.permissions || null)
  );
}

function MainApp() {
  const [serverAuthChecked, setServerAuthChecked] = useState(false);
  const [fbAuthChecked, setFbAuthChecked] = useState(false);
  const [fbAuthResolved, setFbAuthResolved] = useState(false);
  const [splashMinElapsed, setSplashMinElapsed] = useState(false);
  const [fbUid, setFbUid] = useState<string | null>(null);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const lastSessionVerifyAtRef = useRef<number>(0);

  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [dismissedMustChange, setDismissedMustChange] = useState(false);

  const [activeView, setActiveView] = useState<ViewId>('dashboard');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [pendingTasks, setPendingTasks] = useState<PendingTask[]>([]);
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [intakeDrafts, setIntakeDrafts] = useState<IntakeDraft[]>([]);
  const [stockAlerts, setStockAlerts] = useState<StockAlert[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(null);
  const [highlightedWorkerId, setHighlightedWorkerId] = useState<string | null>(null);
  const [highlightedTaskId, setHighlightedTaskId] = useState<string | null>(null);
  const [pendingPrefillDraft, setPendingPrefillDraft] = useState<PendingTaskDraft | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [pdfPreviewState, setPdfPreviewState] = useState<PdfPreviewTarget | null>(null);

  const [deliveryPreProductId, setDeliveryPreProductId] = useState<string | null>(null);
  const [deliveryPreWorkerId, setDeliveryPreWorkerId] = useState<string | null>(null);

  const [openNewProductSignal, setOpenNewProductSignal] = useState(0);
  const [openIntakeSignal, setOpenIntakeSignal] = useState(0);
  const [openNewWorkerSignal, setOpenNewWorkerSignal] = useState(0);

  const notify = useCallback(
    (title: string, description: string, variant: ToastVariant = 'info') => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, variant }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    testFirestoreConnection();
    const timer = setTimeout(() => {
      setSplashMinElapsed(true);
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  // Restore authoritative server session via HttpOnly cookie + observe Firebase client auth
  useEffect(() => {
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const safetyTimer = setTimeout(() => {
      if (!active) return;
      setServerAuthChecked(true);
      setFbAuthChecked(true);
    }, 12_000);

    const hydrateServerSession = async (allowRetry: boolean) => {
      const sessionRes = await fetchCurrentSessionStatus();
      if (!active) return;
      if (sessionRes.status === 'transient_error' && allowRetry) {
        retryTimer = setTimeout(() => {
          hydrateServerSession(false).catch(() => undefined);
        }, 1500);
        return;
      }
      if (sessionRes.status === 'authenticated') {
        lastSessionVerifyAtRef.current = Date.now();
        setUserAccount(sessionRes.user);
        setActiveView(getFirstAllowedView(sessionRes.user));
      } else if (sessionRes.status === 'unauthenticated') {
        setUserAccount(null);
      }
      setServerAuthChecked(true);
    };

    hydrateServerSession(true).catch(() => {
      if (active) setServerAuthChecked(true);
    });

    auth
      .authStateReady()
      .then(() => {
        if (!active) return;
        setFbUid(auth.currentUser?.uid || null);
        setFbAuthResolved(true);
        setFbAuthChecked(true);
      })
      .catch(() => {
        if (active) setFbAuthChecked(true);
      });

    const unsubFb = onAuthStateChanged(auth, (fbUser) => {
      if (!active) return;
      setFbUid(fbUser?.uid || null);
      setFbAuthResolved(true);
      setFbAuthChecked(true);
    });

    return () => {
      active = false;
      clearTimeout(safetyTimer);
      if (retryTimer) clearTimeout(retryTimer);
      unsubFb();
    };
  }, []);

  // Deep link handling when opening from Web Push or direct URL params
  useEffect(() => {
    if (!userAccount) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const viewParam = params.get('view') as ViewId | null;
      const taskIdParam = params.get('taskId');
      const productIdParam = params.get('productId');
      const workerIdParam = params.get('workerId');

      if (viewParam && canAccessView(userAccount, viewParam)) {
        setActiveView(viewParam);
      }
      if (taskIdParam) {
        setHighlightedTaskId(taskIdParam);
        if (canAccessView(userAccount, 'pending')) setActiveView('pending');
      }
      if (productIdParam) {
        setHighlightedProductId(productIdParam);
        if (canAccessView(userAccount, 'inventory')) setActiveView('inventory');
      }
      if (workerIdParam) {
        setHighlightedWorkerId(workerIdParam);
        if (canAccessView(userAccount, 'workers')) setActiveView('workers');
      }
      if (viewParam || taskIdParam || productIdParam || workerIdParam) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch {
      // Ignore malformed query string
    }
  }, [userAccount?.uid]);

  // Periodically verify that server session hasn't expired or been revoked (sliding renewal without reloads)
  useEffect(() => {
    if (!userAccount) return;
    let cancelled = false;
    const verifyActiveSession = async () => {
      const now = Date.now();
      lastSessionVerifyAtRef.current = now;
      const sessionRes = await fetchCurrentSessionStatus();
      if (cancelled) return;
      if (sessionRes.status === 'unauthenticated') {
        await logoutSessionClient();
        if (cancelled) return;
        setUserAccount(null);
        setAuthError(null);
        return;
      }
      if (sessionRes.status === 'authenticated') {
        setUserAccount((prev) => (haveSameUserProfile(prev, sessionRes.user) ? prev : sessionRes.user));
      }
    };

    const interval = setInterval(() => {
      verifyActiveSession().catch(() => undefined);
    }, 120_000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastSessionVerifyAtRef.current < 30_000) return;
      verifyActiveSession().catch(() => undefined);
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [userAccount?.uid]);

  const isFirebaseAligned = Boolean(
    fbUid &&
      userAccount &&
      (!userAccount.email ||
        auth.currentUser?.email?.toLowerCase() === userAccount.email.toLowerCase()),
  );

  // Purge stale or mismatched Firebase client sessions (e.g. legacy Google login) cleanly
  useEffect(() => {
    if (!serverAuthChecked || !fbAuthChecked || !fbAuthResolved) return;
    const currentFbUid = fbUid || auth.currentUser?.uid || null;
    if (!userAccount && currentFbUid) {
      signOut(auth).catch(() => undefined);
      return;
    }
    if (userAccount && currentFbUid && !isFirebaseAligned) {
      signOut(auth).catch(() => undefined);
      return;
    }
    if (userAccount && !currentFbUid) {
      // Cookie existed without Firebase IndexedDB auth: prompt clean re-login instead of empty/failing Firestore calls
      logoutSessionClient().finally(() => {
        setUserAccount(null);
        setAuthError('Tu sesión requiere volver a ingresar tus credenciales para sincronizar la base de datos.');
      });
    }
  }, [serverAuthChecked, fbAuthChecked, fbAuthResolved, userAccount?.uid, fbUid, isFirebaseAligned]);

  // Live Firestore user profile sync (for real-time role/permission/status updates)
  useEffect(() => {
    if (!userAccount || !fbUid || !isFirebaseAligned) return;
    const unsubUserDoc = onSnapshot(
      doc(db, 'users', fbUid),
      { includeMetadataChanges: true },
      (snap) => {
        syncManager.reportDocumentSnapshot('userProfile', 'Perfil de sesión (users)', snap);
        if (!snap.exists()) return;
        const data = snap.data() as UserAccount;
        if (!data.activo || data.estado === 'BLOQUEADO' || data.estado === 'INACTIVO') {
          logoutSessionClient().finally(() => {
            setUserAccount(null);
            setAuthError('Acceso no autorizado. Contacte al administrador');
          });
          return;
        }
        setUserAccount((prev) => {
          const next: UserAccount = prev
            ? {
                ...prev,
                username: data.username || prev.username,
                email: data.email || prev.email,
                displayName: data.displayName || prev.displayName,
                role: data.role || prev.role,
                activo: data.activo,
                estado: data.estado || prev.estado,
                permissions: data.permissions || prev.permissions,
                mustChangePassword: data.mustChangePassword ?? prev.mustChangePassword,
              }
            : {
                ...data,
                uid: data.uid || fbUid,
                email:
                  data.email ||
                  auth.currentUser?.email ||
                  `${(data.username || 'usuario').toLowerCase()}@sst-datastock.app`,
              };
          return haveSameUserProfile(prev, next) ? prev : next;
        });
      },
      (err) => {
        syncManager.reportCollectionError('userProfile', 'Perfil de sesión (users)', err);
      },
    );
    return () => unsubUserDoc();
  }, [userAccount?.uid, fbUid, isFirebaseAligned]);

  const authReady = serverAuthChecked && fbAuthChecked && splashMinElapsed;
  const isAuthorized = Boolean(
    serverAuthChecked &&
      fbAuthChecked &&
      userAccount &&
      isFirebaseAligned &&
      userAccount.activo &&
      userAccount.estado !== 'INACTIVO' &&
      userAccount.estado !== 'BLOQUEADO' &&
      userAccount.role !== 'PENDIENTE',
  );

  // Ensure active view remains permitted if permissions change dynamically
  useEffect(() => {
    if (isAuthorized && userAccount && !canAccessView(userAccount, activeView)) {
      setActiveView(getFirstAllowedView(userAccount));
    }
  }, [isAuthorized, userAccount, activeView]);

  const userPermissionsKey = useMemo(
    () => JSON.stringify(userAccount?.permissions || null),
    [userAccount?.permissions],
  );

  // Live Firestore subscriptions gated on authorized session + aligned Firebase auth + module permissions
  useEffect(() => {
    if (!isAuthorized || !userAccount || !fbUid || !isFirebaseAligned || auth.currentUser?.uid !== fbUid) {
      syncManager.stopSessionMonitoring();
      setProducts([]);
      setCategories([]);
      setSuppliers([]);
      setWorkers([]);
      setMovements([]);
      setDeliveries([]);
      setPendingTasks([]);
      setReminders([]);
      setIntakeDrafts([]);
      setStockAlerts([]);
      setNotifications([]);
      return;
    }

    const stopSyncMonitor = syncManager.startSessionMonitoring();
    syncManager.refreshServerHealth().catch(() => undefined);

    if (hasUserPermission(userAccount, 'inventoryWrite')) {
      ensureDefaultCategories(userAccount).catch(() => undefined);
    }

    const canReadInventory =
      hasUserPermission(userAccount, 'inventoryRead') ||
      hasUserPermission(userAccount, 'delivery') ||
      hasUserPermission(userAccount, 'pendingTasks') ||
      hasUserPermission(userAccount, 'aiAssistant');
    const canReadWorkers =
      hasUserPermission(userAccount, 'workersRead') ||
      hasUserPermission(userAccount, 'delivery') ||
      hasUserPermission(userAccount, 'pendingTasks');
    const canReadHistory =
      hasUserPermission(userAccount, 'historyRead') ||
      hasUserPermission(userAccount, 'inventoryRead') ||
      hasUserPermission(userAccount, 'reports');
    const canReadDeliveries =
      hasUserPermission(userAccount, 'historyRead') ||
      hasUserPermission(userAccount, 'workersRead') ||
      hasUserPermission(userAccount, 'reports') ||
      hasUserPermission(userAccount, 'delivery');
    const canReadPending = hasUserPermission(userAccount, 'pendingTasks');
    const canReadAlerts =
      hasUserPermission(userAccount, 'inventoryRead') ||
      hasUserPermission(userAccount, 'dashboard');

    const unsubs: (() => void)[] = [];

    if (canReadInventory) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'categories'), orderBy('name', 'asc'), limit(100)),
          { includeMetadataChanges: true },
          (snap) => {
            syncManager.reportQuerySnapshot('categories', 'Categorías', snap);
            setCategories(snap.docs.map((d) => d.data() as Category));
          },
          (err) => {
            syncManager.reportCollectionError('categories', 'Categorías', err);
            handleFirestoreError(err, OperationType.LIST, 'categories');
          },
        ),
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'suppliers'), orderBy('name', 'asc'), limit(200)),
          { includeMetadataChanges: true },
          (snap) => {
            syncManager.reportQuerySnapshot('suppliers', 'Proveedores', snap);
            setSuppliers(snap.docs.map((d) => d.data() as Supplier));
          },
          (err) => {
            syncManager.reportCollectionError('suppliers', 'Proveedores', err);
            handleFirestoreError(err, OperationType.LIST, 'suppliers');
          },
        ),
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'products'), orderBy('name', 'asc'), limit(500)),
          { includeMetadataChanges: true },
          (snap) => {
            syncManager.reportQuerySnapshot('products', 'Productos e inventario', snap);
            setProducts(snap.docs.map((d) => d.data() as Product));
          },
          (err) => {
            syncManager.reportCollectionError('products', 'Productos e inventario', err);
            handleFirestoreError(err, OperationType.LIST, 'products');
          },
        ),
      );
      if (hasUserPermission(userAccount, 'inventoryWrite')) {
        unsubs.push(
          onSnapshot(
            query(collection(db, 'intakeDrafts'), orderBy('updatedAtIso', 'desc'), limit(50)),
            { includeMetadataChanges: true },
            (snap) => {
              syncManager.reportQuerySnapshot('intakeDrafts', 'Borradores de ingreso', snap);
              setIntakeDrafts(snap.docs.map((d) => d.data() as IntakeDraft));
            },
            (err) => syncManager.reportCollectionError('intakeDrafts', 'Borradores de ingreso', err),
          ),
        );
      } else {
        syncManager.markCollectionSkipped('intakeDrafts', 'Borradores de ingreso');
      }
    } else {
      syncManager.markCollectionSkipped('categories', 'Categorías');
      syncManager.markCollectionSkipped('suppliers', 'Proveedores');
      syncManager.markCollectionSkipped('products', 'Productos e inventario');
      syncManager.markCollectionSkipped('intakeDrafts', 'Borradores de ingreso');
    }

    if (canReadWorkers) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'workers'), orderBy('fullName', 'asc'), limit(500)),
          { includeMetadataChanges: true },
          (snap) => {
            syncManager.reportQuerySnapshot('workers', 'Trabajadores', snap);
            setWorkers(snap.docs.map((d) => d.data() as Worker));
          },
          (err) => {
            syncManager.reportCollectionError('workers', 'Trabajadores', err);
            handleFirestoreError(err, OperationType.LIST, 'workers');
          },
        ),
      );
    } else {
      syncManager.markCollectionSkipped('workers', 'Trabajadores');
    }

    if (canReadHistory) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'movements'), orderBy('createdAt', 'desc'), limit(500)),
          { includeMetadataChanges: true },
          (snap) => {
            syncManager.reportQuerySnapshot('movements', 'Movimientos de inventario', snap);
            setMovements(snap.docs.map((d) => d.data() as Movement));
          },
          (err) => {
            syncManager.reportCollectionError('movements', 'Movimientos de inventario', err);
            handleFirestoreError(err, OperationType.LIST, 'movements');
          },
        ),
      );
    } else {
      syncManager.markCollectionSkipped('movements', 'Movimientos de inventario');
    }

    if (canReadDeliveries) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'deliveries'), orderBy('createdAt', 'desc'), limit(500)),
          { includeMetadataChanges: true },
          (snap) => {
            syncManager.reportQuerySnapshot('deliveries', 'Entregas y actas', snap);
            setDeliveries(snap.docs.map((d) => d.data() as Delivery));
          },
          (err) => {
            syncManager.reportCollectionError('deliveries', 'Entregas y actas', err);
            handleFirestoreError(err, OperationType.LIST, 'deliveries');
          },
        ),
      );
    } else {
      syncManager.markCollectionSkipped('deliveries', 'Entregas y actas');
    }

    if (canReadPending) {
      const canListAllPending =
        isAdminAccount(userAccount) ||
        hasUserPermission(userAccount, 'dashboard') ||
        hasUserPermission(userAccount, 'workersRead');
      if (canListAllPending) {
        unsubs.push(
          onSnapshot(
            query(collection(db, 'pendingTasks'), orderBy('scheduledAtIso', 'asc'), limit(300)),
            { includeMetadataChanges: true },
            (snap) => {
              syncManager.reportQuerySnapshot('pendingTasks', 'Pendientes generales', snap);
              const items = snap.docs.map((d) => d.data() as PendingTask);
              items.sort((a, b) => (a.scheduledAtIso || '').localeCompare(b.scheduledAtIso || ''));
              setPendingTasks(items);
            },
            (err) => syncManager.reportCollectionError('pendingTasks', 'Pendientes generales', err),
          ),
        );
      } else {
        let respTasks: PendingTask[] = [];
        let createdTasks: PendingTask[] = [];
        const publishMergedPending = () => {
          const map = new Map<string, PendingTask>();
          for (const t of respTasks) map.set(t.id, t);
          for (const t of createdTasks) map.set(t.id, t);
          const merged = Array.from(map.values()).sort((a, b) =>
            (a.scheduledAtIso || '').localeCompare(b.scheduledAtIso || ''),
          );
          setPendingTasks(merged);
        };
        unsubs.push(
          onSnapshot(
            query(collection(db, 'pendingTasks'), where('responsibleUid', '==', fbUid), limit(300)),
            { includeMetadataChanges: true },
            (snap) => {
              syncManager.reportQuerySnapshot('pendingTasks', 'Pendientes generales', snap);
              respTasks = snap.docs.map((d) => d.data() as PendingTask);
              publishMergedPending();
            },
            (err) => syncManager.reportCollectionError('pendingTasks', 'Pendientes generales', err),
          ),
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'pendingTasks'), where('createdBy', '==', fbUid), limit(300)),
            { includeMetadataChanges: true },
            (snap) => {
              createdTasks = snap.docs.map((d) => d.data() as PendingTask);
              publishMergedPending();
            },
            (err) => syncManager.reportCollectionError('pendingTasks', 'Pendientes generales', err),
          ),
        );
      }

      // Live reminders feed (Admins see all reminders; standard users see their targetUid reminders)
      const remQuery = isAdminAccount(userAccount)
        ? query(collection(db, 'reminders'), limit(300))
        : query(collection(db, 'reminders'), where('targetUid', '==', fbUid), limit(300));
      unsubs.push(
        onSnapshot(
          remQuery,
          { includeMetadataChanges: true },
          (snap) => {
            syncManager.reportQuerySnapshot('reminders', 'Recordatorios programados', snap);
            const items = snap.docs.map((d) => d.data() as ReminderRecord);
            items.sort((a, b) => (a.scheduledForIso || '').localeCompare(b.scheduledForIso || ''));
            setReminders(items);
          },
          (err) => syncManager.reportCollectionError('reminders', 'Recordatorios programados', err),
        ),
      );
    } else {
      syncManager.markCollectionSkipped('pendingTasks', 'Pendientes generales');
      syncManager.markCollectionSkipped('reminders', 'Recordatorios programados');
    }

    if (canReadAlerts) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'stockAlerts'), limit(200)),
          { includeMetadataChanges: true },
          (snap) => {
            syncManager.reportQuerySnapshot('stockAlerts', 'Alertas de stock', snap);
            const list = snap.docs.map((d) => d.data() as StockAlert);
            list.sort((a, b) => (b.detectedAtIso || '').localeCompare(a.detectedAtIso || ''));
            setStockAlerts(list);
          },
          (err) => syncManager.reportCollectionError('stockAlerts', 'Alertas de stock', err),
        ),
      );
    } else {
      syncManager.markCollectionSkipped('stockAlerts', 'Alertas de stock');
    }

    // Notifications filtered by targetUid (sorted client-side to avoid composite index dependency)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('targetUid', '==', fbUid), limit(100)),
        { includeMetadataChanges: true },
        (snap) => {
          syncManager.reportQuerySnapshot('notifications', 'Notificaciones', snap);
          const items = snap.docs.map((d) => d.data() as AppNotification);
          items.sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
          setNotifications(items);
        },
        (err) => syncManager.reportCollectionError('notifications', 'Notificaciones', err),
      ),
    );

    return () => {
      unsubs.forEach((u) => u());
      stopSyncMonitor();
    };
  }, [isAuthorized, fbUid, userAccount?.uid, userAccount?.role, userPermissionsKey]);

  const pendingTasksBadgeCount = useMemo(
    () =>
      pendingTasks.filter(
        (t) =>
          t.status === 'PENDIENTE' ||
          t.status === 'PROGRAMADO' ||
          t.status === 'EN_PROCESO' ||
          t.status === 'VENCIDO',
      ).length,
    [pendingTasks],
  );

  const handleUsernameSignIn = async (username: string, password: string) => {
    setAuthError(null);
    try {
      const res = await loginWithUsername(username, password);
      setDismissedMustChange(false);
      setFbUid(auth.currentUser?.uid || null);
      setUserAccount(res.user);
      setActiveView(getFirstAllowedView(res.user));
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Usuario o contraseña incorrectos',
      );
    }
  };

  const handleBootstrapAdmin = async (password: string) => {
    setAuthError(null);
    try {
      const res = await claimInitialAdminClient(password);
      setDismissedMustChange(false);
      setFbUid(auth.currentUser?.uid || null);
      setUserAccount(res.user);
      setActiveView(getFirstAllowedView(res.user));
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'No fue posible activar la cuenta de administrador.',
      );
    }
  };

  const handleSignOut = async () => {
    await logoutSessionClient();
    setUserAccount(null);
    setAuthError(null);
    setShowChangePasswordModal(false);
    setDismissedMustChange(false);
    setActiveView('dashboard');
  };

  const handleNavigate = (view: ViewId) => {
    if (!userAccount) return;
    if (!canAccessView(userAccount, view)) {
      notify(
        'Acceso denegado',
        'No cuentas con permisos suficientes para abrir este módulo.',
        'error',
      );
      return;
    }
    setActiveView(view);
  };

  const handleOpenStockAlertProduct = (productId: string) => {
    if (!userAccount || !canAccessView(userAccount, 'inventory')) return;
    setHighlightedProductId(productId);
    setActiveView('inventory');
  };

  const handleOpenWorkerDossier = (workerId: string) => {
    if (!userAccount || !canAccessView(userAccount, 'workers')) return;
    setHighlightedWorkerId(workerId);
    setActiveView('workers');
  };

  const handleCreateReplenishmentPending = (product: Product) => {
    if (!userAccount || !canAccessView(userAccount, 'pending')) return;
    const calc = calculateSuggestedReplenishment(product);
    const sku = product.sku || product.code;
    const obsParts: string[] = [calc.rationale];
    if (product.supplierName) {
      obsParts.unshift(`Proveedor habitual: ${product.supplierName}.`);
    }

    const draft: PendingTaskDraft = {
      title:
        product.stock <= 0
          ? `Reposición urgente: ${product.name}`
          : `Compra / reposición: ${product.name}`,
      description: `Producto ${sku} con stock actual ${product.stock} ${product.unit} (mínimo ${product.minStock} ${product.unit}).`,
      taskType: product.stock <= 0 ? 'REPOSICION_INVENTARIO' : 'COMPRA_PENDIENTE',
      scheduledDate: formatBoliviaDateIso(),
      scheduledTime: '10:00',
      priority: product.stock <= 0 ? 'URGENTE' : 'ALTA',
      productId: product.id,
      productName: product.name,
      productCode: sku,
      pendingQuantity: calc.quantity ?? undefined,
      reminderOffsets: ['1_HORA_ANTES', 'A_LA_HORA'],
      observations: obsParts.join(' '),
    };

    if (calc.quantity === null) {
      notify(
        'Cantidad sugerida pendiente de configurar',
        'El producto no tiene stock objetivo ni consumo promedio configurado; ingresa la cantidad deseada manualmente.',
        'info',
      );
    }

    setHighlightedTaskId(null);
    setPendingPrefillDraft(draft);
    setActiveView('pending');
  };

  const handleOpenNotificationTarget = (notif: AppNotification) => {
    if (!userAccount) return;
    if (notif.relatedType === 'PRODUCT') {
      if (canAccessView(userAccount, 'inventory')) {
        setHighlightedProductId(notif.relatedId || null);
        setActiveView('inventory');
      }
    } else if (notif.relatedType === 'PENDING_TASK') {
      if (canAccessView(userAccount, 'pending')) {
        setHighlightedTaskId(notif.relatedId || null);
        setActiveView('pending');
      }
    } else if (notif.relatedType === 'DELIVERY' || notif.relatedType === 'MOVEMENT') {
      if (canAccessView(userAccount, 'history')) {
        setActiveView('history');
      }
    } else if (notif.relatedType === 'REPORT') {
      if (canAccessView(userAccount, 'reports')) {
        setActiveView('reports');
      }
    }
  };

  const handleQuickAction = (action: 'new_product' | 'intake' | 'delivery' | 'new_worker') => {
    if (!userAccount) return;
    if (action === 'new_product' && hasUserPermission(userAccount, 'inventoryWrite')) {
      setActiveView('inventory');
      setOpenNewProductSignal((n) => n + 1);
    } else if (action === 'intake' && hasUserPermission(userAccount, 'inventoryWrite')) {
      setActiveView('inventory');
      setOpenIntakeSignal((n) => n + 1);
    } else if (action === 'delivery' && hasUserPermission(userAccount, 'delivery')) {
      setDeliveryPreProductId(null);
      setDeliveryPreWorkerId(null);
      setActiveView('delivery');
    } else if (action === 'new_worker' && hasUserPermission(userAccount, 'workersWrite')) {
      setActiveView('workers');
      setOpenNewWorkerSignal((n) => n + 1);
    }
  };

  const handleSeedSample = async () => {
    if (!userAccount || !hasUserPermission(userAccount, 'inventoryWrite')) return;
    try {
      const count = await seedSampleCatalog(userAccount);
      notify(
        'Catálogo inicial cargado',
        `Se registraron ${count} elementos de ejemplo con stock e imágenes.`,
        'success',
      );
    } catch (err) {
      notify(
        'Error al cargar catálogo inicial',
        err instanceof Error ? err.message : 'Intenta nuevamente',
        'error',
      );
    }
  };

  if (!authReady) {
    return <SplashLoader />;
  }

  if (!userAccount) {
    return (
      <AuthScreen
        onSignIn={handleUsernameSignIn}
        onBootstrapAdmin={handleBootstrapAdmin}
        errorMsg={authError}
      />
    );
  }

  if (
    !userAccount.activo ||
    userAccount.estado === 'INACTIVO' ||
    userAccount.estado === 'BLOQUEADO' ||
    userAccount.role === 'PENDIENTE'
  ) {
    return <PendingAccessScreen account={userAccount} onSignOut={handleSignOut} />;
  }

  const mustPromptPassword = Boolean(userAccount.mustChangePassword && !dismissedMustChange);

  return (
    <SstAiProvider
      user={userAccount}
      deliveries={deliveries}
      onNavigateToProduct={handleOpenStockAlertProduct}
      onNavigateToWorker={handleOpenWorkerDossier}
      onOpenDeliveryPdf={(del) => setPdfPreviewState({ kind: 'delivery', delivery: del })}
      onNavigateToPending={(draft) => {
        if (draft) {
          setPendingPrefillDraft(draft);
        }
        setActiveView('pending');
      }}
      onNavigateView={handleNavigate}
      onNotify={notify}
    >
      <Layout
        user={userAccount}
        activeView={activeView}
        pendingUsersCount={0}
        pendingTasksBadgeCount={pendingTasksBadgeCount}
        notifications={notifications}
        onNavigate={handleNavigate}
        onOpenSearch={() => setShowGlobalSearch(true)}
        onOpenNotificationTarget={handleOpenNotificationTarget}
        onNotify={notify}
        onQuickAction={handleQuickAction}
        onOpenChangePassword={() => setShowChangePasswordModal(true)}
        onSignOut={handleSignOut}
      >
        {!canAccessView(userAccount, activeView) ? (
          <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-10 text-center space-y-3">
            <ShieldAlert className="w-10 h-10 text-[#FF5C70] mx-auto" />
            <h2 className="font-display text-lg font-bold text-white">Acceso denegado</h2>
            <p className="text-sm text-[#D3D6DB]">
              Tu perfil no tiene autorización para acceder a este módulo.
            </p>
          </div>
        ) : (
          <>
            {activeView === 'dashboard' && (
              <DashboardView
                user={userAccount}
                products={products}
                workers={workers}
                movements={movements}
                deliveries={deliveries}
                pendingTasks={pendingTasks}
                stockAlerts={stockAlerts}
                onNavigate={handleNavigate}
                onOpenDelivery={(del) => setPdfPreviewState({ kind: 'delivery', delivery: del })}
                onOpenMovementPdf={(mov) =>
                  setPdfPreviewState({
                    kind: 'movement',
                    movement: mov,
                    product: products.find((p) => p.id === mov.productId) || null,
                  })
                }
                onOpenNewDelivery={() => handleQuickAction('delivery')}
                onOpenIntake={() => handleQuickAction('intake')}
                onOpenStockAlertProduct={handleOpenStockAlertProduct}
                onCreateReplenishmentPending={handleCreateReplenishmentPending}
                onSeedSampleCatalog={handleSeedSample}
              />
            )}

            {activeView === 'sst_ai' && (
              <SstAiView
                onNavigateToPending={(draft) => {
                  if (draft) {
                    setPendingPrefillDraft(draft);
                  }
                  setActiveView('pending');
                }}
              />
            )}

          {activeView === 'pending' && (
            <PendingTasksView
              user={userAccount}
              tasks={pendingTasks}
              reminders={reminders}
              products={products}
              workers={workers}
              highlightedTaskId={highlightedTaskId}
              prefillDraft={pendingPrefillDraft}
              onClearPrefillDraft={() => setPendingPrefillDraft(null)}
              onNotify={notify}
            />
          )}

          {activeView === 'inventory' && (
            <InventoryView
              user={userAccount}
              products={products}
              categories={categories}
              suppliers={suppliers}
              movements={movements}
              drafts={intakeDrafts}
              openNewModalSignal={openNewProductSignal}
              openIntakeModalSignal={openIntakeSignal}
              highlightedProductId={highlightedProductId}
              onStartDeliveryForProduct={(prodId) => {
                if (!hasUserPermission(userAccount, 'delivery')) return;
                setDeliveryPreProductId(prodId);
                setDeliveryPreWorkerId(null);
                setActiveView('delivery');
              }}
              onOpenMovementPdf={(mov: Movement, prod?: Product | null, ev?: IntakeEvidence | null) =>
                setPdfPreviewState({
                  kind: 'movement',
                  movement: mov,
                  product: prod ?? products.find((p) => p.id === mov.productId) ?? null,
                  evidence: ev ?? null,
                })
              }
              onCreateReplenishmentPending={handleCreateReplenishmentPending}
              onNotify={notify}
            />
          )}

          {activeView === 'workers' && (
            <WorkersView
              user={userAccount}
              workers={workers}
              deliveries={deliveries}
              openNewModalSignal={openNewWorkerSignal}
              highlightedWorkerId={highlightedWorkerId}
              onClearHighlightedWorker={() => setHighlightedWorkerId(null)}
              onStartDeliveryForWorker={(wId) => {
                if (!hasUserPermission(userAccount, 'delivery')) return;
                setDeliveryPreProductId(null);
                setDeliveryPreWorkerId(wId);
                setActiveView('delivery');
              }}
              onOpenPdfModal={(del) => setPdfPreviewState({ kind: 'delivery', delivery: del })}
              onNotify={notify}
            />
          )}

          {activeView === 'delivery' && (
            <DeliveryFormView
              user={userAccount}
              products={products}
              workers={workers}
              deliveries={deliveries}
              preselectedProductId={deliveryPreProductId}
              preselectedWorkerId={deliveryPreWorkerId}
              onCancel={() => setActiveView('dashboard')}
              onOpenPdfModal={(del, ev) =>
                setPdfPreviewState({ kind: 'delivery', delivery: del, evidence: ev })
              }
              onNotify={notify}
            />
          )}

          {activeView === 'history' && (
            <HistoryView
              user={userAccount}
              products={products}
              movements={movements}
              deliveries={deliveries}
              onOpenPdfModal={(del) => setPdfPreviewState({ kind: 'delivery', delivery: del })}
              onOpenMovementPdf={(mov, prod, ev) =>
                setPdfPreviewState({
                  kind: 'movement',
                  movement: mov,
                  product: prod ?? products.find((p) => p.id === mov.productId) ?? null,
                  evidence: ev ?? null,
                })
              }
              onNotify={notify}
            />
          )}

          {activeView === 'reports' && (
            <ReportsView
              user={userAccount}
              products={products}
              workers={workers}
              movements={movements}
              deliveries={deliveries}
            />
          )}

          {activeView === 'backups' && (
            <BackupsView
              user={userAccount}
              counts={{
                products: products.length,
                workers: workers.length,
                movements: movements.length,
                deliveries: deliveries.length,
                pendingTasks: pendingTasks.length,
                reminders: reminders.length,
                stockAlerts: stockAlerts.length,
              }}
              onNotify={notify}
            />
          )}

          {activeView === 'users' && (
            <UsersSecurityView currentUser={userAccount} onNotify={notify} />
          )}

          {activeView === 'sync_center' && <SyncCenterView onNotify={notify} />}
        </>
      )}

      {showGlobalSearch && (
        <GlobalSearchModal
          products={products}
          workers={workers}
          movements={movements}
          deliveries={deliveries}
          onClose={() => setShowGlobalSearch(false)}
          onNavigate={handleNavigate}
          onOpenDelivery={(del) => setPdfPreviewState({ kind: 'delivery', delivery: del })}
        />
      )}

      {pdfPreviewState && (
        <PdfPreviewModal
          user={userAccount}
          target={pdfPreviewState}
          onClose={() => setPdfPreviewState(null)}
        />
      )}

      {(showChangePasswordModal || mustPromptPassword) && (
        <ChangePasswordModal
          isRecommendedInitial={mustPromptPassword && !showChangePasswordModal}
          onSuccess={(updated) => {
            setUserAccount(updated);
            setShowChangePasswordModal(false);
            setDismissedMustChange(true);
            notify(
              'Contraseña actualizada',
              'Tu nueva contraseña ha sido guardada correctamente.',
              'success',
            );
          }}
          onDismiss={() => {
            setShowChangePasswordModal(false);
            setDismissedMustChange(true);
          }}
        />
      )}

        {hasUserPermission(userAccount, 'aiAssistant') && <SstAiFloatingWidget />}

        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </Layout>
    </SstAiProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
