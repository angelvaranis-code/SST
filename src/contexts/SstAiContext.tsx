import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AiActionRef,
  AiChatMessage,
  Delivery,
  hasUserPermission,
  PendingTaskDraft,
  SstAiMicStatus,
  SstAiVoiceSettings,
  ToastVariant,
  UserAccount,
  ViewId,
} from '../types';
import {
  ClientAiConfigView,
  fetchAiConfigClient,
  sendAiChatClient,
} from '../services/authClient';
import { createPendingTaskWithReminders } from '../services/inventoryService';

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: BrowserSpeechRecognitionResult;
  };
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  error: string;
  message?: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  onresult: ((this: BrowserSpeechRecognition, ev: BrowserSpeechRecognitionEvent) => unknown) | null;
  onerror: ((this: BrowserSpeechRecognition, ev: BrowserSpeechRecognitionErrorEvent) => unknown) | null;
  onend: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

const VOICE_SETTINGS_STORAGE_KEY = 'sst_ai_voice_settings_v1';

const DEFAULT_VOICE_SETTINGS: SstAiVoiceSettings = {
  micEnabled: false,
  ttsEnabled: true,
  speechVolume: 0.92,
  speechRate: 1.02,
  voiceURI: '',
  language: 'es-BO',
  wakeWordEnabled: true,
  realtimeTranscript: true,
  listeningMode: 'WAKE_WORD',
  backgroundAlertsPush: true,
};

