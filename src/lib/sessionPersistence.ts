import { useEffect, useMemo, useRef } from 'react';
import { IndexedDbStorage } from './indexedDb';
import { useAppStore, type GeneratedComicMap, type ScriptSegment, type Step } from '../store';

type SessionSnapshot = {
  storyInput: string;
  language: string;
  paragraphCount: string;
  customParagraphCount: string;
  panelsPerParagraph?: string;
  ratio: '16:9' | '9:16';
  animeStyle: string;
  customAnimeStyle: string;
  style: string;
  referenceImages: string[];
  generatedScript: ScriptSegment[];
  characterDesign: string | null;
  characterDesignImage: string | null;
  characterNames: string[];
  characterPortraits: Record<string, string>;
  generatedComics: GeneratedComicMap;
  currentStep: Step;
};

const SESSION_ID = 'current-session';
const SAVE_DEBOUNCE_MS = 800;
const storage = new IndexedDbStorage<SessionSnapshot>({
  dbName: 'HuimanArkDB',
  storeName: 'sessions',
  version: 1,
});

const getRestoredStep = (snapshot: SessionSnapshot): Step => {
  if (Object.keys(snapshot.generatedComics).length > 0) {
    return Object.keys(snapshot.generatedComics).length >= snapshot.generatedScript.length ? 'done' : 'characters_done';
  }

  if (snapshot.characterDesign || snapshot.characterDesignImage || Object.keys(snapshot.characterPortraits).length > 0) {
    return 'characters_done';
  }

  if (snapshot.generatedScript.length > 0) {
    return 'story_done';
  }

  return 'initial';
};

const isMeaningfulSnapshot = (snapshot: SessionSnapshot) =>
  Boolean(
    snapshot.storyInput ||
      snapshot.referenceImages.length ||
      snapshot.generatedScript.length ||
      snapshot.characterDesign ||
      snapshot.characterDesignImage ||
      Object.keys(snapshot.characterPortraits).length ||
      Object.keys(snapshot.generatedComics).length,
  );

export const useSessionPersistence = () => {
  const isRestoringRef = useRef(true);
  const state = useAppStore();
  const snapshot = useMemo(
    () => ({
      storyInput: state.storyInput,
      language: state.language,
      paragraphCount: state.paragraphCount,
      customParagraphCount: state.customParagraphCount,
      panelsPerParagraph: state.panelsPerParagraph,
      ratio: state.ratio,
      animeStyle: state.animeStyle,
      customAnimeStyle: state.customAnimeStyle,
      style: state.style,
      referenceImages: state.referenceImages,
      generatedScript: state.generatedScript,
      characterDesign: state.characterDesign,
      characterDesignImage: state.characterDesignImage,
      characterNames: state.characterNames,
      characterPortraits: state.characterPortraits,
      generatedComics: state.generatedComics,
      currentStep: state.currentStep,
    }),
    [
      state.storyInput,
      state.language,
      state.paragraphCount,
      state.customParagraphCount,
      state.panelsPerParagraph,
      state.ratio,
      state.animeStyle,
      state.customAnimeStyle,
      state.style,
      state.referenceImages,
      state.generatedScript,
      state.characterDesign,
      state.characterDesignImage,
      state.characterNames,
      state.characterPortraits,
      state.generatedComics,
      state.currentStep,
    ],
  );

  useEffect(() => {
    let disposed = false;

    const restore = async () => {
      try {
        const saved = await storage.load(SESSION_ID);
        if (!saved || disposed) {
          return;
        }

        useAppStore.setState({
          storyInput: saved.storyInput,
          language: saved.language || '',
          paragraphCount: saved.paragraphCount,
          customParagraphCount: saved.customParagraphCount ?? '10',
          panelsPerParagraph: saved.panelsPerParagraph ?? '3~6',
          ratio: saved.ratio,
          animeStyle: saved.animeStyle ?? 'guofeng',
          customAnimeStyle: saved.customAnimeStyle ?? '',
          style: saved.style,
          referenceImages: saved.referenceImages ?? [],
          generatedScript: saved.generatedScript ?? [],
          characterDesign: saved.characterDesign ?? null,
          characterDesignImage: saved.characterDesignImage ?? null,
          characterNames: saved.characterNames ?? [],
          characterPortraits: saved.characterPortraits ?? {},
          generatedComics: saved.generatedComics ?? {},
          pendingComicId: null,
          currentStep: getRestoredStep({
            storyInput: saved.storyInput ?? '',
            language: saved.language ?? '',
            paragraphCount: saved.paragraphCount ?? 'auto',
            customParagraphCount: saved.customParagraphCount ?? '10',
            panelsPerParagraph: saved.panelsPerParagraph ?? '3~6',
            ratio: saved.ratio ?? '16:9',
            animeStyle: saved.animeStyle ?? 'guofeng',
            customAnimeStyle: saved.customAnimeStyle ?? '',
            style: saved.style ?? '',
            referenceImages: saved.referenceImages ?? [],
            generatedScript: saved.generatedScript ?? [],
            characterDesign: saved.characterDesign ?? null,
            characterDesignImage: saved.characterDesignImage ?? null,
            characterNames: saved.characterNames ?? [],
            characterPortraits: saved.characterPortraits ?? {},
            generatedComics: saved.generatedComics ?? {},
            currentStep: saved.currentStep ?? 'initial',
          }),
        });
      } catch (error) {
        console.error('恢复会话失败', error);
      } finally {
        if (!disposed) {
          isRestoringRef.current = false;
        }
      }
    };

    restore();

    return () => {
      disposed = true;
    };
  }, []);

  // Snapshots include every generated image (often tens of MB), so writes are debounced instead of
  // re-serializing everything on each keystroke; pending changes are flushed when the page is hidden.
  const pendingSnapshotRef = useRef<SessionSnapshot | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    const flush = () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pending = pendingSnapshotRef.current;
      if (!pending) return;
      pendingSnapshotRef.current = null;
      void (async () => {
        try {
          if (!isMeaningfulSnapshot(pending)) {
            await storage.clear();
            return;
          }
          await storage.save(SESSION_ID, pending);
        } catch (error) {
          console.error('保存会话失败', error);
        }
      })();
    };
    flushRef.current = flush;
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', handleVisibility);
      flush();
    };
  }, []);


  useEffect(() => {
    if (isRestoringRef.current) {
      return;
    }

    pendingSnapshotRef.current = snapshot;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => flushRef.current(), SAVE_DEBOUNCE_MS);
  }, [snapshot]);
};
