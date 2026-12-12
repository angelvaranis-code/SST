import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Upload, X, ZoomIn } from 'lucide-react';
import { compressDataUrl, compressImageFile } from '../utils/imageUtils';

interface CameraCaptureModalProps {
  title: string;
  defaultFacing?: 'environment' | 'user';
  onCapture: (dataUrl: string) => void;
  onClose: () => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  title,
  defaultFacing = 'environment',
  onCapture,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(defaultFacing);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    let active = true;
    const startCamera = async () => {
      stopStream();
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Tu navegador o contexto actual no permite abrir la cámara en vivo. Puedes cargar una fotografía desde tu dispositivo.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch {
        setCameraError('No se pudo acceder a la cámara. Autoriza el permiso o selecciona una imagen desde tu dispositivo.');
      }
    };
    startCamera();
    return () => {
      active = false;
      stopStream();
    };
  }, [facingMode]);

  const handleSnap = async () => {
    const video = videoRef.current;
    if (!video) return;
    setCapturing(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 800;
      canvas.height = video.videoHeight || 600;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Error al capturar fotograma');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const rawUrl = canvas.toDataURL('image/jpeg', 0.85);
      const compressed = await compressDataUrl(rawUrl, 760, 0.74);
      stopStream();
      onCapture(compressed);
      onClose();
    } catch {
      setCameraError('Error al procesar la fotografía capturada.');
    } finally {
      setCapturing(false);
    }
  };

  const handleFallbackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCapturing(true);
    try {
      const compressed = await compressImageFile(file);
      stopStream();
      onCapture(compressed);
      onClose();
    } catch {
      setCameraError('No se pudo procesar el archivo seleccionado.');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#3B4048] border border-[#626A75] overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#626A75]">
          <h3 className="font-display text-base font-bold text-white">{title}</h3>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            className="text-[#D3D6DB] hover:text-white p-1.5 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!cameraError ? (
            <div className="relative rounded-xl overflow-hidden bg-[#30343B] border border-[#626A75] aspect-[4/3]">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-6 text-center space-y-3">
              <Camera className="w-10 h-10 text-[#FFB84D] mx-auto" />
              <p className="text-sm text-[#D3D6DB]">{cameraError}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            {!cameraError && (
              <>
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#D3D6DB] min-h-[44px]"
                >
                  <RefreshCw className="w-4 h-4" />
                  Cambiar cámara
                </button>
                <button
                  type="button"
                  disabled={capturing}
                  onClick={handleSnap}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] text-white text-sm font-bold disabled:opacity-50 min-h-[44px] transition"
                >
                  <Camera className="w-4 h-4" />
                  {capturing ? 'Procesando...' : 'Capturar foto'}
                </button>
              </>
            )}

            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#E31B36] cursor-pointer min-h-[44px] ml-auto">
              <Upload className="w-4 h-4 text-[#E31B36]" />
              <span>Subir desde archivo</span>
              <input
                type="file"
                accept="image/*"
                capture={facingMode}
                onChange={handleFallbackFile}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PhotoInputFieldProps {
  label: string;
  required?: boolean;
  helperText?: string;
  value?: string;
  defaultFacing?: 'environment' | 'user';
  disabled?: boolean;
  onChange: (dataUrl: string | undefined) => void;
}

export const PhotoInputField: React.FC<PhotoInputFieldProps> = ({
  label,
  required = false,
  helperText,
  value,
  defaultFacing = 'environment',
  disabled = false,
  onChange,
}) => {
  const [showCamera, setShowCamera] = useState(false);
  const [showZoom, setShowZoom] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessing(true);
    setErr(null);
    try {
      const compressed = await compressImageFile(file);
      onChange(compressed);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Error al procesar imagen');
    } finally {
      setProcessing(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-sm font-semibold text-white">
          {label}
          {required && <span className="text-[#E31B36] ml-1">*</span>}
        </label>
        {value && !disabled && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="text-xs text-[#FF5C70] hover:underline"
          >
            Quitar foto
          </button>
        )}
      </div>
      {helperText && <p className="text-xs text-[#D3D6DB]">{helperText}</p>}

      {value ? (
        <div className="relative rounded-2xl overflow-hidden bg-[#30343B] border border-[#626A75] aspect-[4/3] max-h-60 group">
          <img
            src={value}
            alt={label}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowZoom(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-white bg-[#3B4048]/95 border border-[#626A75] px-3 py-1.5 rounded-lg hover:border-[#E31B36]"
            >
              <ZoomIn className="w-3.5 h-3.5 text-[#E31B36]" />
              Ampliar
            </button>
            {!disabled && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCamera(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#C8102E] hover:bg-[#A30E26] px-3 py-1.5 rounded-lg transition"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Cambiar
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-[#626A75] bg-[#30343B]/70 p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-center sm:text-left">
            <p className="text-sm font-medium text-white">
              {processing ? 'Optimizando fotografía...' : 'Sin fotografía adjunta'}
            </p>
            <p className="text-xs text-[#D3D6DB]">
              Toma una foto directa o selecciona desde la galería.
            </p>
          </div>
          {!disabled && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowCamera(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] text-white text-xs font-bold transition min-h-[44px]"
              >
                <Camera className="w-4 h-4" />
                Cámara
              </button>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#E31B36] cursor-pointer min-h-[44px]">
                <Upload className="w-4 h-4 text-[#E31B36]" />
                Galería
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {err && <p className="text-xs text-[#FF5C70]">{err}</p>}

      {showCamera && (
        <CameraCaptureModal
          title={label}
          defaultFacing={defaultFacing}
          onCapture={(url) => onChange(url)}
          onClose={() => setShowCamera(false)}
        />
      )}

      {showZoom && value && (
        <div
          onClick={() => setShowZoom(false)}
          className="fixed inset-0 z-[98] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="relative max-w-3xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setShowZoom(false)}
              className="absolute -top-11 right-0 text-white hover:text-[#E31B36] p-2"
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={value}
              alt={label}
              className="w-full max-h-[82vh] object-contain rounded-2xl border border-[#626A75]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