function loadSavedVoiceSettings(): SstAiVoiceSettings {
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_VOICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SstAiVoiceSettings>;
    return {
      ...DEFAULT_VOICE_SETTINGS,
      ...parsed,
      speechVolume:
        typeof parsed.speechVolume === 'number'
          ? Math.max(0, Math.min(1, parsed.speechVolume))
          : DEFAULT_VOICE_SETTINGS.speechVolume,
      speechRate:
        typeof parsed.speechRate === 'number'
          ? Math.max(0.7, Math.min(1.4, parsed.speechRate))
          : DEFAULT_VOICE_SETTINGS.speechRate,
    };
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

function getSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/[*_`#>]/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeWakeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,!?¿¡;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractWakeCommand(transcript: string): { matched: boolean; command: string } {
  const norm = normalizeWakeText(transcript);
  const patterns = [
    /(?:^|\s)(?:hola|oye|hey)\s+(?:sst|s s t|ese ese te|ss t)(?:\s+(.*))?$/i,
    /(?:^|\s)(?:hola|oye)\s+asistente\s+sst(?:\s+(.*))?$/i,
  ];
  for (const rx of patterns) {
    const m = norm.match(rx);
    if (m) {
      return { matched: true, command: (m[1] || '').trim() };
    }
  }
  return { matched: false, command: '' };
}

export interface SstAiContextValue {
  user: UserAccount;
  aiConfig: ClientAiConfigView | null;
  messages: AiChatMessage[];
  sending: boolean;
  savingDraftId: string | null;
  widgetOpen: boolean;
  setWidgetOpen: (open: boolean) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  voiceSettings: SstAiVoiceSettings;
  updateVoiceSettings: (patch: Partial<SstAiVoiceSettings>) => void;
  micStatus: SstAiMicStatus;
  speechSupported: boolean;
  ttsSupported: boolean;
  liveTranscript: string;
  voiceError: string | null;
  availableVoices: SpeechSynthesisVoice[];
  isListeningActive: boolean;
  sendQuery: (promptText: string, options?: { fromVoice?: boolean }) => Promise<void>;
  confirmDraft: (msgId: string, draft: PendingTaskDraft) => Promise<void>;
  cancelDraft: (msgId: string) => void;
  clearConversation: () => void;
  handleActionClick: (act: AiActionRef) => void;
  startListening: (forceCommandCapture?: boolean) => Promise<void>;
  stopListening: () => void;
  toggleMicrophoneAction: () => Promise<void>;
  speakText: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  testMicAndConnection: () => Promise<{ micOk: boolean; aiOk: boolean; detail: string }>;
  refreshAiConfig: () => Promise<void>;
}

const SstAiContext = createContext<SstAiContextValue | null>(null);

interface SstAiProviderProps {
  user: UserAccount;
  deliveries: Delivery[];
  onNavigateToProduct: (productId: string) => void;
  onNavigateToWorker: (workerId: string) => void;
  onOpenDeliveryPdf: (delivery: Delivery) => void;
  onNavigateToPending: (draft?: PendingTaskDraft) => void;
  onNavigateView: (view: ViewId) => void;
  onNotify: (title: string, description: string, variant?: ToastVariant) => void;
  children: React.ReactNode;
}

const WELCOME_MSG: AiChatMessage = {
  id: 'welcome',
  role: 'assistant',
  text: 'Hola, soy SST AI, el asistente inteligente de MOVELPRO. Puedo consultar en tiempo real el stock, SKUs, dotaciones, expedientes del personal, última entrega, reportes, pendientes y preparar recordatorios por texto o voz ("Hola SST").',
  timestampIso: new Date().toISOString(),
};

export const SstAiProvider: React.FC<SstAiProviderProps> = ({
  user,
  deliveries,
  onNavigateToProduct,
  onNavigateToWorker,
  onOpenDeliveryPdf,
  onNavigateToPending,
  onNavigateView,
  onNotify,
  children,
}) => {
  const [aiConfig, setAiConfig] = useState<ClientAiConfigView | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([WELCOME_MSG]);
  const [sending, setSending] = useState(false);
  const [savingDraftId, setSavingDraftId] = useState<string | null>(null);
  const [widgetOpen, setWidgetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [voiceSettings, setVoiceSettings] = useState<SstAiVoiceSettings>(() =>
    loadSavedVoiceSettings(),
  );
  const [micStatus, setMicStatus] = useState<SstAiMicStatus>('INACTIVO');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const ttsSupported = useMemo(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window,
    [],
  );

  const messagesRef = useRef<AiChatMessage[]>(messages);
  const sendingRef = useRef(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const captureModeRef = useRef<'WAKE' | 'COMMAND'>('WAKE');
  const commandTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceSettingsRef = useRef(voiceSettings);
  const isSpeakingRef = useRef(false);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    voiceSettingsRef.current = voiceSettings;
    try {
      localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(voiceSettings));
    } catch {
      // Ignore storage quota errors
    }
  }, [voiceSettings]);

  const refreshAiConfig = useCallback(async () => {
    if (!hasUserPermission(user, 'aiAssistant')) return;
    try {
      const cfg = await fetchAiConfigClient();
      setAiConfig(cfg);
    } catch {
      // Ignore transient refresh failure
    }
  }, [user]);

  useEffect(() => {
    refreshAiConfig().catch(() => undefined);
  }, [refreshAiConfig, user.uid]);

  // Reset conversation strictly when authenticated account switches
  useEffect(() => {
    setMessages([{ ...WELCOME_MSG, timestampIso: new Date().toISOString() }]);
    setWidgetOpen(false);
  }, [user.uid]);

  // Load browser TTS Spanish voices
  useEffect(() => {
    if (!ttsSupported) return;
    const syncVoices = () => {
      const list = window.speechSynthesis.getVoices() || [];
      const spanish = list.filter((v) => v.lang.toLowerCase().startsWith('es'));
      setAvailableVoices(spanish.length > 0 ? spanish : list);
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, [ttsSupported]);

  const clearCommandTimer = useCallback(() => {
    if (commandTimeoutRef.current) {
      clearTimeout(commandTimeoutRef.current);
      commandTimeoutRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    isSpeakingRef.current = false;
  }, [ttsSupported]);

  const stopRecognitionEngine = useCallback(() => {
    shouldKeepListeningRef.current = false;
    clearCommandTimer();
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // ignore
      }
    }
    setLiveTranscript('');
  }, [clearCommandTimer]);

  useEffect(() => {
    return () => {
      stopRecognitionEngine();
      stopSpeaking();
    };
  }, [stopRecognitionEngine, stopSpeaking]);

  const updateVoiceSettings = useCallback((patch: Partial<SstAiVoiceSettings>) => {
    setVoiceSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const speakText = useCallback(
    async (rawText: string) => {
      const vs = voiceSettingsRef.current;
      if (!vs.ttsEnabled || !ttsSupported || !rawText.trim()) return;
      const clean = stripMarkdownForSpeech(rawText).slice(0, 650);
      if (!clean) return;

      stopSpeaking();
      const wasListening = shouldKeepListeningRef.current;
      if (wasListening && recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // pause recognition while TTS speaks to prevent echo
        }
      }

      isSpeakingRef.current = true;
      setMicStatus('HABLANDO');

      await new Promise<void>((resolve) => {
        try {
          const utterance = new SpeechSynthesisUtterance(clean);
          utterance.lang = vs.language || 'es-BO';
          utterance.volume = vs.speechVolume;
          utterance.rate = vs.speechRate;

          const voices = window.speechSynthesis.getVoices() || [];
          const selected =
            voices.find((v) => v.voiceURI === vs.voiceURI) ||
            voices.find((v) => v.lang.toLowerCase() === vs.language.toLowerCase()) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('es'));
          if (selected) utterance.voice = selected;

          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            isSpeakingRef.current = false;
            resolve();
          };

          utterance.onend = finish;
          utterance.onerror = finish;
          setTimeout(finish, 18000);
          window.speechSynthesis.speak(utterance);
        } catch {
          isSpeakingRef.current = false;
          resolve();
        }
      });

      if (!shouldKeepListeningRef.current) {
        setMicStatus('INACTIVO');
      }
    },
    [stopSpeaking, ttsSupported],
  );

  const sendQuery = useCallback(
    async (promptText: string, options?: { fromVoice?: boolean }) => {
      const clean = promptText.trim();
      if (!clean || sendingRef.current) return;

      const userMsg: AiChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: clean,
        timestampIso: new Date().toISOString(),
      };

      const nextHistory = messagesRef.current
        .filter((m) => m.id !== 'welcome')
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text }));

      setMessages((prev) => [...prev, userMsg]);
      sendingRef.current = true;
      setSending(true);
      if (options?.fromVoice) {
        setMicStatus('PROCESANDO');
      }

      try {
        const res = await sendAiChatClient({ message: clean, history: nextHistory });
        const assistantMsg: AiChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.replyText,
          timestampIso: new Date().toISOString(),
          toolsUsed: res.toolsUsed,
          actions: res.actions,
          pendingDraft: res.pendingDraft || null,
          draftStatus: res.pendingDraft ? 'PENDING_CONFIRMATION' : undefined,
          fallbackUsed: res.fallbackUsed,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        refreshAiConfig().catch(() => undefined);

        if (options?.fromVoice && voiceSettingsRef.current.ttsEnabled) {
          await speakText(res.replyText);
        }
      } catch (err) {
        const errMsg =
          err instanceof Error
            ? err.message
            : 'No pude verificar el inventario actual. Intenta nuevamente';
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            text: errMsg,
            timestampIso: new Date().toISOString(),
            fallbackUsed: true,
          },
        ]);
        if (options?.fromVoice && voiceSettingsRef.current.ttsEnabled) {
          await speakText(errMsg);
        }
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [refreshAiConfig, speakText],
  );

  const launchRecognitionLoop = useCallback(
    function spinUp() {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setMicStatus('NO_COMPATIBLE');
        setVoiceError('Tu navegador no admite reconocimiento de voz Web Speech.');
        shouldKeepListeningRef.current = false;
        return;
      }
      if (!shouldKeepListeningRef.current || isSpeakingRef.current) return;

      const rec = new Ctor();
      rec.lang = voiceSettingsRef.current.language || 'es-BO';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;

      rec.onstart = () => {
        setVoiceError(null);
        setMicStatus(
          captureModeRef.current === 'COMMAND' ? 'ESCUCHANDO_COMANDO' : 'ESCUCHANDO_WAKE',
        );
      };

      rec.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalChunk += ` ${text}`;
          } else {
            interim += ` ${text}`;
          }
        }

        const displayTranscript = (finalChunk || interim).trim();
        if (voiceSettingsRef.current.realtimeTranscript && displayTranscript) {
          setLiveTranscript(displayTranscript);
        }

        const vs = voiceSettingsRef.current;

        if (captureModeRef.current === 'WAKE') {
          const candidate = displayTranscript;
          if (!candidate) return;
          const wake = extractWakeCommand(candidate);
          if (!wake.matched) return;

          if (wake.command && wake.command.length >= 3 && finalChunk.trim()) {
            // Wake phrase + full command spoken together
            clearCommandTimer();
            setLiveTranscript(wake.command);
            try {
              rec.stop();
            } catch {
              // ignore
            }
            setWidgetOpen(true);
            sendQuery(wake.command, { fromVoice: true }).finally(() => {
              setLiveTranscript('');
              captureModeRef.current = vs.listeningMode === 'WAKE_WORD' ? 'WAKE' : 'COMMAND';
              if (vs.listeningMode === 'PUSH_TO_TALK') {
                shouldKeepListeningRef.current = false;
                setMicStatus('INACTIVO');
              } else if (shouldKeepListeningRef.current) {
                setTimeout(() => spinUp(), 350);
              }
            });
            return;
          }

          if (finalChunk.trim() || wake.matched) {
            // Heard wake word ("Hola SST" / "Oye SST") -> acknowledge "Te escucho" and switch to COMMAND
            captureModeRef.current = 'COMMAND';
            setLiveTranscript('');
            setWidgetOpen(true);
            try {
              rec.stop();
            } catch {
              // pause while ack plays
            }

            const startCommandWindow = async () => {
              if (vs.ttsEnabled) {
                await speakText('Te escucho');
              }
              if (!shouldKeepListeningRef.current) return;
              clearCommandTimer();
              commandTimeoutRef.current = setTimeout(() => {
                if (captureModeRef.current === 'COMMAND') {
                  captureModeRef.current = 'WAKE';
                  setLiveTranscript('');
                  if (shouldKeepListeningRef.current) {
                    setMicStatus('ESCUCHANDO_WAKE');
                  }
                }
              }, 11_000);
              spinUp();
            };

            startCommandWindow().catch(() => undefined);
          }
          return;
        }

        // captureModeRef.current === 'COMMAND'
        if (finalChunk.trim()) {
          const cleanCommand = finalChunk.trim();
          const nestedWake = extractWakeCommand(cleanCommand);
          const finalQuery =
            nestedWake.matched && nestedWake.command ? nestedWake.command : cleanCommand;

          if (!finalQuery || (nestedWake.matched && !nestedWake.command)) {
            return;
          }

          clearCommandTimer();
          setLiveTranscript(finalQuery);
          try {
            rec.stop();
          } catch {
            // pause while processing
          }

          sendQuery(finalQuery, { fromVoice: true }).finally(() => {
            setLiveTranscript('');
            if (vs.listeningMode === 'WAKE_WORD' && vs.wakeWordEnabled) {
              captureModeRef.current = 'WAKE';
              if (shouldKeepListeningRef.current) {
                setTimeout(() => spinUp(), 350);
              } else {
                setMicStatus('INACTIVO');
              }
            } else {
              shouldKeepListeningRef.current = false;
              setMicStatus('INACTIVO');
              updateVoiceSettings({ micEnabled: false });
            }
          });
        }
      };

      rec.onerror = (event) => {
        const errCode = event.error;
        if (errCode === 'aborted' || errCode === 'no-speech') return;
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          shouldKeepListeningRef.current = false;
          updateVoiceSettings({ micEnabled: false });
          setMicStatus('SIN_PERMISO');
          setVoiceError('Permiso de micrófono denegado. Autoriza el micrófono en tu navegador.');
          return;
        }
        if (errCode === 'audio-capture') {
          shouldKeepListeningRef.current = false;
          updateVoiceSettings({ micEnabled: false });
          setMicStatus('ERROR_CONEXION');
          setVoiceError('No se detectó ningún micrófono disponible en este dispositivo.');
          return;
        }
        if (errCode === 'network') {
          setMicStatus('ERROR_CONEXION');
          setVoiceError('Error de red en el reconocimiento de voz. Puedes escribir tu consulta.');
        }
      };

      rec.onend = () => {
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
        }
        if (shouldKeepListeningRef.current && !isSpeakingRef.current && !sendingRef.current) {
          setTimeout(() => {
            if (shouldKeepListeningRef.current && !isSpeakingRef.current && !sendingRef.current) {
              spinUp();
            }
          }, 300);
        } else if (!shouldKeepListeningRef.current && !isSpeakingRef.current) {
          setMicStatus('INACTIVO');
        }
      };

      try {
        rec.start();
      } catch {
        setMicStatus('ERROR_CONEXION');
      }
    },
    [clearCommandTimer, sendQuery, speakText, updateVoiceSettings],
  );

  const stopListening = useCallback(() => {
    stopRecognitionEngine();
    stopSpeaking();
    updateVoiceSettings({ micEnabled: false });
    setMicStatus('INACTIVO');
    setVoiceError(null);
    try {
      const bridge = (window as unknown as {
        SstAndroidBridge?: { stopWakeWordService?: () => void };
      }).SstAndroidBridge;
      bridge?.stopWakeWordService?.();
    } catch {
      // ignore if browser
    }
  }, [stopRecognitionEngine, stopSpeaking, updateVoiceSettings]);

  const startListening = useCallback(
    async (forceCommandCapture = false) => {
      if (!speechSupported) {
        setMicStatus('NO_COMPATIBLE');
        setVoiceError('Este navegador no soporta reconocimiento de voz Web Speech.');
        onNotify(
          'Voz no compatible',
          'Este navegador no admite Web Speech API. Puedes usar el chat de texto normalmente.',
          'warning',
        );
        return;
      }

      setVoiceError(null);

      // Explicitly request permission cleanly via MediaDevices if available so user sees clear browser prompt
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          setMicStatus('SIN_PERMISO');
          setVoiceError('Permiso de micrófono denegado o dispositivo de audio no disponible.');
          updateVoiceSettings({ micEnabled: false });
          return;
        }
      }

      stopRecognitionEngine();
      const vs = voiceSettingsRef.current;
      const useWake = !forceCommandCapture && vs.listeningMode === 'WAKE_WORD' && vs.wakeWordEnabled;
      captureModeRef.current = useWake ? 'WAKE' : 'COMMAND';
      shouldKeepListeningRef.current = true;
      updateVoiceSettings({ micEnabled: true });

      if (captureModeRef.current === 'COMMAND' && vs.ttsEnabled) {
        await speakText('Te escucho');
      }

      launchRecognitionLoop();

      try {
        const bridge = (window as unknown as {
          SstAndroidBridge?: { startWakeWordService?: () => void };
        }).SstAndroidBridge;
        if (useWake) bridge?.startWakeWordService?.();
      } catch {
        // ignore if browser
      }
    },
    [
      launchRecognitionLoop,
      onNotify,
      speakText,
      speechSupported,
      stopRecognitionEngine,
      updateVoiceSettings,
    ],
  );

  const toggleMicrophoneAction = useCallback(async () => {
    if (shouldKeepListeningRef.current) {
      stopListening();
      return;
    }
    const forceDirectCommand = voiceSettingsRef.current.listeningMode === 'PUSH_TO_TALK';
    await startListening(forceDirectCommand);
  }, [startListening, stopListening]);

  // Optional native Android WebView bridge listener
  useEffect(() => {
    const win = window as unknown as {
      onSstAndroidVoiceCommand?: (transcript: string) => void;
    };
    win.onSstAndroidVoiceCommand = (transcript: string) => {
      if (!transcript || !transcript.trim()) return;
      setWidgetOpen(true);
      sendQuery(transcript.trim(), { fromVoice: true }).catch(() => undefined);
    };
    return () => {
      delete win.onSstAndroidVoiceCommand;
    };
  }, [sendQuery]);

  const testMicAndConnection = useCallback(async (): Promise<{
    micOk: boolean;
    aiOk: boolean;
    detail: string;
  }> => {
    let micOk = false;
    let aiOk = false;
    const notes: string[] = [];

    if (!speechSupported) {
      notes.push('Reconocimiento Web Speech no disponible en este navegador.');
    } else if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        micOk = true;
        notes.push('Micrófono autorizado y operativo.');
      } catch {
        setMicStatus('SIN_PERMISO');
        notes.push('Sin permiso de micrófono en el navegador.');
      }
    } else {
      micOk = true;
      notes.push('Motor Web Speech disponible.');
    }

    try {
      const cfg = await fetchAiConfigClient();
      setAiConfig(cfg);
      aiOk = cfg.enabled && cfg.geminiConfigured;
      notes.push(
        cfg.enabled
          ? cfg.geminiConfigured
            ? 'Conexión con SST AI verificada.'
            : 'SST AI activo, falta configurar GEMINI_API_KEY en el servidor.'
          : 'SST AI deshabilitado por el administrador.',
      );
    } catch {
      notes.push('No se pudo contactar al servicio SST AI.');
    }

    return { micOk, aiOk, detail: notes.join(' ') };
  }, [speechSupported]);

  const confirmDraft = useCallback(
    async (msgId: string, draft: PendingTaskDraft) => {
      setSavingDraftId(msgId);
      try {
        await createPendingTaskWithReminders(
          {
            title: draft.title,
            description: draft.description,
            taskType: draft.taskType,
            responsibleUid: user.uid,
            responsibleName: user.displayName,
            area: draft.area,
            scheduledDate: draft.scheduledDate,
            scheduledTime: draft.scheduledTime,
            priority: draft.priority,
            status: 'PENDIENTE',
            productId: draft.productId,
            productName: draft.productName,
            productCode: draft.productCode,
            workerId: draft.workerId,
            workerName: draft.workerName,
            pendingQuantity: draft.pendingQuantity,
            observations: draft.observations,
            reminderOffsets: draft.reminderOffsets,
          },
          user,
        );
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, draftStatus: 'CONFIRMED' } : m)),
        );
        onNotify(
          'Pendiente guardado',
          `Se programó "${draft.title}" con ${draft.reminderOffsets.length} recordatorio(s) automático(s).`,
          'success',
        );
      } catch (err) {
        onNotify(
          'No se pudo guardar el pendiente',
          err instanceof Error ? err.message : 'Intenta desde el módulo Pendientes.',
          'error',
        );
      } finally {
        setSavingDraftId(null);
      }
    },
    [onNotify, user],
  );

  const cancelDraft = useCallback((msgId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, draftStatus: 'CANCELLED' } : m)),
    );
  }, []);

  const clearConversation = useCallback(() => {
    setMessages((prev) => prev.slice(0, 1));
  }, []);

  const handleActionClick = useCallback(
    (act: AiActionRef) => {
      const closeDrawerOnMobile = () => {
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setWidgetOpen(false);
        }
      };

      if (act.kind === 'PRODUCT' && act.targetId) {
        closeDrawerOnMobile();
        onNavigateToProduct(act.targetId);
      } else if (act.kind === 'WORKER' && act.targetId) {
        closeDrawerOnMobile();
        onNavigateToWorker(act.targetId);
      } else if (act.kind === 'DELIVERY_PDF' && act.targetId) {
        const found = deliveries.find((d) => d.id === act.targetId);
        if (found) {
          onOpenDeliveryPdf(found);
        } else {
          closeDrawerOnMobile();
          onNavigateView('history');
        }
      } else if (act.kind === 'PENDING_TASK') {
        closeDrawerOnMobile();
        onNavigateView('pending');
      } else if (act.kind === 'REPORTS') {
        closeDrawerOnMobile();
        onNavigateView('reports');
      } else {
        closeDrawerOnMobile();
        onNavigateView('inventory');
      }
    },
    [deliveries, onNavigateToProduct, onNavigateToWorker, onNavigateView, onOpenDeliveryPdf],
  );

  const isListeningActive =
    micStatus === 'ESCUCHANDO_WAKE' ||
    micStatus === 'ESCUCHANDO_COMANDO' ||
    micStatus === 'PROCESANDO' ||
    micStatus === 'HABLANDO';

  const value: SstAiContextValue = {
    user,
    aiConfig,
    messages,
    sending,
    savingDraftId,
    widgetOpen,
    setWidgetOpen,
    settingsOpen,
    setSettingsOpen,
    voiceSettings,
    updateVoiceSettings,
    micStatus,
    speechSupported,
    ttsSupported,
    liveTranscript,
    voiceError,
    availableVoices,
    isListeningActive,
    sendQuery,
    confirmDraft,
    cancelDraft,
    clearConversation,
    handleActionClick,
    startListening,
    stopListening,
    toggleMicrophoneAction,
    speakText,
    stopSpeaking,
    testMicAndConnection,
    refreshAiConfig,
  };

  return <SstAiContext.Provider value={value}>{children}</SstAiContext.Provider>;
};

export function useSstAi(): SstAiContextValue {
  const ctx = useContext(SstAiContext);
  if (!ctx) {
    throw new Error('useSstAi debe utilizarse dentro de SstAiProvider');
  }
  return ctx;
}
