import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let readable = error.message || 'Se produjo un error inesperado en la aplicación.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && parsed.error) {
        if (String(parsed.error).includes('Missing or insufficient permissions')) {
          readable = `Acceso denegado en ${parsed.path || 'la base de datos'}. Verifica que tu usuario esté autorizado y tenga el rol correspondiente.`;
        } else {
          readable = String(parsed.error);
        }
      }
    } catch {
      // plain string message
    }
    return { hasError: true, message: readable };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary capturó un fallo:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#30343B] text-white flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-[#3B4048] border border-[#626A75] rounded-2xl p-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#FF5C70]/15 border border-[#FF5C70]/40 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6 text-[#FF5C70]" />
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              Ocurrió un inconveniente
            </h2>
            <p className="text-sm text-[#D3D6DB] mt-2 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center justify-center gap-2 bg-[#C8102E] hover:bg-[#A30E26] text-white font-semibold text-sm px-5 py-2.5 rounded-xl transition min-h-[44px]"
            >
              <RotateCcw className="w-4 h-4" />
              Recargar SST DATASTOCK
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
