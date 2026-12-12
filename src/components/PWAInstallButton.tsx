import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#454B54] border border-[#E31B36]/60 px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C8102E] hover:border-[#C8102E] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{compact ? 'Instalar' : 'Instalar aplicación'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2 text-xs font-medium text-white hover:border-[#E31B36] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
        >
          <Smartphone className="w-4 h-4 text-[#E31B36]" />
          <span>{compact ? 'Instalar' : 'Instalar en iOS'}</span>
        </button>

        {showGuide && (
          <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#3B4048] border border-[#626A75] p-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display text-lg font-bold text-white">Instalar SST DATASTOCK</h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="text-[#D3D6DB] hover:text-white p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-[#D3D6DB] leading-relaxed">
                1. Pulsa el botón <strong className="text-white">Compartir</strong> en la barra de Safari.
                <br />
                2. Desplázate y selecciona <strong className="text-white">Agregar a inicio</strong>.
                <br />
                3. Confirma con <strong className="text-[#E31B36]">Agregar</strong> para abrir SST DATASTOCK como aplicación independiente.
              </p>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full rounded-xl bg-[#C8102E] hover:bg-[#A30E26] py-2.5 text-sm font-semibold text-white"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#FFB84D] px-3.5 py-2 text-xs font-semibold text-[#30343B] shadow-xl">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Sin conexión — Mostrando datos en caché</span>
    </div>
  );
};
