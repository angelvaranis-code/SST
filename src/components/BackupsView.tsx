import React, { useState } from 'react';
import { Database, Download, ShieldCheck, Upload } from 'lucide-react';
import { isAdminAccount, UserAccount } from '../types';
import { exportAllCollectionsForBackup, restoreFromBackup } from '../services/inventoryService';
import { downloadFullBackupJson, validateBackupPayload } from '../utils/exportUtils';

interface BackupsViewProps {
  user: UserAccount;
  counts: {
    products: number;
    workers: number;
    movements: number;
    deliveries: number;
    pendingTasks?: number;
    reminders?: number;
    stockAlerts?: number;
  };
  onNotify: (title: string, description: string, variant: 'success' | 'warning' | 'error' | 'info') => void;
}

export const BackupsView: React.FC<BackupsViewProps> = ({ user, counts, onNotify }) => {
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const isAdmin = isAdminAccount(user);

  const handleExport = async () => {
    setExporting(true);
    try {
      const payload = await exportAllCollectionsForBackup(user);
      downloadFullBackupJson(payload);
      onNotify(
        'Respaldo descargado correctamente.',
        `Incluye ${payload.summary.products} productos, ${payload.summary.workers} trabajadores, ${payload.summary.deliveries} actas, ${payload.summary.pendingTasks || 0} pendientes, ${payload.summary.reminders || 0} recordatorios y ${payload.summary.stockAlerts || 0} alertas.`,
        'success',
      );
    } catch (err) {
      onNotify(
        'Error al generar respaldo',
        err instanceof Error ? err.message : 'Intenta nuevamente',
        'error',
      );
    } finally {
      setExporting(false);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const check = validateBackupPayload(parsed);
      if (!check.valid || !check.payload) {
        onNotify('Archivo de respaldo inválido', check.error || 'Formato incompatible', 'error');
        return;
      }
      const res = await restoreFromBackup(check.payload, user);
      onNotify(
        'Restauración completada',
        `Se incorporaron ${res.restoredCount} registros validados sin pérdida de información existente.`,
        'success',
      );
    } catch (err) {
      onNotify(
        'Error al restaurar respaldo',
        err instanceof Error ? err.message : 'Archivo JSON dañado',
        'error',
      );
    } finally {
      setRestoring(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
          Copias de seguridad y respaldo
        </h1>
        <p className="text-sm text-[#D3D6DB] mt-0.5">
          Exportación integral de inventario, personal, historiales, pendientes, recordatorios, alertas, actas y evidencias fotográficas
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Productos</p>
          <p className="font-display text-2xl font-bold text-white tabular-nums mt-1">{counts.products}</p>
        </div>
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Trabajadores</p>
          <p className="font-display text-2xl font-bold text-white tabular-nums mt-1">{counts.workers}</p>
        </div>
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Movimientos</p>
          <p className="font-display text-2xl font-bold text-white tabular-nums mt-1">{counts.movements}</p>
        </div>
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Actas y fotos</p>
          <p className="font-display text-2xl font-bold text-[#E31B36] tabular-nums mt-1">{counts.deliveries}</p>
        </div>
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Pendientes</p>
          <p className="font-display text-2xl font-bold text-white tabular-nums mt-1">{counts.pendingTasks ?? 0}</p>
        </div>
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4">
          <p className="text-xs text-[#D3D6DB]">Recordatorios / Alertas</p>
          <p className="font-display text-2xl font-bold text-white tabular-nums mt-1">
            {(counts.reminders ?? 0) + (counts.stockAlerts ?? 0)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 space-y-4">
          <div className="w-11 h-11 rounded-2xl bg-[#C8102E]/15 border border-[#E31B36]/40 flex items-center justify-center">
            <Database className="w-5 h-5 text-[#E31B36]" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">Exportar respaldo completo</h2>
            <p className="text-xs text-[#D3D6DB] mt-1 leading-relaxed">
              Genera un paquete JSON esquema v2 que incluye inventario, proveedores, personal, historiales, pendientes, recordatorios, alertas de stock, configuración IA y evidencias fotográficas.
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExport}
            className="w-full rounded-xl bg-[#C8102E] py-3 px-4 text-xs font-bold text-white hover:bg-[#A30E26] disabled:opacity-60 inline-flex items-center justify-center gap-2 min-h-[44px]"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Empaquetando respaldo...' : 'Descargar respaldo completo'}
          </button>
        </div>

        <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 space-y-4">
          <div className="w-11 h-11 rounded-2xl bg-[#454B54] border border-[#626A75] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-[#E31B36]" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">Restauración validada</h2>
            <p className="text-xs text-[#D3D6DB] mt-1 leading-relaxed">
              Verifica el esquema y las relaciones de un archivo oficial SST DATASTOCK antes de incorporar registros faltantes sin sobrescribir datos vigentes.
            </p>
          </div>
          {isAdmin ? (
            <label className="w-full rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#E31B36] py-3 px-4 text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer min-h-[44px]">
              <Upload className="w-4 h-4 text-[#E31B36]" />
              <span>{restoring ? 'Validando y restaurando...' : 'Seleccionar respaldo JSON'}</span>
              <input
                type="file"
                accept="application/json,.json"
                disabled={restoring}
                onChange={handleRestoreFile}
                className="sr-only"
              />
            </label>
          ) : (
            <p className="text-xs text-[#FFB84D]">
              Solo el Administrador puede ejecutar restauraciones de respaldo.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
