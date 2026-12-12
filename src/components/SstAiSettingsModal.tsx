import React, { useEffect, useState } from 'react';
import {
  Activity,
  BellRing,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useSstAi } from '../contexts/SstAiContext';
import {
  fetchVapidPublicKeyClient,
  subscribeWebPushClient,
  unsubscribeWebPushClient,
} from '../services/authClient';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export const SstAiSettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    voiceSettings,
    updateVoiceSettings,
    availableVoices,
    micStatus,
    speechSupported,
    ttsSupported,
    isListeningActive,
    startListening,
    stopListening,
    speakText,
    testMicAndConnection,
  } = useSstAi();

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    micOk: boolean;
    aiOk: boolean;
    detail: string;
  } | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const pushSupported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  useEffect(() => {
    if (!settingsOpen || !pushSupported) return;
    fetchVapidPublicKeyClient()
      .then((res) => setPushSubscribed(res.subscribed))
      .catch(() => undefined);
  }, [settingsOpen, pushSupported]);

  if (!settingsOpen) return null;

  const handleTogglePush = async () => {
    if (!pushSupported) return;
    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      if (pushSubscribed) {
        const existing = await reg.pushManager.getSubscription();
        if (existing) {
          await unsubscribeWebPushClient(existing.endpoint);
          await existing.unsubscribe().catch(() => undefined);
        } else {
          await unsubscribeWebPushClient();
        }
        setPushSubscribed(false);
        updateVoiceSettings({ backgroundAlertsPush: false });
      } else {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') return;
        const { publicKey } = await fetchVapidPublicKeyClient();
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
        });
        await subscribeWebPushClient(sub.toJSON());
        setPushSubscribed(true);
        updateVoiceSettings({ backgroundAlertsPush: true });
      }
    } catch {
      // ignore if environment doesn't allow push
    } finally {
      setPushBusy(false);
    }
  };

  const handleRunDiagnostics = async () => {
    setTesting(true);
    try {
      const res = await testMicAndConnection();
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const micLabel = (() => {
    switch (micStatus) {
      case 'ESCUCHANDO_WAKE':
        return 'Escuchando "Hola SST" / "Oye SST"';
      case 'ESCUCHANDO_COMANDO':
        return 'Escuchando comando de voz...';
      case 'PROCESANDO':
        return 'Procesando consulta...';
      case 'HABLANDO':
        return 'Respondiendo por voz...';
      case 'SIN_PERMISO':
        return 'Sin permiso de micrófono';
      case 'NO_COMPATIBLE':
        return 'Navegador sin soporte de voz';
      case 'ERROR_CONEXION':
        return 'Error de audio / conexión';
      default:
        return 'Inactivo';
    }
  })();

  return (
    <div
      onClick={() => setSettingsOpen(false)}
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-3xl bg-[#3B4048] border border-[#626A75] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-[#626A75] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm sm:text-base font-extrabold text-white tracking-wide uppercase">
              CONFIGURACIÓN DE SST AI
            </h2>
            <p className="text-[11px] text-[#D3D6DB]">
              Voz, detección por palabra clave, idioma y alertas en dispositivo
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Cerrar configuración SST AI"
            className="p-2 rounded-xl text-[#D3D6DB] hover:text-white hover:bg-[#454B54]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-xs">
          {/* Mic Status & Quick Stop */}
          <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {isListeningActive ? (
                <Mic className="w-4 h-4 text-[#E31B36] animate-pulse" />
              ) : (
                <MicOff className="w-4 h-4 text-[#D3D6DB]" />
              )}
              <div>
                <p className="font-bold text-white">Estado del micrófono</p>
                <p className="text-[11px] text-[#D3D6DB]">{micLabel}</p>
              </div>
            </div>

            {isListeningActive ? (
              <button
                type="button"
                onClick={stopListening}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FF5C70]/15 border border-[#FF5C70]/40 text-[#FF5C70] font-bold hover:bg-[#FF5C70]/25"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Detener escucha
              </button>
            ) : (
              <button
                type="button"
                disabled={!speechSupported}
                onClick={() => startListening(voiceSettings.listeningMode === 'PUSH_TO_TALK')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#C8102E] text-white font-bold hover:bg-[#A30E26] disabled:opacity-40"
              >
                <Mic className="w-3.5 h-3.5" />
                Activar micrófono
              </button>
            )}
          </div>

          {/* Listening Mode & Wake Word */}
          <div className="space-y-2">
            <label className="block font-bold text-white">Modo de escucha</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  updateVoiceSettings({ listeningMode: 'WAKE_WORD', wakeWordEnabled: true })
                }
                className={`p-3 rounded-2xl border text-left transition ${
                  voiceSettings.listeningMode === 'WAKE_WORD'
                    ? 'bg-[#C8102E]/20 border-[#E31B36] text-white'
                    : 'bg-[#454B54] border-[#626A75] text-[#D3D6DB]'
                }`}
              >
                <p className="font-bold flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-[#E31B36]" />
                  Activación por voz
                </p>
                <p className="text-[11px] opacity-85 mt-0.5">
                  Detecta &ldquo;Hola SST&rdquo; u &ldquo;Oye SST&rdquo; mientras está activo
                </p>
              </button>

              <button
                type="button"
                onClick={() => updateVoiceSettings({ listeningMode: 'PUSH_TO_TALK' })}
                className={`p-3 rounded-2xl border text-left transition ${
                  voiceSettings.listeningMode === 'PUSH_TO_TALK'
                    ? 'bg-[#C8102E]/20 border-[#E31B36] text-white'
                    : 'bg-[#454B54] border-[#626A75] text-[#D3D6DB]'
                }`}
              >
                <p className="font-bold flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 text-[#E31B36]" />
                  Pulsar para hablar
                </p>
                <p className="text-[11px] opacity-85 mt-0.5">
                  Escucha un comando directo cuando pulsas el micrófono
                </p>
              </button>
            </div>
          </div>

          {/* Language & Voice */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-white mb-1.5">Idioma de voz</label>
              <select
                value={voiceSettings.language}
                onChange={(e) =>
                  updateVoiceSettings({
                    language: e.target.value as 'es-BO' | 'es-ES' | 'es-419',
                  })
                }
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3 py-2.5 text-white focus:outline-none focus:border-[#E31B36]"
              >
                <option value="es-BO">Español (Bolivia)</option>
                <option value="es-419">Español (Latinoamérica)</option>
                <option value="es-ES">Español (España)</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-white mb-1.5">Voz de respuesta (TTS)</label>
              <select
                value={voiceSettings.voiceURI}
                disabled={!ttsSupported}
                onChange={(e) => updateVoiceSettings({ voiceURI: e.target.value })}
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3 py-2.5 text-white focus:outline-none focus:border-[#E31B36] disabled:opacity-50"
              >
                <option value="">Automática en español</option>
                {availableVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Volume Slider & TTS Toggle */}
          <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#E31B36]" />
                <div>
                  <p className="font-bold text-white">Respuesta por voz</p>
                  <p className="text-[11px] text-[#D3D6DB]">
                    SST AI lee en voz alta el resumen de cada respuesta por voz
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={voiceSettings.ttsEnabled}
                onChange={(e) => updateVoiceSettings({ ttsEnabled: e.target.checked })}
                className="w-4 h-4 accent-[#C8102E]"
              />
            </div>

            <div className="flex items-center gap-3">
              <span className="text-[11px] text-[#D3D6DB] w-16">Volumen</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(voiceSettings.speechVolume * 100)}
                onChange={(e) =>
                  updateVoiceSettings({ speechVolume: Number(e.target.value) / 100 })
                }
                className="flex-1 accent-[#C8102E]"
              />
              <span className="font-mono-data text-[11px] text-white w-10 text-right">
                {Math.round(voiceSettings.speechVolume * 100)}%
              </span>
              {ttsSupported && voiceSettings.ttsEnabled && (
                <button
                  type="button"
                  onClick={() => speakText('Te escucho. SST AI operativo.')}
                  className="px-2.5 py-1 rounded-lg bg-[#3B4048] border border-[#626A75] text-[11px] text-white font-semibold hover:border-[#E31B36]"
                >
                  Probar voz
                </button>
              )}
            </div>
          </div>

          {/* Realtime Transcript & Push Alerts Toggles */}
          <div className="space-y-2.5">
            <label className="flex items-center justify-between gap-3 rounded-2xl bg-[#454B54] border border-[#626A75] p-3.5 cursor-pointer">
              <div>
                <p className="font-bold text-white">Mostrar transcripción en tiempo real</p>
                <p className="text-[11px] text-[#D3D6DB]">
                  Visualiza lo que escucha el micrófono mientras hablas
                </p>
              </div>
              <input
                type="checkbox"
                checked={voiceSettings.realtimeTranscript}
                onChange={(e) => updateVoiceSettings({ realtimeTranscript: e.target.checked })}
                className="w-4 h-4 accent-[#C8102E]"
              />
            </label>

            <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#454B54] border border-[#626A75] p-3.5">
              <div className="flex items-center gap-2">
                <BellRing className="w-4 h-4 text-[#E31B36] shrink-0" />
                <div>
                  <p className="font-bold text-white">Alertas automáticas en segundo plano</p>
                  <p className="text-[11px] text-[#D3D6DB]">
                    {pushSupported
                      ? pushSubscribed
                        ? 'Web Push activo para alertas de stock bajo y recordatorios'
                        : 'Activa Web Push para recibir alertas fuera de la pantalla'
                      : 'Las alertas se mostrarán en el centro de notificaciones'}
                  </p>
                </div>
              </div>
              {pushSupported && (
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={handleTogglePush}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                    pushSubscribed
                      ? 'bg-[#C8102E]/20 border-[#E31B36]/50 text-white'
                      : 'bg-[#3B4048] border-[#626A75] text-white hover:border-[#E31B36]'
                  }`}
                >
                  {pushBusy ? 'Procesando...' : pushSubscribed ? 'Activo' : 'Activar'}
                </button>
              )}
            </div>
          </div>

          {/* Test Connection & Microphone */}
          <div className="pt-1 space-y-2">
            <button
              type="button"
              disabled={testing}
              onClick={handleRunDiagnostics}
              className="w-full py-2.5 rounded-2xl bg-[#454B54] border border-[#626A75] hover:border-[#E31B36] text-white font-bold inline-flex items-center justify-center gap-2 transition"
            >
              {testing ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#E31B36]" />
              ) : (
                <Activity className="w-4 h-4 text-[#E31B36]" />
              )}
              Probar micrófono y conexión SST AI
            </button>

            {testResult && (
              <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-3 text-[11px] flex items-start gap-2">
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    testResult.micOk && testResult.aiOk ? 'text-emerald-400' : 'text-[#FF5C70]'
                  }`}
                />
                <span className="text-[#D3D6DB] leading-relaxed">{testResult.detail}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
