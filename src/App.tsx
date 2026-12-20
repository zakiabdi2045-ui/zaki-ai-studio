import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FolderOpen,
  Keyboard,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Save,
  Scissors,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  AiActionCommand,
  ChatSession,
  ColorGradePreset,
  ExportHistoryItem,
  GeneratedDesign,
  MediaAsset,
  ScriptData,
  StudioProject,
  SubtitleCue,
  TextAnimation,
  TimelineClip,
} from './types/studio';
import { createInitialDemoProject } from './utils/demoData';
import {
  getMediaBlob,
  loadActiveProjectId,
  loadChatSessions,
  loadProjectsFromStorage,
  saveActiveProjectId,
  saveChatSessions,
  saveMediaBlob,
  saveProjectsToStorage,
} from './utils/storage';
import {
  buildSubtitleCuesFromScript,
  clampSummaryDuration,
  generateWaveformPeaks,
  getTimelineDuration,
  pushHistory,
  redoState,
  reflowVideoTimeline,
  splitVideoClipAt,
  uid,
  undoState,
  UndoRedoStack,
} from './utils/studioLogic';
import { StudioPreview } from './components/StudioPreview';
import { StudioTimeline } from './components/StudioTimeline';
import { CapCutLeftBrowser, CapCutAiSubTab, CapCutTopTab } from './components/CapCutLeftBrowser';
import { CapCutInspector, InspectorTab, VideoSubTab } from './components/CapCutInspector';
import { extractKeyframesFromVideo } from './components/FilmSummarizer';
import { ExportCenter } from './components/ExportCenter';

interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'error' | 'success';
}

function formatSavedTime(iso: string): string {
  try {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  } catch {
    return '00:00:00';
  }
}

function probeMediaDuration(url: string, kind: 'video' | 'audio' | 'image'): Promise<number> {
  if (kind === 'image') return Promise.resolve(5);
  return new Promise((resolve) => {
    const el = document.createElement(kind === 'video' ? 'video' : 'audio');
    el.preload = 'metadata';
    el.src = url;
    const done = (val: number) => resolve(Number.isFinite(val) && val > 0 ? Number(val.toFixed(2)) : 6);
    el.onloadedmetadata = () => done(el.duration);
    el.onerror = () => done(6);
    setTimeout(() => done(6), 2500);
  });
}

