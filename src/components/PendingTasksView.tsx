import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Play,
  Plus,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import {
  PendingTask,
  PendingTaskDraft,
  PendingTaskPriority,
  PendingTaskStatus,
  PendingTaskType,
  Product,
  ReminderRecord,
  UserAccount,
  Worker,
} from '../types';
import {
  formatBoliviaDateIso,
  formatDateEs,
  formatDateTimeEs,
  getPendingStatusLabel,
  getPendingTypeLabel,
  getReminderOffsetLabel,
  PENDING_TASK_TYPE_OPTIONS,
  REMINDER_OFFSET_OPTIONS,
} from '../utils/imageUtils';
import { fetchUsersDirectory } from '../services/authClient';
import {
  createPendingTaskWithReminders,
  updatePendingTaskDetails,
  updatePendingTaskStatus,
} from '../services/inventoryService';

interface PendingTasksViewProps {
  user: UserAccount;
  tasks: PendingTask[];
  reminders?: ReminderRecord[];
  products: Product[];
  workers: Worker[];
  highlightedTaskId?: string | null;
  prefillDraft?: PendingTaskDraft | null;
  onClearPrefillDraft?: () => void;
  onNotify: (title: string, description: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
}

const PRIORITY_OPTIONS: PendingTaskPriority[] = ['BAJA', 'MEDIA', 'ALTA', 'URGENTE'];
const STATUS_OPTIONS: PendingTaskStatus[] = [
  'PENDIENTE',
  'PROGRAMADO',
  'EN_PROCESO',
  'COMPLETADO',
  'VENCIDO',
  'CANCELADO',
];

export const PendingTasksView: React.FC<PendingTasksViewProps> = ({
  user,
  tasks,
  reminders = [],
  products,
  workers,
  highlightedTaskId,
  prefillDraft,
  onClearPrefillDraft,
  onNotify,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ACTIVOS');
  const [priorityFilter, setPriorityFilter] = useState<string>('TODAS');
  const [directory, setDirectory] = useState<
    { uid: string; username: string; displayName: string; role: string }[]
  >([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form states (14 fields + multi-reminder offsets)
  const todayIso = formatBoliviaDateIso(new Date());
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [taskType, setTaskType] = useState<PendingTaskType>('ENTREGA_PRODUCTOS');
  const [responsibleUid, setResponsibleUid] = useState(user.uid);
  const [area, setArea] = useState(user.area || '');
  const [scheduledDate, setScheduledDate] = useState(todayIso);
  const [scheduledTime, setScheduledTime] = useState('09:00');
  const [priority, setPriority] = useState<PendingTaskPriority>('MEDIA');
  const [status, setStatus] = useState<PendingTaskStatus>('PENDIENTE');
  const [productId, setProductId] = useState('');
  const [productCode, setProductCode] = useState('');
  const [workerId, setWorkerId] = useState('');
  const [pendingQuantity, setPendingQuantity] = useState('');
  const [observations, setObservations] = useState('');
  const [reminderOffsets, setReminderOffsets] = useState<string[]>(['1_HORA_ANTES', 'A_LA_HORA']);
  const [customMinutes, setCustomMinutes] = useState('');

  useEffect(() => {
    fetchUsersDirectory()
      .then((list) => setDirectory(list))
      .catch(() => setDirectory([{ uid: user.uid, username: user.username || '', displayName: user.displayName, role: user.role }]));
  }, [user.uid]);

  useEffect(() => {
    if (!prefillDraft) return;
    setEditingTaskId(null);
    setTitle(prefillDraft.title || '');
    setDescription(prefillDraft.description || '');
    setTaskType(prefillDraft.taskType || 'REPOSICION_INVENTARIO');
    setResponsibleUid(user.uid);
    setArea(prefillDraft.area || user.area || '');
    setScheduledDate(prefillDraft.scheduledDate || todayIso);
    setScheduledTime(prefillDraft.scheduledTime || '09:00');
    setPriority(prefillDraft.priority || 'ALTA');
    setStatus('PENDIENTE');
    setProductId(prefillDraft.productId || '');
    setProductCode(prefillDraft.productCode || '');
    setWorkerId(prefillDraft.workerId || '');
    setPendingQuantity(
      prefillDraft.pendingQuantity !== undefined ? String(prefillDraft.pendingQuantity) : '',
    );
    setObservations(prefillDraft.observations || '');
    setReminderOffsets(
      prefillDraft.reminderOffsets && prefillDraft.reminderOffsets.length > 0
        ? prefillDraft.reminderOffsets
        : ['1_HORA_ANTES', 'A_LA_HORA'],
    );
    setModalOpen(true);
    onClearPrefillDraft?.();
  }, [prefillDraft]);

  const openNewModal = () => {
    setEditingTaskId(null);
    setTitle('');
    setDescription('');
    setTaskType('ENTREGA_PRODUCTOS');
    setResponsibleUid(user.uid);
    setArea(user.area || '');
    setScheduledDate(todayIso);
    setScheduledTime('09:00');
    setPriority('MEDIA');
    setStatus('PENDIENTE');
    setProductId('');
    setProductCode('');
    setWorkerId('');
    setPendingQuantity('');
    setObservations('');
    setReminderOffsets(['1_HORA_ANTES', 'A_LA_HORA']);
    setCustomMinutes('');
    setModalOpen(true);
  };

  const openEditModal = (t: PendingTask) => {
    setEditingTaskId(t.id);
    setTitle(t.title);
    setDescription(t.description || '');
    setTaskType(t.taskType);
    setResponsibleUid(t.responsibleUid || user.uid);
    setArea(t.area || '');
    setScheduledDate(t.scheduledDate);
    setScheduledTime(t.scheduledTime);
    setPriority(t.priority);
    setStatus(t.status);
    setProductId(t.productId || '');
    setProductCode(t.productCode || '');
    setWorkerId(t.workerId || '');
    setPendingQuantity(t.pendingQuantity !== undefined ? String(t.pendingQuantity) : '');
    setObservations(t.observations || '');
    setReminderOffsets(t.reminderOffsets || []);
    setCustomMinutes('');
    setModalOpen(true);
  };

  const toggleOffset = (code: string) => {
    setReminderOffsets((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const addCustomOffset = () => {
    const mins = Number(customMinutes);
    if (!Number.isInteger(mins) || mins < 1 || mins > 43200) {
      onNotify('Valor inválido', 'Ingresa entre 1 y 43200 minutos de anticipación.', 'warning');
      return;
    }
    const code = `CUSTOM_MIN_${mins}`;
    if (!reminderOffsets.includes(code)) {
      setReminderOffsets((prev) => [...prev, code]);
    }
    setCustomMinutes('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const selectedProd = products.find((p) => p.id === productId);
    const selectedWorker = workers.find((w) => w.id === workerId);
    const selectedResp = directory.find((u) => u.uid === responsibleUid);

    const payload = {
      title,
      description,
      taskType,
      responsibleUid: selectedResp?.uid || user.uid,
      responsibleName: selectedResp?.displayName || user.displayName,
      area,
      scheduledDate,
      scheduledTime,
      priority,
      status,
      productId: selectedProd?.id,
      productName: selectedProd?.name,
      productCode: selectedProd ? selectedProd.sku || selectedProd.code : productCode || undefined,
      workerId: selectedWorker?.id,
      workerName: selectedWorker?.fullName,
      pendingQuantity: pendingQuantity ? Number(pendingQuantity) : undefined,
      observations,
      reminderOffsets,
    };

    setSaving(true);
    try {
      if (editingTaskId) {
        await updatePendingTaskDetails(editingTaskId, payload, user);
        onNotify('Pendiente actualizado', 'Se guardaron los cambios y recordatorios.', 'success');
      } else {
        await createPendingTaskWithReminders(payload, user);
        onNotify(
          'Pendiente programado',
          `"${title}" creado con ${reminderOffsets.length} recordatorio(s) automático(s).`,
          'success',
        );
      }
      setModalOpen(false);
    } catch (err) {
      onNotify(
        'Error al guardar pendiente',
        err instanceof Error ? err.message : 'Intenta nuevamente',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const remindersByTask = useMemo(() => {
    const map = new Map<string, ReminderRecord[]>();
    for (const rem of reminders) {
      if (!rem.taskId) continue;
      const list = map.get(rem.taskId) || [];
      list.push(rem);
      map.set(rem.taskId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.scheduledForIso || '').localeCompare(b.scheduledForIso || ''));
    }
    return map;
  }, [reminders]);

  const kpis = useMemo(() => {
    const active = tasks.filter(
      (t) => t.status === 'PENDIENTE' || t.status === 'PROGRAMADO' || t.status === 'EN_PROCESO',
    );
    const today = active.filter((t) => t.scheduledDate === todayIso);
    const overdue = tasks.filter((t) => t.status === 'VENCIDO');
    const done = tasks.filter((t) => t.status === 'COMPLETADO');
    return {
      active: active.length,
      today: today.length,
      overdue: overdue.length,
      done: done.length,
    };
  }, [tasks, todayIso]);

  const filteredTasks = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (statusFilter === 'ACTIVOS') {
          return (
            t.status === 'PENDIENTE' ||
            t.status === 'PROGRAMADO' ||
            t.status === 'EN_PROCESO' ||
            t.status === 'VENCIDO'
          );
        }
        if (statusFilter === 'HOY') {
          return t.scheduledDate === todayIso && t.status !== 'CANCELADO';
        }
        if (statusFilter !== 'TODOS') {
          return t.status === statusFilter;
        }
        return true;
      })
      .filter((t) => (priorityFilter === 'TODAS' ? true : t.priority === priorityFilter))
      .filter((t) => {
        if (!q) return true;
        return `${t.title} ${t.responsibleName} ${t.productName || ''} ${t.productCode || ''} ${t.workerName || ''} ${t.area || ''}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => (a.scheduledAtIso > b.scheduledAtIso ? 1 : -1));
  }, [tasks, statusFilter, priorityFilter, searchTerm, todayIso]);

  const getStatusBadgeClass = (st: PendingTaskStatus) => {
    if (st === 'VENCIDO') return 'bg-[#FF5C70]/15 border-[#FF5C70]/45 text-[#FF5C70]';
    if (st === 'COMPLETADO') return 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300';
    if (st === 'PROGRAMADO') return 'bg-sky-500/15 border-sky-400/45 text-sky-300';
    if (st === 'EN_PROCESO') return 'bg-[#C8102E]/20 border-[#C8102E]/60 text-[#E31B36]';
    if (st === 'CANCELADO') return 'bg-[#454B54] border-[#626A75] text-[#D3D6DB]';
    return 'bg-[#FFB84D]/15 border-[#FFB84D]/45 text-[#FFB84D]';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
            <CalendarClock className="w-6 h-6 text-[#E31B36]" />
            Pendientes generales y Recordatorios
          </h1>
          <p className="text-sm text-[#D3D6DB] mt-0.5">
            Pendientes sincronizados en tiempo real entre dispositivos · Alertas automáticas en hora de Bolivia (UTC-04:00)
          </p>
        </div>

        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#C8102E] hover:bg-[#A30E26] text-white font-bold text-xs sm:text-sm px-5 py-3 transition min-h-[46px] shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nuevo pendiente
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Pendientes activos</p>
          <p className="font-mono-data text-2xl font-bold text-white mt-1">{kpis.active}</p>
        </div>
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Programados para hoy</p>
          <p className="font-mono-data text-2xl font-bold text-[#E31B36] mt-1">{kpis.today}</p>
        </div>
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Vencidos</p>
          <p className="font-mono-data text-2xl font-bold text-[#FF5C70] mt-1">{kpis.overdue}</p>
        </div>
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Completados</p>
          <p className="font-mono-data text-2xl font-bold text-white mt-1">{kpis.done}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#D3D6DB] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar pendiente por título, responsable, SKU, producto o trabajador..."
            className="w-full rounded-xl bg-[#30343B] border border-[#626A75] pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/55 focus:outline-none focus:border-[#E31B36]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-[#E31B36]"
        >
          <option value="ACTIVOS">Activos y vencidos</option>
          <option value="HOY">Programados para hoy</option>
          <option value="TODOS">Todos los estados</option>
          {STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {getPendingStatusLabel(st)}
            </option>
          ))}
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-[#E31B36]"
        >
          <option value="TODAS">Todas las prioridades</option>
          {PRIORITY_OPTIONS.map((p) => (
            <option key={p} value={p}>
              Prioridad {p}
            </option>
          ))}
        </select>
      </div>

      {/* List */}
      {filteredTasks.length === 0 ? (
        <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-10 text-center space-y-2">
          <CalendarClock className="w-10 h-10 text-[#D3D6DB]/45 mx-auto" />
          <p className="text-sm font-semibold text-white">No hay pendientes en esta vista</p>
          <p className="text-xs text-[#D3D6DB]">
            Crea un nuevo pendiente manual o pídeselo a SST AI para programar recordatorios automáticos.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTasks.map((task) => {
            const isHighlighted = highlightedTaskId === task.id;
            return (
              <div
                key={task.id}
                className={`rounded-2xl bg-[#3B4048] border p-4 sm:p-5 transition ${
                  isHighlighted
                    ? 'border-[#E31B36] ring-2 ring-[#C8102E]/40'
                    : task.status === 'VENCIDO'
                      ? 'border-[#FF5C70]/55'
                      : 'border-[#626A75]'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border ${getStatusBadgeClass(
                          task.status,
                        )}`}
                      >
                        {getPendingStatusLabel(task.status)}
                      </span>
                      <span className="text-[10px] font-mono-data px-2 py-0.5 rounded bg-[#454B54] border border-[#626A75] text-white">
                        {task.priority}
                      </span>
                      <span className="text-[11px] text-[#D3D6DB]">
                        {getPendingTypeLabel(task.taskType)}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-white leading-snug">{task.title}</h3>
                    {task.description && (
                      <p className="text-xs text-[#D3D6DB] leading-relaxed">{task.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#D3D6DB] pt-1">
                      <span className="inline-flex items-center gap-1 text-white font-mono-data">
                        <Clock className="w-3.5 h-3.5 text-[#E31B36]" />
                        {formatDateEs(task.scheduledDate)} · {task.scheduledTime}
                      </span>
                      <span>
                        Responsable: <strong className="text-white">{task.responsibleName}</strong>
                      </span>
                      {task.area && <span>Área: {task.area}</span>}
                      {task.productName && (
                        <span>
                          Ítem: <strong className="text-white">{task.productName}</strong>
                          {task.productCode ? ` (${task.productCode})` : ''}
                          {task.pendingQuantity ? ` × ${task.pendingQuantity}` : ''}
                        </span>
                      )}
                      {task.workerName && (
                        <span>
                          Trabajador: <strong className="text-white">{task.workerName}</strong>
                        </span>
                      )}
                    </div>

                    {(() => {
                      const taskRems = remindersByTask.get(task.id) || [];
                      if (taskRems.length > 0) {
                        return (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <BellRing className="w-3.5 h-3.5 text-[#E31B36]" />
                            {taskRems.map((rem) => {
                              const remClass =
                                rem.status === 'ENVIADO'
                                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                                  : rem.status === 'FALLIDO'
                                    ? 'bg-[#FF5C70]/15 border-[#FF5C70]/40 text-[#FF5C70]'
                                    : rem.status === 'CANCELADO'
                                      ? 'bg-[#30343B] border-[#626A75] text-[#D3D6DB]/60 line-through'
                                      : 'bg-[#30343B] border-[#626A75] text-[#D3D6DB]';
                              return (
                                <span
                                  key={rem.id}
                                  title={
                                    rem.sentAtIso
                                      ? `Enviado ${formatDateTimeEs(rem.sentAtIso)} (${rem.attempts} intento)`
                                      : rem.lastError || `Programado para ${formatDateTimeEs(rem.scheduledForIso)}`
                                  }
                                  className={`text-[10px] px-2 py-0.5 rounded border ${remClass}`}
                                >
                                  {getReminderOffsetLabel(rem.offsetCode)} · {rem.status}
                                </span>
                              );
                            })}
                          </div>
                        );
                      }
                      if (task.reminderOffsets && task.reminderOffsets.length > 0) {
                        return (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <BellRing className="w-3.5 h-3.5 text-[#E31B36]" />
                            {task.reminderOffsets.map((off) => (
                              <span
                                key={off}
                                className="text-[10px] px-2 py-0.5 rounded bg-[#30343B] border border-[#626A75] text-[#D3D6DB]"
                              >
                                {getReminderOffsetLabel(off)}
                              </span>
                            ))}
                          </div>
                        );
                      }
                      return null;
                    })()}
                  </div>

                  {/* Quick State Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(task.status === 'PENDIENTE' || task.status === 'PROGRAMADO') && (
                      <button
                        type="button"
                        onClick={() => updatePendingTaskStatus(task, 'EN_PROCESO', user)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#E31B36] text-xs font-semibold text-white"
                      >
                        <Play className="w-3.5 h-3.5 text-[#E31B36]" />
                        Iniciar
                      </button>
                    )}
                    {task.status !== 'COMPLETADO' && task.status !== 'CANCELADO' && (
                      <button
                        type="button"
                        onClick={() =>
                          updatePendingTaskStatus(task, 'COMPLETADO', user).then(() =>
                            onNotify('Pendiente completado', `"${task.title}" marcado como completado.`, 'success'),
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] text-white text-xs font-bold transition"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Completar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(task)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#E31B36] text-xs font-semibold text-white"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar
                    </button>
                    {task.status !== 'CANCELADO' && task.status !== 'COMPLETADO' && (
                      <button
                        type="button"
                        onClick={() => updatePendingTaskStatus(task, 'CANCELADO', user)}
                        title="Cancelar pendiente"
                        className="p-2 rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#FF5C70] text-[#D3D6DB] hover:text-[#FF5C70]"
                      >
                        <XCircle className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 sm:p-6 my-8 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-[#626A75] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  {editingTaskId ? 'Editar pendiente y recordatorios' : 'Registrar nuevo pendiente'}
                </h2>
                <p className="text-xs text-[#D3D6DB]">
                  Horario evaluado automáticamente en zona horaria de Bolivia (America/La_Paz)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-xl text-[#D3D6DB] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Título *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ej: Entrega de botas dieléctricas al área técnica"
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Descripción
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Detalles de la actividad, entrega o reposición..."
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Tipo de pendiente *
                  </label>
                  <select
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value as PendingTaskType)}
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                  >
                    {PENDING_TASK_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Responsable *
                  </label>
                  <select
                    value={responsibleUid}
                    onChange={(e) => setResponsibleUid(e.target.value)}
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                  >
                    {(directory.length > 0
                      ? directory
                      : [{ uid: user.uid, username: user.username || '', displayName: user.displayName, role: user.role }]
                    ).map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName} ({u.username || u.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Fecha programada *
                  </label>
                  <input
                    type="date"
                    required
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Hora programada *
                  </label>
                  <input
                    type="time"
                    required
                    value={scheduledTime}
                    onChange={(e) => setScheduledTime(e.target.value)}
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Prioridad
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as PendingTaskPriority)}
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                  >
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Estado
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as PendingTaskStatus)}
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                  >
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {getPendingStatusLabel(st)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Área
                  </label>
                  <input
                    type="text"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="Ej: Operaciones / Mantenimiento"
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Cantidad pendiente (opcional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pendingQuantity}
                    onChange={(e) => setPendingQuantity(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Producto relacionado (opcional)
                  </label>
                  <select
                    value={productId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setProductId(nextId);
                      const prod = products.find((p) => p.id === nextId);
                      setProductCode(prod ? prod.sku || prod.code : '');
                    }}
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                  >
                    <option value="">Ninguno</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku || p.code} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    SKU / Código relacionado
                  </label>
                  <input
                    type="text"
                    value={productCode}
                    onChange={(e) => setProductCode(e.target.value)}
                    placeholder="Se completa automáticamente"
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm font-mono-data text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Trabajador relacionado (opcional)
                  </label>
                  <select
                    value={workerId}
                    onChange={(e) => setWorkerId(e.target.value)}
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                  >
                    <option value="">Ninguno</option>
                    {workers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.fullName} ({w.area})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1.5">
                    Recordatorios automáticos (selección múltiple)
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {REMINDER_OFFSET_OPTIONS.map((opt) => {
                      const active = reminderOffsets.includes(opt.code);
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          onClick={() => toggleOffset(opt.code)}
                          className={`px-3 py-2 rounded-xl text-xs font-semibold border text-left transition ${
                            active
                              ? 'bg-[#C8102E] border-[#C8102E] text-white'
                              : 'bg-[#454B54] border-[#626A75] text-[#D3D6DB] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom minutes offset */}
                  <div className="flex flex-wrap items-center gap-2 mt-2.5">
                    <input
                      type="number"
                      min="1"
                      max="43200"
                      value={customMinutes}
                      onChange={(e) => setCustomMinutes(e.target.value)}
                      placeholder="Minutos antes (personalizado)"
                      className="flex-1 min-w-[200px] rounded-xl bg-[#454B54] border border-[#626A75] px-3 py-2 text-xs text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
                    />
                    <button
                      type="button"
                      onClick={addCustomOffset}
                      className="px-3 py-2 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#E31B36]"
                    >
                      + Recordatorio personalizado
                    </button>
                  </div>

                  {reminderOffsets.some((o) => o.startsWith('CUSTOM_')) && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {reminderOffsets
                        .filter((o) => o.startsWith('CUSTOM_'))
                        .map((o) => (
                          <button
                            key={o}
                            type="button"
                            onClick={() => toggleOffset(o)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#C8102E]/20 border border-[#E31B36]/50 text-[11px] text-white"
                          >
                            {getReminderOffsetLabel(o)}
                            <X className="w-3 h-3" />
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#D3D6DB] mb-1">
                    Observaciones
                  </label>
                  <textarea
                    rows={2}
                    value={observations}
                    onChange={(e) => setObservations(e.target.value)}
                    placeholder="Notas internas de seguimiento..."
                    className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
                  />
                </div>
              </div>

              {reminderOffsets.length === 0 && (
                <div className="rounded-xl bg-amber-400/10 border border-amber-400/35 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  No seleccionaste recordatorios automáticos; el sistema igual marcará vencimiento si pasa la hora.
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2 border-t border-[#626A75]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-[#D3D6DB] hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-[#C8102E] text-white text-xs font-bold hover:bg-[#A30E26] disabled:opacity-60"
                >
                  {saving ? 'Guardando...' : editingTaskId ? 'Guardar cambios' : 'Programar pendiente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
