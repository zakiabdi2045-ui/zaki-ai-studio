import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  History,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AiActionCommand,
  ChatMessage,
  ChatSession,
  StudioProject,
  ZAKI_MODELS,
  ZakiModelId,
} from '../types/studio';
import { uid } from '../utils/studioLogic';

interface AiChatPanelProps {
  project: StudioProject;
  sessions: ChatSession[];
  activeSessionId: string;
  onSessionsChange: (sessions: ChatSession[], activeId: string) => void;
  onExecuteAction: (
    action: AiActionCommand,
    attachmentFile: File | null,
  ) => Promise<{ note?: string; audioUrl?: string; imageUrl?: string }>;
  onAddImageToTimeline?: (url: string, name: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
  onClose?: () => void;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export const AiChatPanel: React.FC<AiChatPanelProps> = ({
  project,
  sessions,
  activeSessionId,
  onSessionsChange,
  onExecuteAction,
  onAddImageToTimeline,
  onNotify,
  onClose,
}) => {
  const activeSession =
    sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;
  const modelId: ZakiModelId = activeSession?.modelId || 'zaki-studio';
  const messages = activeSession?.messages || [];

  const [input, setInput] = useState('');
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [listening, setListening] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const ensureSession = (targetModel: ZakiModelId = modelId): ChatSession => {
    if (activeSession) return activeSession;
    const fresh: ChatSession = {
      id: uid('chat'),
      title: 'New Studio Session',
      modelId: targetModel,
      messages: [],
      updatedAt: new Date().toISOString(),
    };
    return fresh;
  };

  const handleModelChange = (nextModel: ZakiModelId) => {
    const base = ensureSession(nextModel);
    const updated = { ...base, modelId: nextModel, updatedAt: new Date().toISOString() };
    const exists = sessions.some((s) => s.id === updated.id);
    const nextList = exists
      ? sessions.map((s) => (s.id === updated.id ? updated : s))
      : [updated, ...sessions];
    onSessionsChange(nextList, updated.id);
  };

  const handleNewChat = () => {
    const fresh: ChatSession = {
      id: uid('chat'),
      title: 'New Studio Session',
      modelId,
      messages: [],
      updatedAt: new Date().toISOString(),
    };
    onSessionsChange([fresh, ...sessions], fresh.id);
    setShowHistory(false);
  };

  const handleDeleteSession = (id: string) => {
    const filtered = sessions.filter((s) => s.id !== id);
    if (filtered.length === 0) {
      const fresh: ChatSession = {
        id: uid('chat'),
        title: 'New Studio Session',
        modelId,
        messages: [],
        updatedAt: new Date().toISOString(),
      };
      onSessionsChange([fresh], fresh.id);
    } else {
      onSessionsChange(filtered, id === activeSessionId ? filtered[0].id : activeSessionId);
    }
  };

  const toggleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      onNotify('Voice dictation is not supported in this browser.', 'info');
      return;
    }
    const rec = new SpeechCtor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setListening(false);
      onNotify('Microphone dictation stopped or permission denied.', 'info');
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text && !attachedFile) return;
    if (sending) return;

    const currentFile = attachedFile;
    const baseSession = ensureSession();
    const userMsg: ChatMessage = {
      id: uid('msg'),
      role: 'user',
      text: text || `Analyze attached file: ${currentFile?.name}`,
      attachmentName: currentFile?.name,
      createdAt: new Date().toISOString(),
    };

    const nextTitle =
      baseSession.messages.length === 0 && text
        ? text.slice(0, 34) + (text.length > 34 ? '…' : '')
        : baseSession.title;

    const withUser: ChatSession = {
      ...baseSession,
      title: nextTitle,
      messages: [...baseSession.messages, userMsg],
      updatedAt: new Date().toISOString(),
    };
    const listWithUser = sessions.some((s) => s.id === withUser.id)
      ? sessions.map((s) => (s.id === withUser.id ? withUser : s))
      : [withUser, ...sessions];
    onSessionsChange(listWithUser, withUser.id);
    setInput('');
    setAttachedFile(null);
    setSending(true);

