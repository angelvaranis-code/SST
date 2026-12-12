import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  CalendarPlus,
  Check,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  User as UserIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PendingTaskDraft } from '../types';
import { useSstAi } from '../contexts/SstAiContext';
import { formatTimeEs, getPendingTypeLabel } from '../utils/imageUtils';

interface SstAiViewProps {
  onNavigateToPending: (draft?: PendingTaskDraft) => void;
}

const QUICK_PROMPTS = [
  'Consultar stock',
  'Productos por agotarse',
  'Última entrega',
  'Entregas pendientes',
  'Resumen de inventario',
  'Productos más entregados este mes',
] as const;

export const SstAiView: React.FC<SstAiViewProps> = ({ onNavigateToPending }) => {
  const {
    aiConfig,
    messages,
    sending,
    savingDraftId,
    setSettingsOpen,
    voiceSettings,
    updateVoiceSettings,
    micStatus,
    speechSupported,
    liveTranscript,
    voiceError,
    isListeningActive,
    sendQuery,
    confirmDraft,
    cancelDraft,
    clearConversation,
    handleActionClick,
    toggleMicrophoneAction,
    stopListening,
  } = useSstAi();

  const [input, setInput] = useState('');
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending, liveTranscript]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean || sending) return;
    setInput('');
    sendQuery(clean).catch(() => undefined);
  };

  return (
    <div className="space-y-5 max-w-[1040px] mx-auto">
      {/* Header Banner */}
      <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#C8102E]/15 border border-[#E31B36]/40 flex items-center justify-center shrink-0">
            <Sparkles className="w-6 h-6 text-[#E31B36]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                SST AI
              </h1>
              <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#C8102E] text-white">
                MOVELPRO
              </span>
              {isListeningActive && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#C8102E]/20 border border-[#E31B36]/50 text-white animate-pulse">
                  {micStatus === 'ESCUCHANDO_COMANDO' ? 'Te escucho...' : 'Voz activa'}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[#D3D6DB] mt-0.5">
              Asistente inteligente por texto y voz (&ldquo;Hola SST&rdquo;) · Consultas verificadas sobre tu base de datos
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          {aiConfig && (
            <span className="text-[11px] font-mono-data px-2.5 py-1.5 rounded-xl bg-[#454B54] border border-[#626A75] text-[#D3D6DB]">
              {aiConfig.enabled
                ? aiConfig.geminiConfigured
                  ? `Activo · ${aiConfig.usedToday || 0}/${aiConfig.dailyLimitPerUser} hoy`
                  : 'Pendiente clave Gemini'
                : 'Deshabilitado por Admin'}
            </span>
          )}

          <button
            type="button"
            onClick={() => updateVoiceSettings({ ttsEnabled: !voiceSettings.ttsEnabled })}
            title={voiceSettings.ttsEnabled ? 'Silenciar voz' : 'Activar respuesta por voz'}
            className={`p-2 rounded-xl border transition ${
              voiceSettings.ttsEnabled
                ? 'bg-[#C8102E]/20 border-[#E31B36]/50 text-white'
                : 'bg-[#454B54] border-[#626A75] text-[#D3D6DB]'
            }`}
          >
            {voiceSettings.ttsEnabled ? <Volume2 className="w-4 h-4 text-[#E31B36]" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Configuración de SST AI"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#E31B36] transition"
          >
            <Settings className="w-4 h-4 text-[#E31B36]" />
            <span className="hidden sm:inline">Voz y Ajustes</span>
          </button>

          <button
            type="button"
            onClick={clearConversation}
            title="Limpiar conversación"
            className="p-2 rounded-xl bg-[#454B54] border border-[#626A75] text-[#D3D6DB] hover:text-white transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Voice Banner */}
      {(isListeningActive || liveTranscript || voiceError) && (
        <div
          className={`rounded-2xl px-4 py-2.5 border text-xs flex flex-wrap items-center justify-between gap-2 ${
            voiceError
              ? 'bg-[#FF5C70]/10 border-[#FF5C70]/35 text-[#FF5C70]'
              : 'bg-[#C8102E]/15 border-[#E31B36]/40 text-white'
          }`}
        >
          <span>
            {voiceError ? (
              voiceError
            ) : liveTranscript ? (
              <>
                <strong>Transcripción:</strong> &ldquo;{liveTranscript}&rdquo;
              </>
            ) : micStatus === 'ESCUCHANDO_COMANDO' ? (
              'Te escucho... indica tu consulta o recordatorio.'
            ) : (
              'Modo activación por voz activo. Di "Hola SST" u "Oye SST".'
            )}
          </span>
          {isListeningActive && (
            <button
              type="button"
              onClick={stopListening}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FF5C70]/20 text-[#FF5C70] font-bold text-[11px]"
            >
              <Square className="w-3 h-3 fill-current" />
              Detener escucha
            </button>
          )}
        </div>
      )}

      {/* Quick Prompt Buttons */}
      <div className="flex flex-wrap gap-2">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={sending}
            onClick={() => sendQuery(q)}
            className="px-3.5 py-2 rounded-xl bg-[#3B4048] border border-[#626A75] hover:border-[#E31B36] text-xs font-semibold text-white hover:text-white hover:bg-[#454B54] transition disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Conversation Area */}
      <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col min-h-[430px] max-h-[62vh] overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.role === 'assistant' && (
                <div className="w-8 h-8 rounded-xl bg-[#C8102E]/15 border border-[#E31B36]/40 flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="w-4 h-4 text-[#E31B36]" />
                </div>
              )}

              <div
                className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 space-y-2.5 ${
                  msg.role === 'user'
                    ? 'bg-[#C8102E] text-white font-medium'
                    : 'bg-[#454B54] border border-[#626A75] text-white'
                }`}
              >
                <div className="text-xs sm:text-sm whitespace-pre-wrap leading-relaxed">
                  {msg.text}
                </div>

                {/* Action Shortcuts */}
                {msg.actions && msg.actions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {msg.actions.map((act, idx) => (
                      <button
                        key={`${act.kind}_${idx}`}
                        type="button"
                        onClick={() => handleActionClick(act)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#3B4048] border border-[#626A75] hover:border-[#E31B36] text-[11px] font-semibold text-white transition"
                      >
                        {act.label}
                        <ExternalLink className="w-3 h-3 text-[#E31B36]" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Pending Draft Confirmation Card */}
                {msg.pendingDraft && (
                  <div className="mt-2 rounded-2xl bg-[#3B4048] border border-[#E31B36]/50 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E31B36]">
                        <CalendarPlus className="w-4 h-4" />
                        Borrador de pendiente (requiere confirmación)
                      </span>
                      <span className="text-[10px] font-mono-data px-2 py-0.5 rounded bg-[#454B54] text-[#D3D6DB]">
                        {msg.pendingDraft.priority}
                      </span>
                    </div>

                    <div className="text-xs space-y-1 text-[#D3D6DB]">
                      <p className="text-white font-semibold">{msg.pendingDraft.title}</p>
                      <p>
                        Tipo:{' '}
                        <strong className="text-white">
                          {getPendingTypeLabel(msg.pendingDraft.taskType)}
                        </strong>
                        {' · '}
                        Fecha:{' '}
                        <strong className="text-white font-mono-data">
                          {msg.pendingDraft.scheduledDate} {msg.pendingDraft.scheduledTime}
                        </strong>
                      </p>
                      {msg.pendingDraft.productName && (
                        <p>
                          Producto:{' '}
                          <strong className="text-white">{msg.pendingDraft.productName}</strong>
                          {msg.pendingDraft.pendingQuantity
                            ? ` (${msg.pendingDraft.pendingQuantity})`
                            : ''}
                        </p>
                      )}
                      {msg.pendingDraft.workerName && (
                        <p>
                          Trabajador:{' '}
                          <strong className="text-white">{msg.pendingDraft.workerName}</strong>
                        </p>
                      )}
                    </div>

                    {msg.draftStatus === 'CONFIRMED' ? (
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                        <Check className="w-4 h-4" />
                        Guardado en Pendientes con recordatorios programados
                      </div>
                    ) : msg.draftStatus === 'CANCELLED' ? (
                      <p className="text-xs text-[#D3D6DB]">Borrador descartado.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          disabled={savingDraftId === msg.id}
                          onClick={() => confirmDraft(msg.id, msg.pendingDraft!)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#C8102E] text-white text-xs font-bold hover:bg-[#A30E26] disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {savingDraftId === msg.id ? 'Guardando...' : 'Confirmar y guardar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateToPending(msg.pendingDraft!)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#E31B36]"
                        >
                          Editar en Pendientes
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => cancelDraft(msg.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs text-[#D3D6DB] hover:text-[#FF5C70]"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-[10px] opacity-75">
                  <span>{formatTimeEs(msg.timestampIso)}</span>
                  {msg.role === 'assistant' && msg.toolsUsed && msg.toolsUsed.length > 0 && (
                    <span className="font-mono-data truncate">
                      Consultado: {msg.toolsUsed.join(', ')}
                    </span>
                  )}
                </div>
              </div>

              {msg.role === 'user' && (
                <div className="w-8 h-8 rounded-xl bg-[#454B54] border border-[#626A75] flex items-center justify-center shrink-0 mt-0.5">
                  <UserIcon className="w-4 h-4 text-white" />
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div className="flex items-center gap-2.5 text-xs text-[#D3D6DB]">
              <Loader2 className="w-4 h-4 animate-spin text-[#E31B36]" />
              <span>SST AI está consultando el inventario en tiempo real...</span>
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Input Form + Voice Mic */}
        <form
          onSubmit={handleSubmit}
          className="p-3 sm:p-4 border-t border-[#626A75] bg-[#30343B]/90 flex items-center gap-2.5"
        >
          <button
            type="button"
            disabled={!speechSupported}
            onClick={toggleMicrophoneAction}
            title={
              !speechSupported
                ? 'Voz no compatible en este navegador'
                : isListeningActive
                  ? 'Detener micrófono'
                  : 'Activar reconocimiento de voz'
            }
            aria-label={isListeningActive ? 'Detener micrófono' : 'Activar voz'}
            className={`min-w-[46px] min-h-[46px] rounded-2xl border flex items-center justify-center transition shrink-0 ${
              isListeningActive
                ? 'bg-[#C8102E] text-white border-[#C8102E] animate-pulse'
                : 'bg-[#454B54] border-[#626A75] text-white hover:border-[#E31B36] disabled:opacity-40'
            }`}
          >
            {isListeningActive ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Pregunta por stock, trabajador, reportes o di "Hola SST"...'
            className="flex-1 rounded-2xl bg-[#454B54] border border-[#626A75] px-4 py-3 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
          />

          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="min-h-[46px] px-4 sm:px-5 rounded-2xl bg-[#C8102E] text-white font-bold text-xs sm:text-sm inline-flex items-center gap-2 hover:bg-[#A30E26] disabled:opacity-50 transition shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Consultar</span>
          </button>
        </form>
      </div>
    </div>
  );
};
