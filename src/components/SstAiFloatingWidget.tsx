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
import { AnimatePresence, motion } from 'motion/react';
import { useSstAi } from '../contexts/SstAiContext';
import { formatTimeEs, getPendingTypeLabel } from '../utils/imageUtils';
import { BrandLogoMark } from './BrandLogo';
import { SstAiSettingsModal } from './SstAiSettingsModal';

const WIDGET_QUICK_PROMPTS = [
  'Stock crítico',
  'Última entrega',
  'Pendientes de hoy',
  'Resumen de inventario',
];

export const SstAiFloatingWidget: React.FC = () => {
  const {
    aiConfig,
    messages,
    sending,
    savingDraftId,
    widgetOpen,
    setWidgetOpen,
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
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (widgetOpen) {
      scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [widgetOpen, messages.length, sending, liveTranscript]);

  const statusPill = (() => {
    switch (micStatus) {
      case 'ESCUCHANDO_WAKE':
        return { text: 'Escuchando "Hola SST"', active: true };
      case 'ESCUCHANDO_COMANDO':
        return { text: 'Te escucho...', active: true };
      case 'PROCESANDO':
        return { text: 'Consultando...', active: true };
      case 'HABLANDO':
        return { text: 'Hablando...', active: true };
      case 'SIN_PERMISO':
        return { text: 'Sin permiso mic', active: false };
      default:
        return { text: aiConfig?.enabled ? 'Listo' : 'Pausado', active: false };
    }
  })();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean || sending) return;
    setInput('');
    sendQuery(clean).catch(() => undefined);
  };

  return (
    <>
      {/* Global Floating SST AI Launcher */}
      <div className="fixed bottom-20 left-4 lg:bottom-8 lg:left-auto lg:right-[104px] z-40 flex items-center gap-2">
        <motion.button
          type="button"
          whileTap={{ scale: 0.95 }}
          onClick={() => setWidgetOpen(!widgetOpen)}
          aria-label="Abrir asistente SST AI"
          className={`relative h-12 sm:h-14 px-4 rounded-full border shadow-[0_10px_30px_rgba(0,0,0,0.5)] flex items-center gap-2.5 font-display font-extrabold text-xs sm:text-sm transition ${
            widgetOpen
              ? 'bg-[#3B4048] text-white border-[#E31B36]'
              : 'bg-[#C8102E] text-white border-[#E31B36] hover:bg-[#A30E26]'
          }`}
        >
          <span className="relative flex items-center justify-center">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
            {isListeningActive && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-white animate-ping" />
            )}
          </span>
          <span>SST AI</span>
          {isListeningActive && (
            <span className="w-2 h-2 rounded-full bg-white" title={statusPill.text} />
          )}
        </motion.button>

        {isListeningActive && !widgetOpen && (
          <button
            type="button"
            onClick={stopListening}
            title="Detener escucha de voz"
            aria-label="Detener escucha de voz"
            className="h-10 w-10 rounded-full bg-[#3B4048] border border-[#FF5C70]/50 text-[#FF5C70] flex items-center justify-center shadow-lg hover:bg-[#FF5C70]/15"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        )}
      </div>

      {/* Persistent Slide-Over SST AI Drawer */}
      <AnimatePresence>
        {widgetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex justify-end"
            onClick={() => setWidgetOpen(false)}
          >
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:w-[440px] max-w-full h-full bg-[#3B4048] border-l border-[#626A75] flex flex-col shadow-[0_24px_64px_rgba(0,0,0,0.75)]"
            >
              {/* Drawer Header */}
              <div className="px-4 py-3.5 border-b border-[#626A75] bg-[#30343B] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandLogoMark className="w-8 h-8 shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-display font-extrabold text-sm text-white">SST AI</span>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#C8102E] text-white">
                        MOVELPRO
                      </span>
                    </div>
                    <p
                      className={`text-[10px] font-semibold truncate ${
                        statusPill.active ? 'text-[#E31B36]' : 'text-[#D3D6DB]'
                      }`}
                    >
                      {statusPill.text}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      updateVoiceSettings({ ttsEnabled: !voiceSettings.ttsEnabled })
                    }
                    title={
                      voiceSettings.ttsEnabled
                        ? 'Silenciar respuestas por voz'
                        : 'Activar respuestas por voz'
                    }
                    className={`p-2 rounded-xl border transition ${
                      voiceSettings.ttsEnabled
                        ? 'bg-[#C8102E]/20 border-[#E31B36]/50 text-white'
                        : 'bg-[#454B54] border-[#626A75] text-[#D3D6DB]'
                    }`}
                  >
                    {voiceSettings.ttsEnabled ? (
                      <Volume2 className="w-4 h-4 text-[#E31B36]" />
                    ) : (
                      <VolumeX className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    title="Configuración de SST AI"
                    aria-label="Configuración de SST AI"
                    className="p-2 rounded-xl bg-[#454B54] border border-[#626A75] text-[#D3D6DB] hover:text-white hover:border-[#E31B36]"
                  >
                    <Settings className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={clearConversation}
                    title="Limpiar conversación"
                    aria-label="Limpiar conversación"
                    className="p-2 rounded-xl bg-[#454B54] border border-[#626A75] text-[#D3D6DB] hover:text-white"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setWidgetOpen(false)}
                    aria-label="Cerrar SST AI"
                    className="p-2 rounded-xl bg-[#454B54] border border-[#626A75] text-[#D3D6DB] hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Voice Status / Live Transcript Banner */}
              {(isListeningActive || liveTranscript || voiceError) && (
                <div
                  className={`px-4 py-2 border-b text-[11px] flex items-center justify-between gap-2 ${
                    voiceError
                      ? 'bg-[#FF5C70]/10 border-[#FF5C70]/30 text-[#FF5C70]'
                      : 'bg-[#C8102E]/15 border-[#E31B36]/40 text-white'
                  }`}
                >
                  <div className="min-w-0 flex-1 truncate">
                    {voiceError ? (
                      <span>{voiceError}</span>
                    ) : liveTranscript ? (
                      <span>
                        <strong>Escuchado:</strong> &ldquo;{liveTranscript}&rdquo;
                      </span>
                    ) : micStatus === 'ESCUCHANDO_COMANDO' ? (
                      <span>Te escucho... di tu consulta ahora</span>
                    ) : (
                      <span>Di &ldquo;Hola SST&rdquo; u &ldquo;Oye SST&rdquo; para consultar</span>
                    )}
                  </div>
                  {isListeningActive && (
                    <button
                      type="button"
                      onClick={stopListening}
                      className="px-2 py-0.5 rounded bg-[#FF5C70]/20 text-[#FF5C70] font-bold text-[10px] shrink-0"
                    >
                      Detener
                    </button>
                  )}
                </div>
              )}

              {/* Quick Suggestions */}
              <div className="px-3.5 py-2 border-b border-[#626A75] flex gap-1.5 overflow-x-auto">
                {WIDGET_QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sending}
                    onClick={() => sendQuery(q)}
                    className="px-2.5 py-1 rounded-lg bg-[#454B54] border border-[#626A75] hover:border-[#E31B36] text-[11px] font-semibold text-white whitespace-nowrap transition disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Chat Thread */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {msg.role === 'assistant' && (
                      <div className="w-7 h-7 rounded-xl bg-[#C8102E]/15 border border-[#E31B36]/40 flex items-center justify-center shrink-0 mt-0.5">
                        <Bot className="w-3.5 h-3.5 text-[#E31B36]" />
                      </div>
                    )}

                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 space-y-2 ${
                        msg.role === 'user'
                          ? 'bg-[#C8102E] text-white font-medium'
                          : 'bg-[#454B54] border border-[#626A75] text-white'
                      }`}
                    >
                      <div className="text-xs whitespace-pre-wrap leading-relaxed">{msg.text}</div>

                      {msg.actions && msg.actions.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {msg.actions.map((act, idx) => (
                            <button
                              key={`${act.kind}_${idx}`}
                              type="button"
                              onClick={() => handleActionClick(act)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#3B4048] border border-[#626A75] hover:border-[#E31B36] text-[11px] font-semibold text-white"
                            >
                              {act.label}
                              <ExternalLink className="w-3 h-3 text-[#E31B36]" />
                            </button>
                          ))}
                        </div>
                      )}

                      {msg.pendingDraft && (
                        <div className="rounded-xl bg-[#3B4048] border border-[#E31B36]/50 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#E31B36]">
                              <CalendarPlus className="w-3.5 h-3.5" />
                              Confirmar pendiente
                            </span>
                            <span className="text-[10px] font-mono-data px-1.5 py-0.5 rounded bg-[#454B54] text-[#D3D6DB]">
                              {msg.pendingDraft.priority}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-white">{msg.pendingDraft.title}</p>
                          <p className="text-[11px] text-[#D3D6DB]">
                            {getPendingTypeLabel(msg.pendingDraft.taskType)} ·{' '}
                            <span className="font-mono-data text-white">
                              {msg.pendingDraft.scheduledDate} {msg.pendingDraft.scheduledTime}
                            </span>
                          </p>

                          {msg.draftStatus === 'CONFIRMED' ? (
                            <div className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                              <Check className="w-3.5 h-3.5" />
                              Guardado en Pendientes
                            </div>
                          ) : msg.draftStatus === 'CANCELLED' ? (
                            <p className="text-[11px] text-[#D3D6DB]">Borrador descartado.</p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              <button
                                type="button"
                                disabled={savingDraftId === msg.id}
                                onClick={() => confirmDraft(msg.id, msg.pendingDraft!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#C8102E] hover:bg-[#A30E26] text-white text-[11px] font-bold"
                              >
                                <Check className="w-3 h-3" />
                                {savingDraftId === msg.id ? 'Guardando...' : 'Confirmar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => cancelDraft(msg.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#454B54] text-[11px] text-[#D3D6DB] hover:text-[#FF5C70]"
                              >
                                <X className="w-3 h-3" />
                                Cancelar
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="text-[10px] opacity-70 flex items-center justify-between">
                        <span>{formatTimeEs(msg.timestampIso)}</span>
                        {msg.role === 'assistant' && msg.actions?.length ? (
                          <ArrowUpRight className="w-3 h-3 opacity-60" />
                        ) : null}
                      </div>
                    </div>

                    {msg.role === 'user' && (
                      <div className="w-7 h-7 rounded-xl bg-[#454B54] border border-[#626A75] flex items-center justify-center shrink-0 mt-0.5">
                        <UserIcon className="w-3.5 h-3.5 text-white" />
                      </div>
                    )}
                  </div>
                ))}

                {sending && (
                  <div className="flex items-center gap-2 text-xs text-[#D3D6DB]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#E31B36]" />
                    <span>Consultando base de datos SST DATASTOCK...</span>
                  </div>
                )}
                <div ref={scrollRef} />
              </div>

              {/* Input + Voice Controls */}
              <form
                onSubmit={handleSubmit}
                className="p-3 border-t border-[#626A75] bg-[#30343B] flex items-center gap-2"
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
                        : 'Activar voz SST AI'
                  }
                  aria-label={isListeningActive ? 'Detener micrófono' : 'Activar voz'}
                  className={`min-w-[42px] min-h-[42px] rounded-xl border flex items-center justify-center transition shrink-0 ${
                    isListeningActive
                      ? 'bg-[#C8102E] text-white border-[#C8102E] animate-pulse'
                      : 'bg-[#454B54] border-[#626A75] text-white hover:border-[#E31B36] disabled:opacity-40'
                  }`}
                >
                  {isListeningActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                </button>

                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Consulta stock, trabajador o programa pendiente..."
                  className="flex-1 min-w-0 rounded-xl bg-[#454B54] border border-[#626A75] px-3 py-2.5 text-xs sm:text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
                />

                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  aria-label="Enviar consulta"
                  className="min-w-[42px] min-h-[42px] px-3 rounded-xl bg-[#C8102E] text-white font-bold flex items-center justify-center hover:bg-[#A30E26] disabled:opacity-50 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <SstAiSettingsModal />
    </>
  );
};