    try {
      const fd = new FormData();
      fd.append('modelId', modelId);
      fd.append('message', text);
      fd.append(
        'history',
        JSON.stringify(
          withUser.messages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        ),
      );
      fd.append(
        'projectContext',
        JSON.stringify({
          projectName: project.name,
          videoClipsCount: project.videoClips.length,
          videoClipNames: project.videoClips.map((c) => `${c.name} (${c.duration}s)`),
          audioClipsCount: project.audioClips.length,
          subtitlesCount: project.subtitles.length,
          hasSummary: Boolean(project.summary),
          hasScript: Boolean(project.script),
          colorGrade: project.colorGrade,
          mediaLibraryCount: project.mediaLibrary.length,
        }),
      );
      if (currentFile) {
        fd.append('attachment', currentFile);
      }

      const res = await fetch('/api/ai/chat', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI Assistant request failed.');

      let actionNote: string | undefined;
      let audioUrl: string | undefined;
      let imageUrl: string | undefined;

      if (data.action && data.action.type && data.action.type !== 'none') {
        const execResult = await onExecuteAction(data.action, currentFile);
        actionNote = execResult.note;
        audioUrl = execResult.audioUrl;
        imageUrl = execResult.imageUrl;
      }

      const assistantMsg: ChatMessage = {
        id: uid('msg'),
        role: 'assistant',
        text: data.reply || 'Done.',
        modelName: data.modelName || ZAKI_MODELS.find((m) => m.id === modelId)?.name,
        actionExecuted: actionNote,
        audioUrl,
        imageUrl,
        createdAt: new Date().toISOString(),
      };

      const finalSession: ChatSession = {
        ...withUser,
        messages: [...withUser.messages, assistantMsg],
        updatedAt: new Date().toISOString(),
      };
      onSessionsChange(
        listWithUser.map((s) => (s.id === finalSession.id ? finalSession : s)),
        finalSession.id,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI assistant.';
      onNotify(msg, 'error');
      const errMsg: ChatMessage = {
        id: uid('msg'),
        role: 'assistant',
        text: msg,
        modelName: 'ZAKI AI',
        createdAt: new Date().toISOString(),
      };
      const finalSession: ChatSession = {
        ...withUser,
        messages: [...withUser.messages, errMsg],
        updatedAt: new Date().toISOString(),
      };
      onSessionsChange(
        listWithUser.map((s) => (s.id === finalSession.id ? finalSession : s)),
        finalSession.id,
      );
    } finally {
      setSending(false);
    }
  };

  const quickPrompts = [
    'Soo koob filimkan 9 daqiiqo',
    'Generate Somali voice-over intro',
    'Add title "ZAKI STUDIO" with slide up',
    'Switch grade to Cinema Teal / Amber',
  ];

  return (
    <aside
      aria-label="ZAKI AI Assistant"
      className="h-full flex flex-col bg-[#1C1C1E] min-w-0"
    >
      {/* Header with 8-Model Selector */}
      <div className="px-3 py-2.5 border-b border-[#2A2A2E] flex items-center gap-2 shrink-0">
        <div className="flex-1 min-w-0">
          <label htmlFor="zaki-model-select" className="sr-only">
            Select AI Model
          </label>
          <select
            id="zaki-model-select"
            value={modelId}
            onChange={(e) => handleModelChange(e.target.value as ZakiModelId)}
            className="w-full bg-[#262629] border border-[#34343B] rounded-md px-2 py-1.5 text-xs font-medium text-white truncate"
          >
            {ZAKI_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} — {m.role}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          title="Chat history"
          aria-label="Toggle chat history"
          onClick={() => setShowHistory((v) => !v)}
          className={`p-1.5 rounded-md border transition-colors ${
            showHistory
              ? 'bg-[#22C9CE]/15 border-[#22C9CE] text-[#00D4DA]'
              : 'bg-[#262629] border-[#34343B] text-[#9CA3AF] hover:text-white'
          }`}
        >
          <History className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          title="New conversation"
          aria-label="New chat"
          onClick={handleNewChat}
          className="p-1.5 rounded-md bg-[#262629] border border-[#34343B] text-[#9CA3AF] hover:text-white"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        {onClose && (
          <button
            type="button"
            aria-label="Close AI panel"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#9CA3AF] hover:text-white lg:hidden"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* History Drawer */}
      {showHistory ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <div className="flex items-center justify-between pb-1">
            <span className="text-xs font-semibold text-[#D1D5DB]">Conversations</span>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-[11px] text-[#9CA3AF] hover:text-white"
            >
              Back
            </button>
          </div>
          {sessions.length === 0 ? (
            <p className="text-xs text-[#6B7280] py-6 text-center">No saved conversations yet.</p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  s.id === activeSessionId
                    ? 'bg-[#262629] border-[#22C9CE]/60 text-white'
                    : 'bg-[#0A0A0C] border-[#2A2A2E] text-[#D1D5DB] hover:border-[#3F3F46]'
                }`}
                onClick={() => {
                  onSessionsChange(sessions, s.id);
                  setShowHistory(false);
                }}
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate">{s.title}</p>
                  <p className="text-[10px] text-[#6B7280]">
                    {ZAKI_MODELS.find((m) => m.id === s.modelId)?.name} · {s.messages.length} msgs
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Delete conversation"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteSession(s.id);
                  }}
                  className="p-1 text-[#6B7280] hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      ) : (
        <>
          {/* Message Stream */}
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
            {messages.length === 0 ? (
              <div className="py-6 space-y-4">
                <div className="text-center space-y-1.5">
                  <Sparkles className="w-6 h-6 text-[#22C9CE] mx-auto" />
                  <h3 className="text-sm font-semibold text-white">
                    {ZAKI_MODELS.find((m) => m.id === modelId)?.name}
                  </h3>
                  <p className="text-xs text-[#9CA3AF] max-w-[240px] mx-auto leading-relaxed">
                    Command your edit in Somali or English. I can summarize films, write scripts, add titles, grade video, generate Somali voice-overs, and design posters.
                  </p>
                </div>
                <div className="space-y-1.5">
                  {quickPrompts.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => handleSend(q)}
                      className="w-full text-left px-3 py-2 rounded-lg bg-[#171A1F] hover:bg-[#2C2C32] border border-[#262A32] text-xs text-[#D1D5DB] transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  {m.role === 'assistant' && m.modelName && (
                    <span className="text-[10px] font-medium text-[#9CA3AF] mb-1 px-1">
                      {m.modelName}
                    </span>
                  )}
                  <div
                    className={`max-w-[92%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                      m.role === 'user'
                        ? 'bg-[#22C9CE] text-[#0A0A0C] font-medium'
                        : 'bg-[#262629] border border-[#262A32] text-[#E5E7EB]'
                    }`}
                  >
                    {m.attachmentName && (
                      <div className="mb-1 text-[10px] font-mono opacity-80 flex items-center gap-1">
                        <Paperclip className="w-3 h-3" />
                        {m.attachmentName}
                      </div>
                    )}
                    {m.text}
                    {m.actionExecuted && (
                      <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center gap-1.5 text-[11px] text-emerald-300">
                        <Check className="w-3 h-3 shrink-0" />
                        <span>{m.actionExecuted}</span>
                      </div>
                    )}
                    {m.audioUrl && (
                      <audio controls src={m.audioUrl} className="w-full mt-2 h-8" />
                    )}
                    {m.imageUrl && (
                      <div className="mt-2 space-y-1.5">
                        <img
                          src={m.imageUrl}
                          alt="Generated studio design"
                          className="w-full rounded-lg border border-[#34343B]"
                        />
                        <div className="flex gap-1.5">
                          <a
                            href={m.imageUrl}
                            download="zaki_design.png"
                            className="flex-1 flex items-center justify-center gap-1 py-1 rounded bg-[#141416] border border-[#34343B] text-[10px] text-white"
                          >
                            <Download className="w-3 h-3" />
                            Save
                          </a>
                          {onAddImageToTimeline && (
                            <button
                              type="button"
                              onClick={() => onAddImageToTimeline(m.imageUrl!, 'AI Design')}
                              className="flex-1 py-1 rounded bg-[#22C9CE] text-[#0A0A0C] font-semibold text-[10px]"
                            >
                              + Timeline
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            {sending && (
              <div className="flex items-center gap-2 text-xs text-[#9CA3AF] px-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#22C9CE]" />
                <span>Working on your request…</span>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <div className="p-2.5 border-t border-[#2A2A2E] bg-[#141416] space-y-2 shrink-0">
            {attachedFile && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#262629] border border-[#34343B] text-[11px] text-[#E5E7EB]">
                <span className="truncate">{attachedFile.name}</span>
                <button
                  type="button"
                  aria-label="Remove attachment"
                  onClick={() => setAttachedFile(null)}
                  className="text-[#9CA3AF] hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="video/*,audio/*,image/*,.srt,.vtt,.txt"
              className="hidden"
              onChange={(e) => setAttachedFile(e.target.files?.[0] || null)}
            />

            <div className="flex items-end gap-1.5">
              <button
                type="button"
                title="Attach file"
                aria-label="Attach file"
                onClick={() => fileRef.current?.click()}
                className="p-2 rounded-lg bg-[#262629] hover:bg-[#23272F] text-[#9CA3AF] hover:text-white shrink-0"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Voice dictation"
                aria-label="Voice input"
                onClick={toggleVoiceInput}
                className={`p-2 rounded-lg shrink-0 transition-colors ${
                  listening
                    ? 'bg-red-600 text-white'
                    : 'bg-[#262629] hover:bg-[#23272F] text-[#9CA3AF] hover:text-white'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Ask or command…"
                className="flex-1 min-w-0 bg-[#262629] border border-[#34343B] focus:border-[#22C9CE] rounded-lg px-2.5 py-2 text-xs text-white placeholder-[#6B7280] resize-none max-h-24 leading-5"
              />
              <button
                type="button"
                disabled={sending || (!input.trim() && !attachedFile)}
                aria-label="Send message"
                onClick={() => handleSend()}
                className="p-2 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] disabled:opacity-40 text-[#0A0A0C] shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </aside>
  );
};
