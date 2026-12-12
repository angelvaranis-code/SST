import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ToastMessage } from '../types';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      aria-live="polite"
      className="fixed top-4 right-4 z-[90] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const styles = {
            success: {
              border: 'border-[#D3D6DB]/55',
              icon: <CheckCircle2 className="w-5 h-5 text-white shrink-0" />,
              bg: 'bg-[#3B4048]/95',
            },
            warning: {
              border: 'border-[#FFB84D]/55',
              icon: <AlertTriangle className="w-5 h-5 text-[#FFB84D] shrink-0" />,
              bg: 'bg-[#3B4048]/95',
            },
            error: {
              border: 'border-[#FF5C70]/55',
              icon: <XCircle className="w-5 h-5 text-[#FF5C70] shrink-0" />,
              bg: 'bg-[#3B4048]/95',
            },
            info: {
              border: 'border-[#E31B36]/60',
              icon: <Info className="w-5 h-5 text-[#E31B36] shrink-0" />,
              bg: 'bg-[#3B4048]/95',
            },
          }[toast.variant];

          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className={`pointer-events-auto ${styles.bg} ${styles.border} border backdrop-blur-md rounded-2xl p-3.5 shadow-2xl flex items-start gap-3`}
            >
              {styles.icon}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-white leading-snug">{toast.title}</p>
                {toast.description && (
                  <p className="text-xs text-[#D3D6DB] mt-0.5 leading-relaxed">{toast.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Cerrar notificación"
                className="text-[#D3D6DB] hover:text-white p-1 rounded-lg transition-colors min-w-[28px] min-h-[28px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