export default function App() {
  const initialProjects = useMemo(() => {
    const loaded = loadProjectsFromStorage();
    return loaded && loaded.length > 0 ? loaded : [createInitialDemoProject()];
  }, []);

  const [projects, setProjects] = useState<StudioProject[]>(initialProjects);
  const [activeId, setActiveId] = useState<string>(() => {
    const saved = loadActiveProjectId();
    return saved && initialProjects.some((p) => p.id === saved) ? saved : initialProjects[0].id;
  });

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeId) || projects[0],
    [projects, activeId],
  );

  // Undo / Redo history scoped to active project mutations
  const [historyStack, setHistoryStack] = useState<UndoRedoStack<StudioProject>>({
    past: [],
    present: activeProject,
    future: [],
  });

  // Reset history stack when switching projects
  useEffect(() => {
    setHistoryStack({ past: [], present: activeProject, future: [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const [leftTopTab, setLeftTopTab] = useState<CapCutTopTab>('media');
  const [aiSubTab, setAiSubTab] = useState<CapCutAiSubTab>('summarize');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('video');
  const [videoSubTab, setVideoSubTab] = useState<VideoSubTab>('relight');
  const [showLeft, setShowLeft] = useState(true);
  const [leftExpanded, setLeftExpanded] = useState(false);
  const [showRight, setShowRight] = useState(true);
  const [showTimeline, setShowTimeline] = useState(true);
  const [leftWidth, setLeftWidth] = useState(332);
  const [rightWidth, setRightWidth] = useState(332);
  const [timelineHeight, setTimelineHeight] = useState(220);
  const [exportOpen, setExportOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shortcutOpen, setShortcutOpen] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'left' | 'right'>('none');

  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [voiceSeedText, setVoiceSeedText] = useState('');
  const [voiceSeedLang, setVoiceSeedLang] = useState<'en' | 'so'>('so');
  const [exportHistory, setExportHistory] = useState<ExportHistoryItem[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [chatSessions, setChatSessions] = useState<ChatSession[]>(() => loadChatSessions());
  const [activeChatId, setActiveChatId] = useState<string>(() => chatSessions[0]?.id || '');

  const hiddenUploadRef = useRef<HTMLInputElement>(null);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const notify = useCallback((text: string, tone: 'info' | 'error' | 'success' = 'info') => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Save projects + active ID + chat history
  useEffect(() => {
    saveProjectsToStorage(projects);
  }, [projects]);

  useEffect(() => {
    saveActiveProjectId(activeId);
  }, [activeId]);

  useEffect(() => {
    saveChatSessions(chatSessions);
  }, [chatSessions]);

  // Rehydrate IndexedDB media blobs on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const updates = await Promise.all(
        projects.map(async (proj) => {
          const mediaLibrary = await Promise.all(
            proj.mediaLibrary.map(async (a) => {
              if (!a.src && a.blobKey) {
                const blob = await getMediaBlob(a.blobKey);
                if (blob) return { ...a, src: URL.createObjectURL(blob) };
              }
              return a;
            }),
          );
          const videoClips = await Promise.all(
            proj.videoClips.map(async (c) => {
              if (!c.src) {
                const matching = mediaLibrary.find((a) => a.id === c.assetId);
                if (matching?.src) return { ...c, src: matching.src };
              }
              return c;
            }),
          );
          const audioClips = await Promise.all(
            proj.audioClips.map(async (ac) => {
              if (!ac.src && ac.blobKey) {
                const blob = await getMediaBlob(ac.blobKey);
                if (blob) return { ...ac, src: URL.createObjectURL(blob) };
              }
              return ac;
            }),
          );
          const generatedDesigns = await Promise.all(
            (proj.generatedDesigns || []).map(async (d) => {
              if (!d.src && d.blobKey) {
                const blob = await getMediaBlob(d.blobKey);
                if (blob) return { ...d, src: URL.createObjectURL(blob) };
              }
              return d;
            }),
          );
          return { ...proj, mediaLibrary, videoClips, audioClips, generatedDesigns };
        }),
      );
      if (!cancelled) {
        setProjects(updates);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateActiveProject = useCallback(
    (updater: (prev: StudioProject) => StudioProject, recordUndo = false) => {
      setProjects((prevList) =>
        prevList.map((p) => {
          if (p.id !== activeId) return p;
          const next = { ...updater(p), updatedAt: new Date().toISOString() };
          if (recordUndo) {
            setHistoryStack((hs) => pushHistory(hs, next));
          }
          return next;
        }),
      );
    },
    [activeId],
  );

  const handleUndo = useCallback(() => {
    setHistoryStack((hs) => {
      if (hs.past.length === 0) return hs;
      const next = undoState(hs);
      setProjects((prev) => prev.map((p) => (p.id === activeId ? next.present : p)));
      return next;
    });
  }, [activeId]);

  const handleRedo = useCallback(() => {
    setHistoryStack((hs) => {
      if (hs.future.length === 0) return hs;
      const next = redoState(hs);
      setProjects((prev) => prev.map((p) => (p.id === activeId ? next.present : p)));
      return next;
    });
  }, [activeId]);

  // Keyboard shortcuts: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Space
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isTyping) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.code === 'Space' && !isTyping) {
        e.preventDefault();
        setIsPlaying((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  // Playback RAF clock
  const totalDur = getTimelineDuration(activeProject.videoClips, activeProject.audioClips);
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setPlayhead((prev) => {
        const next = prev + dt;
        if (next >= totalDur) {
          setIsPlaying(false);
          return totalDur;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDur]);

  // Real synced Audio-Video playback engine for all audioClips
  useEffect(() => {
    const map = audioElsRef.current;
    const anySolo = activeProject.audioTracks.some((t) => t.solo);
    const activeIds = new Set<string>();

    for (const ac of activeProject.audioClips) {
      if (!ac.src) continue;
      activeIds.add(ac.id);
      let el = map.get(ac.id);
      if (!el || el.src !== ac.src) {
        if (el) el.pause();
        el = new Audio(ac.src);
        el.preload = 'auto';
        map.set(ac.id, el);
      }
      const track = activeProject.audioTracks.find((t) => t.id === ac.trackId);
      const audible = Boolean(track && !track.muted && (!anySolo || track.solo));
      const inRange = playhead >= ac.start && playhead < ac.start + ac.duration;

      if (isPlaying && audible && inRange) {
        const targetLocal = Math.max(0, ac.trimStart + (playhead - ac.start));
        const vol = Math.max(0, Math.min(1, ac.volume * (track?.volume ?? 1)));
        el.volume = vol;
        if (Math.abs(el.currentTime - targetLocal) > 0.3) {
          try {
            el.currentTime = targetLocal;
          } catch {
            // ignore before ready
          }
        }
        if (el.paused) {
          el.play().catch(() => undefined);
        }
      } else if (!el.paused) {
        el.pause();
      }
    }

    for (const [id, el] of map.entries()) {
      if (!activeIds.has(id)) {
        el.pause();
        map.delete(id);
      }
    }
  }, [isPlaying, playhead, activeProject.audioClips, activeProject.audioTracks]);

  // Upload media helper (videos, images, audio/music)
  const handleUploadMedia = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const newAssets: MediaAsset[] = [];
      const newVideoClips: TimelineClip[] = [];
      const newAudioClips: StudioProject['audioClips'] = [];

      for (const file of Array.from(files)) {
        const mime = file.type || '';
        const isVideo = mime.startsWith('video/');
        const isAudio = mime.startsWith('audio/');
        const isImage = mime.startsWith('image/');
        if (!isVideo && !isAudio && !isImage) continue;

        const blobKey = uid('blob');
        await saveMediaBlob(blobKey, file);
        const src = URL.createObjectURL(file);
        const duration = await probeMediaDuration(src, isVideo ? 'video' : isAudio ? 'audio' : 'image');

        const asset: MediaAsset = {
          id: uid('asset'),
          name: file.name,
          type: isVideo ? 'video' : isAudio ? (file.name.toLowerCase().includes('music') ? 'music' : 'audio') : 'image',
          sizeBytes: file.size,
          duration,
          mimeType: mime,
          src,
          blobKey,
          createdAt: new Date().toISOString(),
        };
        newAssets.push(asset);

        if (isVideo || isImage) {
          newVideoClips.push({
            id: uid('vclip'),
            assetId: asset.id,
            name: file.name,
            mediaType: isVideo ? 'video' : 'image',
            src,
            start: 0,
            duration: Math.max(1, duration),
            trimStart: 0,
            sourceDuration: duration,
            speed: 1,
            cropScale: 1,
            cropOffsetX: 0,
            cropOffsetY: 0,
            transition: 'cut',
            opacity: 100,
            grade: activeProject.colorGrade,
          });
        } else if (isAudio) {
          const track =
            activeProject.audioTracks.find((t) =>
              asset.type === 'music' ? t.kind === 'music' : t.kind === 'voiceover',
            ) || activeProject.audioTracks[0];
          if (track) {
            newAudioClips.push({
              id: uid('aclip'),
              trackId: track.id,
              assetId: asset.id,
              name: file.name,
              src,
              blobKey,
              start: 0,
              duration: Math.max(1, duration),
              trimStart: 0,
              sourceDuration: duration,
              volume: 1,
              fadeIn: 0.1,
              fadeOut: 0.2,
              peaks: generateWaveformPeaks(Date.now(), 52),
            });
          }
        }
      }

      if (newAssets.length > 0) {
        updateActiveProject((prev) => ({
          ...prev,
          mediaLibrary: [...newAssets, ...prev.mediaLibrary],
          videoClips: reflowVideoTimeline([...prev.videoClips, ...newVideoClips]),
          audioClips: [...prev.audioClips, ...newAudioClips],
        }), true);
        notify(`Imported ${newAssets.length} file${newAssets.length === 1 ? '' : 's'}.`, 'success');
      }
    },
    [activeProject.audioTracks, activeProject.colorGrade, notify, updateActiveProject],
  );

  const handleAddAssetToTimeline = useCallback(
    (asset: MediaAsset) => {
      if (asset.type === 'video' || asset.type === 'image') {
        updateActiveProject((prev) => ({
          ...prev,
          videoClips: reflowVideoTimeline([
            ...prev.videoClips,
            {
              id: uid('vclip'),
              assetId: asset.id,
              name: asset.name,
              mediaType: asset.type === 'video' ? 'video' : 'image',
              src: asset.src,
              start: 0,
              duration: Math.max(1, asset.duration || 5),
              trimStart: 0,
              sourceDuration: asset.duration || 5,
              speed: 1,
              cropScale: 1,
              cropOffsetX: 0,
              cropOffsetY: 0,
              transition: 'cut',
              opacity: 100,
              grade: prev.colorGrade,
            },
          ]),
        }), true);
        notify(`Added "${asset.name}" to video timeline.`, 'success');
      } else {
        const track =
          activeProject.audioTracks.find((t) =>
            asset.type === 'music' ? t.kind === 'music' : t.kind === 'voiceover',
          ) || activeProject.audioTracks[0];
        if (!track) return;
        updateActiveProject((prev) => ({
          ...prev,
          audioClips: [
            ...prev.audioClips,
            {
              id: uid('aclip'),
              trackId: track.id,
              assetId: asset.id,
              name: asset.name,
              src: asset.src,
              blobKey: asset.blobKey,
              start: Number(playhead.toFixed(2)),
              duration: Math.max(1, asset.duration || 5),
              trimStart: 0,
              sourceDuration: asset.duration || 5,
              volume: 1,
              fadeIn: 0.1,
              fadeOut: 0.2,
              peaks: generateWaveformPeaks(Date.now(), 48),
            },
          ],
        }), true);
        notify(`Added "${asset.name}" to ${track.name}.`, 'success');
      }
    },
    [activeProject.audioTracks, notify, playhead, updateActiveProject],
  );

  // Execute AI Assistant Commands immediately ("ONE COMMAND = COMPLETE TASK")
  const handleExecuteAiAction = useCallback(
    async (
      action: AiActionCommand,
      attachedFile: File | null,
    ): Promise<{ note?: string; audioUrl?: string; imageUrl?: string }> => {
      const p = action.params || {};
      switch (action.type) {
        case 'summarize_film': {
          const durationMinutes = clampSummaryDuration(Number(p.durationMinutes) || 9);
          const fd = new FormData();
          fd.append('durationMinutes', String(durationMinutes));
          fd.append('language', String(p.language || 'so'));
          fd.append('autoScript', 'true');
          fd.append('title', activeProject.name);
          if (attachedFile) {
            fd.append('media', attachedFile);
            if (attachedFile.type.startsWith('video/')) {
              const frames = await extractKeyframesFromVideo(attachedFile, 8);
              if (frames.length > 0) fd.append('keyframes', JSON.stringify(frames));
            }
          }
          const res = await fetch('/api/ai/summarize', { method: 'POST', body: fd });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Summarization failed.');
          const nextScript: ScriptData | null = data.script
            ? { ...data.script, language: 'so', updatedAt: new Date().toISOString() }
            : null;
          updateActiveProject((prev) => ({
            ...prev,
            summary: { ...data.summary, durationMinutes, updatedAt: new Date().toISOString() },
            script: nextScript || prev.script,
            subtitles: nextScript ? buildSubtitleCuesFromScript(nextScript) : prev.subtitles,
            showSubtitles: Boolean(nextScript) || prev.showSubtitles,
          }), true);
          setLeftTopTab('ai');
          setAiSubTab('summarize');
          setShowLeft(true);
          return { note: `Summarized (${durationMinutes} min) + auto-loaded Somali script & subtitles.` };
        }

        case 'translate_film': {
          const fd = new FormData();
          fd.append('sourceLanguage', String(p.sourceLanguage || 'auto'));
          fd.append('outputMode', String(p.mode || 'both'));
          fd.append('durationSec', String(Math.max(12, totalDur)));
          if (attachedFile) fd.append('media', attachedFile);
          else if (activeProject.script) {
            fd.append(
              'sourceText',
              activeProject.script.scenes.flatMap((s) => s.lines.map((l) => l.text)).join('\n'),
            );
          }
          const res = await fetch('/api/ai/film-translate', { method: 'POST', body: fd });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Translation failed.');
          const cues: SubtitleCue[] = (data.cues || []).map((c: { start: number; end: number; text: string }) => ({
            id: uid('so_cue'),
            start: c.start,
            end: c.end,
            text: c.text,
            language: 'so',
          }));
          let audioUrl: string | undefined;
          let addedClip: StudioProject['audioClips'][number] | null = null;
          if (data.voiceAudioBase64) {
            const bytes = Uint8Array.from(atob(data.voiceAudioBase64), (c) => c.charCodeAt(0));
            const blob = new Blob([bytes], { type: data.voiceMimeType || 'audio/wav' });
            const key = uid('vo_dub');
            await saveMediaBlob(key, blob);
            audioUrl = URL.createObjectURL(blob);
            const tr = activeProject.audioTracks.find((t) => t.kind === 'voiceover') || activeProject.audioTracks[0];
            if (tr) {
              addedClip = {
                id: uid('aclip'),
                trackId: tr.id,
                name: 'Somali Dub VO',
                src: audioUrl,
                blobKey: key,
                start: 0,
                duration: Math.max(4, Math.round(blob.size / 48000)),
                trimStart: 0,
                sourceDuration: Math.max(4, Math.round(blob.size / 48000)),
                volume: 1,
                fadeIn: 0.1,
                fadeOut: 0.2,
                peaks: generateWaveformPeaks(Date.now(), 52),
              };
            }
          }
          updateActiveProject((prev) => ({
            ...prev,
            subtitles: cues.length > 0 ? cues : prev.subtitles,
            showSubtitles: true,
            audioClips: addedClip ? [...prev.audioClips, addedClip] : prev.audioClips,
          }), true);
          return { note: `Translated to Somali (${cues.length} cues synced).`, audioUrl };
        }

        case 'write_script': {
          const res = await fetch('/api/ai/script', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: p.mode || 'narrator',
              title: p.title || activeProject.name,
              concept: p.concept || activeProject.summary?.shortSummarySo || 'Documentary narrative',
              language: p.language || 'so',
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Script generation failed.');
          const nextScript: ScriptData = {
            ...data.script,
            language: (p.language as 'so' | 'en' | 'both') || 'so',
            updatedAt: new Date().toISOString(),
          };
          updateActiveProject((prev) => ({ ...prev, script: nextScript }), true);
          setLeftTopTab('ai');
          setAiSubTab('script');
          setShowLeft(true);
          return { note: `Wrote "${nextScript.title}" & loaded into Script Editor.` };
        }

        case 'generate_design': {
          const fd = new FormData();
          fd.append('prompt', String(p.prompt || 'Cinematic studio design'));
          fd.append('preset', String(p.preset || 'poster'));
          fd.append('aspectRatio', String(p.aspectRatio || '16:9'));
          if (attachedFile?.type.startsWith('image/')) fd.append('sourceImage', attachedFile);
          const res = await fetch('/api/ai/design', { method: 'POST', body: fd });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Design generation failed.');
          const bytes = Uint8Array.from(atob(data.imageBase64), (c) => c.charCodeAt(0));
          const blob = new Blob([bytes], { type: data.mimeType || 'image/png' });
          const key = uid('des_blob');
          await saveMediaBlob(key, blob);
          const url = URL.createObjectURL(blob);
          const design: GeneratedDesign = {
            id: uid('des'),
            prompt: String(p.prompt || ''),
            preset: (p.preset as GeneratedDesign['preset']) || 'image',
            aspectRatio: String(p.aspectRatio || '16:9'),
            mimeType: data.mimeType || 'image/png',
            src: url,
            blobKey: key,
            createdAt: new Date().toISOString(),
          };
          updateActiveProject((prev) => ({
            ...prev,
            generatedDesigns: [design, ...(prev.generatedDesigns || [])],
            mediaLibrary: [
              {
                id: uid('asset'),
                name: `${design.preset.toUpperCase()} Design`,
                type: 'image',
                sizeBytes: blob.size,
                duration: 5,
                mimeType: design.mimeType,
                src: url,
                blobKey: key,
                createdAt: design.createdAt,
              },
              ...prev.mediaLibrary,
            ],
          }), true);
          return { note: 'Design generated & saved to Media Library.', imageUrl: url };
        }

        case 'generate_voice': {
          const res = await fetch('/api/ai/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: String(p.text || 'Ku soo dhawoow ZAKI AI Studio.'),
              language: String(p.language || 'so'),
              voice: String(p.voice || 'Charon'),
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Voice generation failed.');
          const bytes = Uint8Array.from(atob(data.audioBase64), (c) => c.charCodeAt(0));
          const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
          const key = uid('vo_blob');
          await saveMediaBlob(key, blob);
          const audioUrl = URL.createObjectURL(blob);
          const tr = activeProject.audioTracks.find((t) => t.kind === 'voiceover') || activeProject.audioTracks[0];
          if (tr) {
            updateActiveProject((prev) => ({
              ...prev,
              audioClips: [
                ...prev.audioClips,
                {
                  id: uid('aclip'),
                  trackId: tr.id,
                  name: 'AI Voice-Over',
                  src: audioUrl,
                  blobKey: key,
                  start: Number(playhead.toFixed(2)),
                  duration: Math.max(2, Math.round(blob.size / 48000)),
                  trimStart: 0,
                  sourceDuration: Math.max(2, Math.round(blob.size / 48000)),
                  volume: 1,
                  fadeIn: 0.08,
                  fadeOut: 0.15,
                  peaks: generateWaveformPeaks(Date.now(), 44),
                },
              ],
            }), true);
          }
          return { note: 'Voice-over generated & added to timeline.', audioUrl };
        }

        case 'split_clip': {
          const at = typeof p.atSeconds === 'number' ? p.atSeconds : playhead;
          const target = activeProject.videoClips.find((c) => at >= c.start && at < c.start + c.duration);
          if (!target) return { note: 'No clip found at that timestamp to split.' };
          const next = splitVideoClipAt(activeProject.videoClips, target.id, at);
          updateActiveProject((prev) => ({ ...prev, videoClips: next }), true);
          return { note: `Split "${target.name}" at ${at.toFixed(1)}s.` };
        }

        case 'set_color_grade': {
          const preset = String(p.preset || 'natural') as ColorGradePreset;
          updateActiveProject((prev) => ({ ...prev, colorGrade: preset }), true);
          return { note: `Applied color grade: ${preset}.` };
        }

        case 'set_speed': {
          const speed = Math.max(0.25, Math.min(4, Number(p.speed) || 1));
          const targetId = selectedClipId || activeProject.videoClips[0]?.id;
          if (!targetId) return { note: 'Add a clip first to adjust speed.' };
          updateActiveProject((prev) => ({
            ...prev,
            videoClips: prev.videoClips.map((c) => (c.id === targetId ? { ...c, speed } : c)),
          }), true);
          return { note: `Playback speed set to ${speed}x.` };
        }

        case 'add_title': {
          const text = String(p.text || 'TITLE');
          const animation = (p.animation || 'slide_up') as TextAnimation;
          const duration = Math.max(1, Number(p.duration) || 4);
          updateActiveProject((prev) => ({
            ...prev,
            textOverlays: [
              ...(prev.textOverlays || []),
              {
                id: uid('txt'),
                text,
                start: Number(playhead.toFixed(2)),
                duration,
                animation,
                color: '#FFFFFF',
                fontSize: 44,
                yPercent: 50,
              },
            ],
          }), true);
          return { note: `Added animated title "${text}".` };
        }

        case 'toggle_bg_removal': {
          const strength = Math.max(0, Math.min(100, Number(p.strength ?? 55)));
          updateActiveProject((prev) => ({
            ...prev,
            colorAdjustments: { ...prev.colorAdjustments, bgRemovalStrength: strength },
          }), true);
          return { note: `Background removal strength set to ${strength}%.` };
        }

        case 'toggle_stabilize': {
          const enabled = p.enabled !== false;
          updateActiveProject((prev) => ({
            ...prev,
            videoClips: prev.videoClips.map((c) => ({ ...c, stabilize: enabled })),
          }), true);
          return { note: `Video stabilization ${enabled ? 'enabled' : 'disabled'}.` };
        }

        case 'generate_subtitles': {
          if (activeProject.script) {
            const cues = buildSubtitleCuesFromScript(activeProject.script);
            updateActiveProject((prev) => ({ ...prev, subtitles: cues, showSubtitles: true }), true);
            return { note: `Generated ${cues.length} subtitle cues from project script.` };
          }
          setLeftTopTab('ai');
          setAiSubTab('subtitles');
          setShowLeft(true);
          return { note: 'Opened Subtitle Studio — upload audio or paste text to transcribe.' };
        }

        case 'open_panel': {
          const panel = String(p.panel || 'media');
          if (panel === 'media' || panel === 'projects') {
            setLeftTopTab('media');
          } else if (panel === 'audio') {
            setLeftTopTab('audio');
          } else if (panel === 'summarizer' || panel === 'summarize') {
            setLeftTopTab('ai');
            setAiSubTab('summarize');
          } else if (panel === 'script') {
            setLeftTopTab('ai');
            setAiSubTab('script');
          } else if (panel === 'translator' || panel === 'translate') {
            setLeftTopTab('ai');
            setAiSubTab('translate');
          } else if (panel === 'design') {
            setLeftTopTab('ai');
            setAiSubTab('design');
          } else if (panel === 'subtitles') {
            setLeftTopTab('ai');
            setAiSubTab('subtitles');
          } else if (panel === 'voice') {
            setLeftTopTab('ai');
            setAiSubTab('voice');
          }
          setShowLeft(true);
          return { note: `Opened ${panel} panel.` };
        }

        default:
          return {};
      }
    },
    [activeProject, playhead, selectedClipId, totalDur, updateActiveProject],
  );

  // Drag-resize handlers for desktop CapCut layout
  const startResize = (kind: 'left' | 'right' | 'bottom', e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = leftWidth;
    const origRight = rightWidth;
    const origBottom = timelineHeight;
    const onMove = (ev: MouseEvent) => {
      if (kind === 'left') setLeftWidth(Math.max(300, Math.min(640, origLeft + (ev.clientX - startX))));
      if (kind === 'right') setRightWidth(Math.max(300, Math.min(500, origRight - (ev.clientX - startX))));
      if (kind === 'bottom') setTimelineHeight(Math.max(170, Math.min(380, origBottom - (ev.clientY - startY))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleRecordExport = (
    filename: string,
    kind: 'script' | 'subtitles',
    spec: string,
    sizeBytes: number,
  ) =>
    setExportHistory((prev) => [
      { id: uid('exp'), filename, kind, spec, sizeBytes, createdAt: new Date().toLocaleTimeString() },
      ...prev,
    ]);

  const effectiveLeftWidth = leftExpanded ? Math.min(720, Math.max(leftWidth, 600)) : leftWidth;

  const browserProps = {
    topTab: leftTopTab,
    aiSubTab,
    onTopTabChange: setLeftTopTab,
    onAiSubTabChange: setAiSubTab,
    projects,
    activeProject,
    playhead,
    isPlaying,
    voiceSeedText,
    voiceSeedLang,
    onSelectProject: (id: string) => {
      setActiveId(id);
      setPlayhead(0);
    },
    onCreateProject: (name: string) => {
      const p = createInitialDemoProject(name);
      setProjects((prev) => [p, ...prev]);
      setActiveId(p.id);
      setPlayhead(0);
      notify(`Created "${p.name}".`, 'success');
    },
    onDeleteProject: (id: string) => {
      if (projects.length <= 1) {
        notify('Keep at least one project open.', 'info');
        return;
      }
      const next = projects.filter((p) => p.id !== id);
      setProjects(next);
      if (activeId === id) setActiveId(next[0].id);
    },
    onUploadMedia: async (files: FileList) => handleUploadMedia(files),
    onAddAssetToTimeline: handleAddAssetToTimeline,
    onDeleteAsset: (assetId: string) =>
      updateActiveProject(
        (prev) => ({
          ...prev,
          mediaLibrary: prev.mediaLibrary.filter((a) => a.id !== assetId),
        }),
        true,
      ),
    onPlayheadChange: setPlayhead,
    onTogglePlay: () => setIsPlaying((v) => !v),
    onUpdateProject: updateActiveProject,
    onSendToVoice: (text: string, lang: 'en' | 'so') => {
      setVoiceSeedText(text);
      setVoiceSeedLang(lang);
      setLeftTopTab('ai');
      setAiSubTab('voice');
    },
    onRecordExport: handleRecordExport,
    onNotify: notify,
  };

  return (
    <div className="h-dvh w-full overflow-hidden flex flex-col bg-[#0B0B0C] text-[#F3F4F6]">
      <input
        ref={hiddenUploadRef}
        type="file"
        multiple
        accept="video/*,image/*,audio/*"
        className="hidden"
        onChange={(e) => {
          handleUploadMedia(e.target.files);
          e.target.value = '';
        }}
      />

      {/* TOP: Authentic CapCut Desktop Title Bar */}
      <header className="relative h-10 px-3 bg-[#141416] border-b border-[#222226] flex items-center justify-between gap-2 shrink-0 z-30">
        {/* Left: Brand + Menu + Auto saved */}
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-bold tracking-tight text-[13px] text-white whitespace-nowrap flex items-center gap-1.5">
            <Scissors className="w-3.5 h-3.5 text-[#00D4DA]" />
            ZAKI
          </span>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setMenuOpen((v) => !v);
                setShortcutOpen(false);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#26262A] hover:bg-[#323237] text-[11px] font-medium text-[#E4E4E7]"
            >
              <span>Menu</span>
              <ChevronDown className="w-3 h-3 text-[#A1A1AA]" />
            </button>

            {menuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                <div className="absolute left-0 top-full mt-1.5 w-44 rounded-lg bg-[#222226] border border-[#34343B] shadow-2xl py-1 z-40 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      const p = createInitialDemoProject(`Project ${projects.length + 1}`);
                      setProjects((prev) => [p, ...prev]);
                      setActiveId(p.id);
                      setPlayhead(0);
                      notify(`Created "${p.name}".`, 'success');
                    }}
                    className="w-full px-3 py-1.5 text-left text-[#E4E4E7] hover:bg-[#2F2F35]"
                  >
                    New Project
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      hiddenUploadRef.current?.click();
                    }}
                    className="w-full px-3 py-1.5 text-left text-[#E4E4E7] hover:bg-[#2F2F35] flex items-center gap-2"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#00D4DA]" />
                    Import Media
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      saveProjectsToStorage(projects);
                      notify('Project saved locally.', 'success');
                    }}
                    className="w-full px-3 py-1.5 text-left text-[#E4E4E7] hover:bg-[#2F2F35] flex items-center gap-2"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save Project
                  </button>
                  <div className="my-1 h-px bg-[#34343B]" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setShowLeft(true);
                      setShowRight(true);
                      setShowTimeline(true);
                      setLeftExpanded(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-[#A1A1AA] hover:bg-[#2F2F35] hover:text-white"
                  >
                    Reset Layout
                  </button>
                </div>
              </>
            )}
          </div>

          <span className="hidden md:flex items-center gap-1 text-[11px] text-[#8E8E93] whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#22C9CE]" />
            Auto saved: {formatSavedTime(activeProject.updatedAt)}
          </span>
        </div>

        {/* Center: Centered Project Title */}
        <div className="hidden sm:flex items-center justify-center min-w-0 max-w-[260px]">
          <input
            type="text"
            aria-label="Project name"
            value={activeProject.name}
            onChange={(e) => updateActiveProject((p) => ({ ...p, name: e.target.value }))}
            className="bg-transparent hover:bg-[#222226] focus:bg-[#222226] border border-transparent focus:border-[#34343B] rounded px-2 py-0.5 text-[12px] font-semibold text-white text-center w-full truncate outline-none"
          />
        </div>

        {/* Right: Panel Toggles + AI Quick Switch + Shortcut + Cyan Export */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden lg:flex items-center gap-0.5 mr-0.5">
            <button
              type="button"
              title="Toggle Browser Panel"
              onClick={() => setShowLeft((v) => !v)}
              className={`p-1.5 rounded ${showLeft ? 'text-white bg-[#26262A]' : 'text-[#71717A] hover:text-white'}`}
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Toggle Timeline"
              onClick={() => setShowTimeline((v) => !v)}
              className={`p-1.5 rounded ${showTimeline ? 'text-white bg-[#26262A]' : 'text-[#71717A] hover:text-white'}`}
            >
              <PanelBottom className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Toggle Inspector Panel"
              onClick={() => setShowRight((v) => !v)}
              className={`p-1.5 rounded ${showRight ? 'text-white bg-[#26262A]' : 'text-[#71717A] hover:text-white'}`}
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={leftExpanded ? 'Compact Browser' : 'Expand Browser'}
              onClick={() => {
                setShowLeft(true);
                setLeftExpanded((v) => !v);
              }}
              className="p-1.5 rounded text-[#8E8E93] hover:text-white"
            >
              {leftExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setInspectorTab('ai');
              setShowRight(true);
            }}
            className={`hidden lg:flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
              inspectorTab === 'ai' && showRight
                ? 'border-[#00C4CC] bg-[#00C4CC]/15 text-[#00E0E8]'
                : 'border-[#323238] bg-[#222226] text-[#E4E4E7] hover:border-[#00C4CC]'
            }`}
          >
            <Sparkles className="w-3 h-3 text-[#00D4DA]" />
            AI
          </button>

          <div className="relative hidden md:block">
            <button
              type="button"
              onClick={() => {
                setShortcutOpen((v) => !v);
                setMenuOpen(false);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#222226] hover:bg-[#2C2C32] border border-[#323238] text-[11px] font-medium text-[#E4E4E7]"
            >
              <Keyboard className="w-3.5 h-3.5 text-[#A1A1AA]" />
              <span>Shortcut</span>
            </button>
            {shortcutOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setShortcutOpen(false)} />
                <div className="absolute right-0 top-full mt-1.5 w-56 rounded-lg bg-[#222226] border border-[#34343B] shadow-2xl p-3 z-40 text-[11px] space-y-2">
                  <p className="font-semibold text-white">Keyboard Shortcuts</p>
                  <div className="flex justify-between text-[#D4D4D8]">
                    <span>Play / Pause</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-[#141416] border border-[#34343B] font-mono text-[10px]">Space</kbd>
                  </div>
                  <div className="flex justify-between text-[#D4D4D8]">
                    <span>Undo</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-[#141416] border border-[#34343B] font-mono text-[10px]">Ctrl+Z</kbd>
                  </div>
                  <div className="flex justify-between text-[#D4D4D8]">
                    <span>Redo</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-[#141416] border border-[#34343B] font-mono text-[10px]">Ctrl+Shift+Z</kbd>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Mobile Drawer Triggers */}
          <button
            type="button"
            onClick={() => setMobileDrawer(mobileDrawer === 'left' ? 'none' : 'left')}
            className="lg:hidden flex items-center gap-1 px-2 py-1 rounded bg-[#222226] text-[11px] text-white"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Tools
          </button>
          <button
            type="button"
            onClick={() => {
              setInspectorTab('ai');
              setMobileDrawer(mobileDrawer === 'right' ? 'none' : 'right');
            }}
            className="lg:hidden flex items-center gap-1 px-2 py-1 rounded bg-[#222226] text-[11px] text-[#00D4DA]"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            AI
          </button>

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#22C9CE] hover:bg-[#38DCE1] text-[#0A0A0C] text-[11px] font-bold whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </header>

      {/* Main Rounded CapCut Desktop 4-Panel Floating Grid */}
      <div className="flex-1 min-h-0 flex flex-col p-1.5 gap-1.5 overflow-hidden">
        {/* UPPER 3-PANE WORKSPACE */}
        <div className="flex-1 min-h-0 flex gap-0 relative overflow-hidden">
          {/* LEFT: CapCut Asset Browser */}
          {showLeft && (
            <div className="hidden lg:block h-full shrink-0" style={{ width: effectiveLeftWidth }}>
              <CapCutLeftBrowser {...browserProps} />
            </div>
          )}

          {/* Left Resizer Gutter */}
          {showLeft && !leftExpanded && (
            <div
              onMouseDown={(e) => startResize('left', e)}
              className="hidden lg:block w-1.5 cursor-col-resize hover:bg-[#00C4CC]/50 rounded transition-colors shrink-0"
            />
          )}

          {/* CENTER: CapCut Player */}
          <StudioPreview
            project={activeProject}
            playhead={playhead}
            isPlaying={isPlaying}
            onSeek={setPlayhead}
            onTogglePlay={() => setIsPlaying((v) => !v)}
            onUpdateProject={updateActiveProject}
            onUploadMedia={handleUploadMedia}
          />

          {/* Right Resizer Gutter */}
          {showRight && (
            <div
              onMouseDown={(e) => startResize('right', e)}
              className="hidden lg:block w-1.5 cursor-col-resize hover:bg-[#00C4CC]/50 rounded transition-colors shrink-0"
            />
          )}

          {/* RIGHT: CapCut Details Inspector + Relight + AI Assistant */}
          {showRight && (
            <div className="hidden lg:block h-full shrink-0" style={{ width: rightWidth }}>
              <CapCutInspector
                activeTab={inspectorTab}
                videoSubTab={videoSubTab}
                onTabChange={setInspectorTab}
                onVideoSubTabChange={setVideoSubTab}
                project={activeProject}
                playhead={playhead}
                selectedClipId={selectedClipId}
                chatSessions={chatSessions}
                activeChatId={activeChatId}
                onChatSessionsChange={(next, id) => {
                  setChatSessions(next);
                  setActiveChatId(id);
                }}
                onExecuteAiAction={handleExecuteAiAction}
                onAddImageToTimeline={(url, name) => {
                  handleAddAssetToTimeline({
                    id: uid('des_a'),
                    name,
                    type: 'image',
                    sizeBytes: 0,
                    duration: 5,
                    mimeType: 'image/png',
                    src: url,
                    createdAt: new Date().toISOString(),
                  });
                }}
                onUpdateProject={updateActiveProject}
                onNotify={notify}
              />
            </div>
          )}

          {/* Mobile Drawers */}
          {mobileDrawer === 'left' && (
            <div className="lg:hidden fixed inset-0 z-40 bg-black/70 flex">
              <div className="w-[90vw] max-w-sm h-full p-1.5">
                <div className="relative h-full">
                  <CapCutLeftBrowser {...browserProps} />
                  <button
                    type="button"
                    aria-label="Close tools drawer"
                    onClick={() => setMobileDrawer('none')}
                    className="absolute top-2 right-2 p-1 rounded bg-[#26262A] text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1" onClick={() => setMobileDrawer('none')} />
            </div>
          )}

          {mobileDrawer === 'right' && (
            <div className="lg:hidden fixed inset-0 z-40 bg-black/70 flex justify-end">
              <div className="flex-1" onClick={() => setMobileDrawer('none')} />
              <div className="w-[92vw] max-w-sm h-full p-1.5">
                <CapCutInspector
                  activeTab={inspectorTab}
                  videoSubTab={videoSubTab}
                  onTabChange={setInspectorTab}
                  onVideoSubTabChange={setVideoSubTab}
                  project={activeProject}
                  playhead={playhead}
                  selectedClipId={selectedClipId}
                  chatSessions={chatSessions}
                  activeChatId={activeChatId}
                  onChatSessionsChange={(next, id) => {
                    setChatSessions(next);
                    setActiveChatId(id);
                  }}
                  onExecuteAiAction={handleExecuteAiAction}
                  onAddImageToTimeline={(url, name) => {
                    handleAddAssetToTimeline({
                      id: uid('des_a'),
                      name,
                      type: 'image',
                      sizeBytes: 0,
                      duration: 5,
                      mimeType: 'image/png',
                      src: url,
                      createdAt: new Date().toISOString(),
                    });
                  }}
                  onUpdateProject={updateActiveProject}
                  onNotify={notify}
                  onCloseMobile={() => setMobileDrawer('none')}
                />
              </div>
            </div>
          )}
        </div>

        {/* Horizontal Resize Gutter */}
        {showTimeline && (
          <div
            onMouseDown={(e) => startResize('bottom', e)}
            className="h-1 cursor-row-resize hover:bg-[#00C4CC]/50 rounded transition-colors shrink-0 hidden sm:block -my-0.5"
          />
        )}

        {/* BOTTOM: Full-Width CapCut Multitrack Timeline */}
        {showTimeline && (
          <div className="shrink-0 h-[185px] sm:h-[var(--tl-h)]" style={{ '--tl-h': `${timelineHeight}px` } as React.CSSProperties}>
            <StudioTimeline
              project={activeProject}
              playhead={playhead}
              selectedClipId={selectedClipId}
              canUndo={historyStack.past.length > 0}
              canRedo={historyStack.future.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onSelectClip={setSelectedClipId}
              onSeek={setPlayhead}
              onUpdateProject={updateActiveProject}
              onAddMediaClick={() => hiddenUploadRef.current?.click()}
              onNotify={notify}
            />
          </div>
        )}
      </div>

      {/* Export Center Modal */}
      {exportOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[90vh] bg-[#161618] border border-[#2E2E34] rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#26262B] bg-[#1C1C1E]">
              <h2 className="text-sm font-bold text-white">Export Center — {activeProject.name}</h2>
              <button
                type="button"
                aria-label="Close export modal"
                onClick={() => setExportOpen(false)}
                className="p-1 rounded hover:bg-[#2A2A2F] text-[#A1A1AA] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <ExportCenter
                project={activeProject}
                history={exportHistory}
                onRecordExport={(filename, kind, spec, sizeBytes, downloadUrl) =>
                  setExportHistory((prev) => [
                    { id: uid('exp'), filename, kind, spec, sizeBytes, downloadUrl, createdAt: new Date().toLocaleTimeString() },
                    ...prev,
                  ])
                }
                onNotify={notify}
              />
            </div>
          </div>
        </div>
      )}

      {/* Toasts */}
      <div className="fixed top-12 right-3 z-50 flex flex-col gap-2 pointer-events-none max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-3.5 py-2.5 rounded-lg border text-xs font-medium shadow-xl pointer-events-auto ${
              t.tone === 'error'
                ? 'bg-red-950/95 border-red-700 text-red-100'
                : t.tone === 'success'
                  ? 'bg-cyan-950/95 border-[#00C4CC]/60 text-cyan-50'
                  : 'bg-[#222226]/95 border-[#34343B] text-white'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
