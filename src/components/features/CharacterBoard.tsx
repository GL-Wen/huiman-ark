import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAppStore, ScriptSegment } from '../../store';
import { Users, Download, PlaySquare, RefreshCw, ChevronLeft, RotateCcw, Square, Pencil, Check, X, Archive, FileImage, ChevronDown } from 'lucide-react';
import { createZipArchive, base64ToUint8Array } from '../../lib/zip.ts';
import { stitchComicsToBlobs } from '../../lib/stitchComics.ts';
import { ImageLightbox, type ImageLightboxItem } from '../common/ImageLightbox';
import {
  buildComicPagePrompt,
  buildComicReferenceInstruction,
  generateImage,
  generateCharacterAssets,
  generateCharacterPortraits,
  getMaxReferenceImages,
  parseCharacterProfiles,
  parseSegmentFields,
  pickComicCharacterProfiles,
  sanitizeCharacterDesignText,
  sanitizeStorySegmentText,
  type CharacterReferenceMode,
  type CharacterProfile,
} from '../../api/llm';
import { getAnimeStylePrompt } from '../../lib/animeStyles';
import { getImageApiConfig, getTextApiConfig } from '../../lib/textProviders.ts';

const downloadImage = (url: string, filename: string) => {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// Revoking right after click() can cancel the download in Firefox/Safari, so release the URL later.
const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  downloadImage(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

const getSegmentDisplayContent = (raw: string) => raw.replace(/^\s*\[[^\]]+\]\s*\n?/, '').trim();

export const CharacterBoard: React.FC = () => {
  const t = useTranslations('CharacterBoard');
  const {
    apiKey,
    openApiSettings,
    currentStep,
    setCurrentStep,
    generatedScript,
    updateScriptSegment,
    characterDesign,
    setCharacterDesign,
    characterDesignImage,
    setCharacterDesignImage,
    characterNames,
    setCharacterNames,
    characterPortraits,
    setCharacterPortrait,
    setCharacterPortraits,
    generatedComics,
    setGeneratedComic,
    pendingComicId,
    setPendingComicId,
    storyInput,
    language,
    panelsPerParagraph,
    ratio,
    animeStyle,
    customAnimeStyle,
    style,
    referenceImages,
  } = useAppStore();
  const [generatingCuts, setGeneratingCuts] = useState<Record<string, boolean>>({});
  const [generationErrors, setGenerationErrors] = useState<Record<string, string>>({});
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [isCancellingAll, setIsCancellingAll] = useState(false);
  const [generatingAllIndex, setGeneratingAllIndex] = useState(-1);
  const [isRegeneratingCharacterSheet, setIsRegeneratingCharacterSheet] = useState(false);
  const [generatingPortraits, setGeneratingPortraits] = useState<Record<string, boolean>>({});
  const [isGeneratingAllPortraits, setIsGeneratingAllPortraits] = useState(false);
  const [lightboxState, setLightboxState] = useState<{ items: ImageLightboxItem[]; index: number } | null>(null);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [editingScriptId, setEditingScriptId] = useState<string | null>(null);
  const [draftScriptRaw, setDraftScriptRaw] = useState('');
  const autoRunRef = useRef<string | null>(null);
  const cancelGenerateAllRef = useRef(false);
  const displayCharacterDesign = useMemo(
    () => (characterDesign ? sanitizeCharacterDesignText(characterDesign) : ''),
    [characterDesign],
  );
  const characterProfiles = useMemo(() => parseCharacterProfiles(displayCharacterDesign), [displayCharacterDesign]);
  const hasCharacterReference = useMemo(
    () => Boolean(characterDesignImage),
    [characterDesignImage],
  );

  const completedCount = useMemo(
    () => generatedScript.filter((script) => Boolean(generatedComics[script.id])).length,
    [generatedComics, generatedScript],
  );
  const isAllCompleted = generatedScript.length > 0 && completedCount >= generatedScript.length;
  const getDefaultTitle = useCallback((index: number) => t('defaultSegmentTitle', { index }), [t]);
  const characterSheetPreviewItems = useMemo(
    () =>
      characterDesignImage
        ? [
            {
              src: characterDesignImage,
              alt: t('referenceTitle'),
              title: t('referenceTitle'),
              subtitle: characterNames.length ? characterNames.join(' / ') : undefined,
              downloadFilename: 'character-design-sheet.png',
            },
          ]
        : [],
    [characterDesignImage, characterNames, t],
  );
  const generatedComicPreviewItems = useMemo(
    () =>
      generatedScript.flatMap((script, index) => {
        const generatedImage = generatedComics[script.id];

        if (!generatedImage) {
          return [];
        }

        return [
          {
            src: generatedImage,
            alt: t('comicAlt', { title: script.title || getDefaultTitle(index + 1) }),
            title: script.title || getDefaultTitle(index + 1),
            subtitle: script.cut,
            downloadFilename: `${script.cut.toLowerCase().replace(/\s+/g, '-')}.png`,
          },
        ];
      }),
    [generatedComics, generatedScript, getDefaultTitle, t],
  );

  const openLightbox = useCallback((items: ImageLightboxItem[], index: number) => {
    if (!items.length) {
      return;
    }

    setLightboxState({ items, index });
  }, []);

  const buildReferenceImages = useCallback(
    (script: ScriptSegment): {
      mode: CharacterReferenceMode;
      images: string[];
      labels: string[];
      portraitNames: string[];
      matchedNames: string[];
    } => {
      const matchedProfiles = pickComicCharacterProfiles({
        characterDesign: displayCharacterDesign || characterDesign,
        cleanedSegmentRaw: script.raw,
        scene: script.scene,
        plot: script.plot,
        desc: script.desc,
        characterNames,
      });

      const matchedNames = matchedProfiles.map((m) => m.profile.name);

      const state = useAppStore.getState();
      const maxRefs = getMaxReferenceImages(getImageApiConfig(state).model || state.defaultImageModel);
      const availablePortraits = matchedProfiles
        .filter((m) => Boolean(characterPortraits[m.profile.name]))
        .slice(0, maxRefs)
        .map((m) => ({
          name: m.profile.name,
          image: characterPortraits[m.profile.name],
        }));

      if (availablePortraits.length > 0) {
        return {
          mode: 'portraits',
          images: availablePortraits.map((p) => p.image),
          labels: availablePortraits.map(
            (p) => `【角色单人立绘】${p.name}：本分镜涉及该角色，必须严格对齐其面部特征、发型发色、服装款式与配色`,
          ),
          portraitNames: availablePortraits.map((p) => p.name),
          matchedNames,
        };
      }

      if (characterDesignImage) {
        return {
          mode: 'sheet',
          images: [characterDesignImage],
          labels: [
            '【角色外观唯一标准】角色设定总图：图中每个角色的脸型、五官、发型发色、服装配色是本次漫画所有分格的硬约束，必须严格复刻，不得偏移或改造',
          ],
          portraitNames: [],
          matchedNames,
        };
      }

      if (referenceImages.length > 0) {
        return {
          mode: 'user',
          images: referenceImages,
          labels: referenceImages.map((_, i) => `参考图 ${i + 1}`),
          portraitNames: [],
          matchedNames,
        };
      }

      return { mode: 'none', images: [], labels: [], portraitNames: [], matchedNames: [] };
    },
    [characterDesign, characterDesignImage, characterNames, characterPortraits, displayCharacterDesign, referenceImages],
  );

  // Results belong to the story that was current when the request started. If the story was replaced
  // meanwhile (new story, showcase, clear), they are dropped instead of landing on the new story's cuts.
  const isStaleRun = (runId: number) => useAppStore.getState().generationRunId !== runId;
  // Only move between comic-board steps; never yank the user off the script view or a new story.
  const setBoardStep = useCallback((step: 'generating_comics' | 'characters_done' | 'done') => {
    const current = useAppStore.getState().currentStep;
    if (current === 'generating_comics' || current === 'characters_done' || current === 'done') setCurrentStep(step);
  }, [setCurrentStep]);

  useEffect(() => () => {
    // Leaving the board stops a running batch after the page in flight.
    cancelGenerateAllRef.current = true;
  }, []);

  const resolveStepAfterSingle = useCallback(
    (scriptId: string) => {
      const latestComics = useAppStore.getState().generatedComics;
      const allDone = generatedScript.length > 0 && generatedScript.every((s) => s.id === scriptId || Boolean(latestComics[s.id]));
      return allDone ? 'done' : 'characters_done';
    },
    [generatedScript],
  );

  const handleGenerateComic = useCallback(
    async (
      script: ScriptSegment,
      options: {
        silent?: boolean;
        manageStep?: boolean;
      } = {},
    ) => {
      if (!getImageApiConfig(useAppStore.getState()).hasApiKey) {
        openApiSettings();
        return;
      }

      const runId = useAppStore.getState().generationRunId;
      if (options.manageStep) {
        setBoardStep('generating_comics');
      }

      setGeneratingCuts((prev) => ({ ...prev, [script.id]: true }));
      setGenerationErrors((prev) => {
        const next = { ...prev };
        delete next[script.id];
        return next;
      });

      try {
        const { mode, images, labels, portraitNames } = buildReferenceImages(script);

        const prompt = buildComicPagePrompt({
          segment: script,
          storyInput,
          characterDesign: displayCharacterDesign || characterDesign,
          characterNames,
          language,
          aspectRatio: ratio,
          animeStyle: getAnimeStylePrompt(animeStyle, customAnimeStyle),
          style,
          characterReferenceMode: mode,
          portraitNames,
          panelsPerParagraph,
        });
        const imageUrl = await generateImage(prompt, {
          referenceImages: images,
          aspectRatio: ratio,
          referenceInstruction: buildComicReferenceInstruction({
            characterReferenceMode: mode,
            referenceImagesCount: images.length,
          }),
          referenceLabels: labels,
        });

        if (isStaleRun(runId)) return imageUrl;
        setGeneratedComic(script.id, imageUrl);
        setPendingComicId(null);

        if (options.manageStep) {
          setBoardStep(resolveStepAfterSingle(script.id));
        } else if (resolveStepAfterSingle(script.id) === 'done') {
          setBoardStep('done');
        }

        return imageUrl;
      } catch (error) {
        if (isStaleRun(runId)) throw error;
        const message = error instanceof Error ? error.message : t('alerts.imageFailed');
        setGenerationErrors((prev) => ({ ...prev, [script.id]: message }));
        if (options.manageStep) {
          setBoardStep('characters_done');
        }
        if (!options.silent) {
          alert(message);
        }
        throw error;
      } finally {
        setGeneratingCuts((prev) => ({ ...prev, [script.id]: false }));
      }
    },
    [
      buildReferenceImages,
      characterDesign,
      characterNames,
      displayCharacterDesign,
      animeStyle,
      customAnimeStyle,
      language,
      panelsPerParagraph,
      openApiSettings,
      ratio,
      resolveStepAfterSingle,
      setBoardStep,
      setGeneratedComic,
      setPendingComicId,
      storyInput,
      style,
      t,
    ],
  );

  const handleExportAll = useCallback(() => {
    const exportQueue: Array<{ url: string; filename: string }> = [];

    generatedScript.forEach((script, index) => {
      const image = generatedComics[script.id];
      if (image) {
        exportQueue.push({
          url: image,
          filename: `${String(index + 1).padStart(2, '0')}-${script.cut.toLowerCase().replace(/\s+/g, '-')}.png`,
        });
      }
    });

    if (!exportQueue.length) {
      alert(t('alerts.noExportableImages'));
      return;
    }

    exportQueue.forEach((item, index) => {
      window.setTimeout(() => downloadImage(item.url, item.filename), index * 250);
    });
  }, [generatedComics, generatedScript, t]);

  const hasExportableAssets = useMemo(
    () => completedCount > 0 || Boolean(characterDesignImage) || Object.keys(characterPortraits).length > 0,
    [characterDesignImage, characterPortraits, completedCount],
  );

  const handleExportZip = useCallback(async () => {
    setIsExporting(true);
    setIsExportMenuOpen(false);
    try {
      const encoder = new TextEncoder();
      const files: Array<{ name: string; data: Uint8Array }> = [];

      if (characterDesignImage) {
        files.push({
          name: '00-character-design-sheet.png',
          data: base64ToUint8Array(characterDesignImage),
        });
      }

      const portraitEntries = Object.entries(characterPortraits).filter(([key, value]) => Boolean(value) && !/#\d+$/.test(key));
      portraitEntries.forEach(([name, image], index) => {
        const safeName = name.replace(/[\\/:*?"<>|]+/g, '_').trim() || `character-${index + 1}`;
        files.push({
          name: `portraits/${String(index + 1).padStart(2, '0')}-${safeName}.png`,
          data: base64ToUint8Array(image),
        });
      });

      generatedScript.forEach((script, index) => {
        const image = generatedComics[script.id];
        if (image) {
          files.push({
            name: `${String(index + 1).padStart(2, '0')}-${script.cut.toLowerCase().replace(/\s+/g, '-')}.png`,
            data: base64ToUint8Array(image),
          });
        }
      });

      if (!files.length) {
        alert(t('alerts.noExportableImages'));
        return;
      }

      const outlineSections = [
        `# Story\n\n${storyInput || ''}`,
        displayCharacterDesign ? `## Characters\n\n${displayCharacterDesign}` : '',
        generatedScript.length
          ? `## Storyboard\n\n${generatedScript.map((s, idx) => `### ${s.cut} - ${s.title || getDefaultTitle(idx + 1)}\n\n${s.raw}`).join('\n\n')}`
          : '',
      ].filter(Boolean).join('\n\n---\n\n');
      files.unshift(
        { name: '00-story-outline.md', data: encoder.encode(outlineSections) },
        { name: '00-storyboard.json', data: encoder.encode(JSON.stringify(generatedScript, null, 2)) },
      );

      const zipBytes = createZipArchive(files);
      const blob = new Blob([zipBytes as BlobPart], { type: 'application/zip' });
      downloadBlob(blob, 'huiman-ark-comics.zip');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setIsExporting(false);
    }
  }, [characterDesignImage, characterPortraits, displayCharacterDesign, generatedComics, generatedScript, getDefaultTitle, storyInput, t]);

  const handleExportWebtoon = useCallback(async () => {
    setIsExporting(true);
    setIsExportMenuOpen(false);
    try {
      const items: Array<{ src: string }> = [];
      generatedScript.forEach((script) => {
        const image = generatedComics[script.id];
        if (image) {
          items.push({ src: image });
        }
      });

      if (!items.length) {
        alert(t('alerts.noExportableImages'));
        return;
      }

      const blobs = await stitchComicsToBlobs(items, {
        targetWidth: ratio === '9:16' ? 1080 : 1920,
        gap: 16,
      });
      blobs.forEach((blob, index) => {
        const filename = blobs.length > 1
          ? `huiman-ark-webtoon-strip-${String(index + 1).padStart(2, '0')}.png`
          : 'huiman-ark-webtoon-strip.png';
        window.setTimeout(() => downloadBlob(blob, filename), index * 300);
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setIsExporting(false);
    }
  }, [generatedComics, generatedScript, ratio, t]);

  const handleRegenerateCharacterSheet = useCallback(
    async () => {
      const state = useAppStore.getState();
      if (!getImageApiConfig(state).hasApiKey || (!displayCharacterDesign && !getTextApiConfig(state).hasApiKey)) {
        openApiSettings();
        return;
      }

      if (!generatedScript.length) {
        return;
      }

      setIsRegeneratingCharacterSheet(true);

      try {
        const selectedAnimeStyle = getAnimeStylePrompt(animeStyle, customAnimeStyle);
        const { characterText, characterNames: nextCharacterNames, characterImage } = await generateCharacterAssets({
          apiKey,
          storyInput,
          generatedScript,
          language,
          aspectRatio: ratio,
          animeStyle: selectedAnimeStyle,
          style,
          referenceImages,
          existingCharacterText: displayCharacterDesign || characterDesign,
        });

        setCharacterDesign(characterText);
        setCharacterDesignImage(characterImage);
        setCharacterNames(nextCharacterNames);
        setPendingComicId(null);
      } catch (error) {
        alert(error instanceof Error ? error.message : t('alerts.characterDesignFailed'));
      } finally {
        setIsRegeneratingCharacterSheet(false);
      }
    },
    [
      apiKey,
      animeStyle,
      characterDesign,
      customAnimeStyle,
      displayCharacterDesign,
      generatedScript,
      language,
      openApiSettings,
      ratio,
      referenceImages,
      setCharacterDesign,
      setCharacterDesignImage,
      setCharacterNames,
      setPendingComicId,
      storyInput,
      style,
      t,
    ],
  );

  const handleGenerateSinglePortrait = useCallback(
    async (profile: CharacterProfile) => {
      if (!getImageApiConfig(useAppStore.getState()).hasApiKey) {
        openApiSettings();
        return;
      }

      setGeneratingPortraits((prev) => ({ ...prev, [profile.name]: true }));
      try {
        const selectedAnimeStyle = getAnimeStylePrompt(animeStyle, customAnimeStyle);
        const { portraits, failures } = await generateCharacterPortraits({
          characterText: displayCharacterDesign || characterDesign || '',
          language,
          animeStyle: selectedAnimeStyle,
          style,
          sheetImage: characterDesignImage,
          referenceImages,
          targetProfiles: [{ profile, originalIndex: 0 }],
        });

        const portraitUrl =
          portraits[profile.name] ??
          portraits[`${profile.name}#0`] ??
          Object.values(portraits)[0];

        if (portraitUrl) {
          setCharacterPortrait(profile.name, portraitUrl);
        } else if (failures.length) {
          alert(failures.join('\n'));
        }
      } catch (err) {
        alert(err instanceof Error ? err.message : t('alerts.characterDesignFailed'));
      } finally {
        setGeneratingPortraits((prev) => ({ ...prev, [profile.name]: false }));
      }
    },
    [
      animeStyle,
      characterDesign,
      characterDesignImage,
      customAnimeStyle,
      displayCharacterDesign,
      language,
      openApiSettings,
      referenceImages,
      setCharacterPortrait,
      style,
      t,
    ],
  );

  const handleGenerateAllPortraits = useCallback(async () => {
    if (!characterProfiles.length) return;
    if (!getImageApiConfig(useAppStore.getState()).hasApiKey) {
      openApiSettings();
      return;
    }

    setIsGeneratingAllPortraits(true);
    try {
      const selectedAnimeStyle = getAnimeStylePrompt(animeStyle, customAnimeStyle);
      const { portraits, failures } = await generateCharacterPortraits({
        characterText: displayCharacterDesign || characterDesign || '',
        language,
        animeStyle: selectedAnimeStyle,
        style,
        sheetImage: characterDesignImage,
        referenceImages,
      });

      if (Object.keys(portraits).length > 0) {
        const normalizedPortraits: Record<string, string> = {};
        for (const [k, url] of Object.entries(portraits)) {
          const cleanName = k.replace(/#\d+$/, '');
          normalizedPortraits[cleanName] = url;
          normalizedPortraits[k] = url;
        }
        setCharacterPortraits({ ...characterPortraits, ...normalizedPortraits });
      }
      if (failures.length) {
        alert(`${t('alerts.portraitPartialFailed')}\n${failures.join('\n')}`);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : t('alerts.characterDesignFailed'));
    } finally {
      setIsGeneratingAllPortraits(false);
    }
  }, [
    animeStyle,
    characterDesign,
    characterDesignImage,
    characterPortraits,
    characterProfiles,
    customAnimeStyle,
    displayCharacterDesign,
    language,
    openApiSettings,
    referenceImages,
    setCharacterPortraits,
    style,
    t,
  ]);

  const failedScripts = useMemo(() => {
    return generatedScript.filter((script) => Boolean(generationErrors[script.id]));
  }, [generatedScript, generationErrors]);

  const unfinishedScripts = useMemo(() => {
    return generatedScript.filter((script) => !generatedComics[script.id]);
  }, [generatedComics, generatedScript]);

  const handleCancelGenerateAll = useCallback(() => {
    cancelGenerateAllRef.current = true;
    setIsCancellingAll(true);
  }, []);

  const runBatchScripts = useCallback(
    async (scriptsToRun: ScriptSegment[]) => {
      if (!scriptsToRun.length) {
        return;
      }

      if (!getImageApiConfig(useAppStore.getState()).hasApiKey) {
        openApiSettings();
        return;
      }

      const runId = useAppStore.getState().generationRunId;
      cancelGenerateAllRef.current = false;
      setIsCancellingAll(false);
      setIsGeneratingAll(true);
      setBoardStep('generating_comics');
      setPendingComicId(null);

      let hasError = false;

      for (let i = 0; i < scriptsToRun.length; i++) {
        if (cancelGenerateAllRef.current || isStaleRun(runId)) {
          break;
        }
        // Skip pages that finished meanwhile (e.g. started by hand from a card).
        if (scriptsToRun !== generatedScript && useAppStore.getState().generatedComics[scriptsToRun[i].id]) {
          continue;
        }
        const targetScript = scriptsToRun[i];
        const targetIndex = generatedScript.findIndex((s) => s.id === targetScript.id);
        setGeneratingAllIndex(targetIndex >= 0 ? targetIndex : i);
        try {
          await handleGenerateComic(targetScript, {
            silent: true,
            manageStep: false,
          });
        } catch {
          hasError = true;
        }
      }

      const wasCancelled = cancelGenerateAllRef.current || isStaleRun(runId);
      setGeneratingAllIndex(-1);
      setIsGeneratingAll(false);
      setIsCancellingAll(false);
      cancelGenerateAllRef.current = false;
      if (isStaleRun(runId)) return;

      const latestComics = useAppStore.getState().generatedComics;
      const allDoneNow = generatedScript.length > 0 && generatedScript.every((s) => Boolean(latestComics[s.id]));
      setBoardStep(!hasError && !wasCancelled && allDoneNow ? 'done' : 'characters_done');

      if (hasError && !wasCancelled) {
        alert(t('alerts.partialFailed'));
      }
    },
    [generatedScript, handleGenerateComic, openApiSettings, setBoardStep, setPendingComicId, t],
  );

  const handleGenerateAll = useCallback(async () => {
    await runBatchScripts(generatedScript);
  }, [generatedScript, runBatchScripts]);

  const handleContinueUnfinished = useCallback(async () => {
    await runBatchScripts(unfinishedScripts);
  }, [runBatchScripts, unfinishedScripts]);

  const handleRetryFailed = useCallback(async () => {
    await runBatchScripts(failedScripts);
  }, [failedScripts, runBatchScripts]);

  const imageApiReady = useAppStore((s) => getImageApiConfig(s).hasApiKey);

  useEffect(() => {
    if (currentStep !== 'generating_comics' || !pendingComicId) {
      autoRunRef.current = null;
      return;
    }

    if (!imageApiReady) {
      openApiSettings();
      return;
    }

    const runKey = pendingComicId;
    if (autoRunRef.current === runKey) {
      return;
    }

    autoRunRef.current = runKey;

    if (pendingComicId === '__all__') {
      handleGenerateAll().catch(() => undefined);
      return;
    }

    const targetScript = generatedScript.find((script) => script.id === pendingComicId);
    if (!targetScript) {
      setPendingComicId(null);
      setCurrentStep('characters_done');
      return;
    }

    handleGenerateComic(targetScript, { silent: true, manageStep: true }).catch(() => undefined);
  }, [
    currentStep,
    generatedScript,
    handleGenerateAll,
    handleGenerateComic,
    imageApiReady,
    openApiSettings,
    pendingComicId,
    setCurrentStep,
    setPendingComicId,
  ]);

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="shrink-0 border-b border-gray-100 px-5 py-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <span className="text-sm font-medium text-gray-700">
            {isGeneratingAll && generatingAllIndex >= 0
              ? t('progressGeneratingCurrent', { current: generatingAllIndex + 1, total: generatedScript.length })
              : currentStep === 'generating_comics' && !isAllCompleted
                ? t('progressGenerating', { completed: completedCount, total: generatedScript.length })
                : t('progressDone', { completed: completedCount, total: generatedScript.length })}
          </span>
          <span className="ml-2 text-xs text-gray-400">
            {hasCharacterReference ? t('withCharacterReference') : t('withoutCharacterReference')}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setCurrentStep('story_done')}
            className="px-2.5 py-1.5 rounded-md text-xs font-medium text-gray-500 hover:text-gray-800 hover:bg-gray-100 transition-colors flex items-center"
          >
            <ChevronLeft className="w-3.5 h-3.5 mr-1" />
            {t('backToScript')}
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsExportMenuOpen((prev) => !prev)}
              disabled={!hasExportableAssets || isExporting}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1 ${
                !hasExportableAssets || isExporting
                  ? 'text-gray-300 cursor-not-allowed'
                  : 'text-gray-700 border border-gray-200 hover:bg-gray-50 cursor-pointer'
              }`}
            >
              <Download className="w-3.5 h-3.5 text-gray-500" />
              <span>{isExporting ? t('exporting') : t('exportAll')}</span>
              <ChevronDown className="w-3 h-3 text-gray-400" />
            </button>

            {isExportMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsExportMenuOpen(false)}
                />
                <div className="absolute right-0 mt-1 w-44 bg-white border border-gray-200 rounded-lg shadow-lg z-50 py-1 text-xs">
                  <button
                    type="button"
                    onClick={handleExportZip}
                    className="w-full px-3 py-2 text-left text-gray-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{t('exportZip')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportWebtoon}
                    className="w-full px-3 py-2 text-left text-gray-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <FileImage className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{t('exportWebtoon')}</span>
                  </button>
                  <div className="border-t border-gray-100 my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      setIsExportMenuOpen(false);
                      handleExportAll();
                    }}
                    className="w-full px-3 py-2 text-left text-gray-500 hover:bg-gray-50 flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-gray-400" />
                    <span>{t('exportSingle')}</span>
                  </button>
                </div>
              </>
            )}
          </div>
          {failedScripts.length > 0 && !isGeneratingAll && (
            <button
              onClick={handleRetryFailed}
              className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 flex items-center"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1" />
              {t('retryFailed', { count: failedScripts.length })}
            </button>
          )}
          {isGeneratingAll ? (
            <button
              type="button"
              onClick={handleCancelGenerateAll}
              disabled={isCancellingAll}
              className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors bg-amber-500 hover:bg-amber-600 text-white flex items-center shadow-sm"
            >
              <Square className="w-3.5 h-3.5 mr-1 fill-current" />
              {isCancellingAll ? t('stopping') : t('stopGeneration')}
            </button>
          ) : (
            <>
              {completedCount > 0 && unfinishedScripts.length > 0 && (
                <button
                  type="button"
                  onClick={handleContinueUnfinished}
                  className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  {t('continueUnfinished', { count: unfinishedScripts.length })}
                </button>
              )}
              <button
                onClick={handleGenerateAll}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  completedCount > 0 && unfinishedScripts.length > 0
                    ? 'border border-gray-200 text-gray-700 hover:bg-gray-50'
                    : 'bg-indigo-600 text-white hover:bg-indigo-700'
                }`}
              >
                {t('generateAll')}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 bg-gray-50/40 space-y-4">
      <div className="grid grid-cols-1 gap-4">
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
          <div className="bg-gray-50/80 px-4 py-3 border-b border-gray-100 flex items-center">
            <Users className="w-4 h-4 text-gray-400 mr-2" />
            <h2 className="text-sm font-semibold text-gray-700">{t('referenceTitle')}</h2>
          </div>

          {characterProfiles.length > 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,420px)_minmax(0,1fr)] gap-0">
              <div className="bg-white p-4 lg:border-r border-gray-200">
                <div className="mb-3">
                  <h3 className="text-sm font-bold text-slate-800">{t('referenceTitle')}</h3>
                </div>
                {characterDesignImage ? (
                  <>
                    <div className="w-full rounded-lg bg-gray-100 border border-gray-200 overflow-hidden">
                      <img
                        src={characterDesignImage}
                        alt={t('referenceTitle')}
                        className="w-full cursor-zoom-in object-contain transition duration-300 hover:scale-[1.02]"
                        onClick={() => openLightbox(characterSheetPreviewItems, 0)}
                      />
                    </div>
                    <p className="mt-3 text-[12px] leading-6 text-slate-600">
                      {characterNames.length ? characterNames.join(' / ') : t('noCharacters')}
                    </p>
                    <div className="mt-5 grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={handleRegenerateCharacterSheet}
                        disabled={isRegeneratingCharacterSheet}
                        className={`h-10 rounded-lg text-sm font-medium flex items-center justify-center transition-colors ${
                          isRegeneratingCharacterSheet
                            ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                            : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        <RefreshCw
                          className={`w-4 h-4 mr-1.5 ${isRegeneratingCharacterSheet ? 'animate-spin' : ''}`}
                        />
                        {isRegeneratingCharacterSheet ? t('generating') : t('regenerate')}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadImage(characterDesignImage, 'character-design-sheet.png')}
                        className="h-10 rounded-lg text-sm font-medium flex items-center justify-center bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors"
                      >
                        <Download className="w-4 h-4 mr-1.5" />
                        {t('download')}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="min-h-64 rounded-lg bg-gray-50 border border-dashed border-gray-200 flex items-center justify-center text-[12px] text-gray-400">
                    {t('noCharacters')}
                  </div>
                )}
              </div>

              <div className="min-h-0 bg-white flex flex-col">
                <div className="px-4 py-2.5 bg-gray-50/70 border-b border-gray-100 flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-700">
                    {t('characterProfilesCount', { count: characterProfiles.length })}
                  </span>
                  <button
                    type="button"
                    onClick={handleGenerateAllPortraits}
                    disabled={isGeneratingAllPortraits}
                    className="px-2.5 py-1 rounded text-[11px] font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${isGeneratingAllPortraits ? 'animate-spin' : ''}`} />
                    <span>{isGeneratingAllPortraits ? t('generating') : t('generateAllPortraits')}</span>
                  </button>
                </div>
                <div className="max-h-[560px] overflow-y-auto divide-y divide-gray-100 flex-1">
                  {characterProfiles.map((profile, index) => {
                    const profileCardKey = `${profile.name}-${index}`;
                    const hasPortrait = Boolean(characterPortraits[profile.name]);
                    const isPortraitGenerating = Boolean(generatingPortraits[profile.name]);
                    const detailSections = [
                      { label: t('outfit'), value: profile.outfit },
                      { label: t('personality'), value: profile.personality },
                      { label: t('role'), value: profile.role },
                      { label: t('staging'), value: profile.staging },
                    ].filter((section) => section.value);

                    return (
                      <div key={profileCardKey} className="bg-white p-4">
                        <div className="flex items-start justify-between gap-3 mb-2">
                          <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-bold text-gray-800">{profile.name}</h4>
                            <p className="text-[12px] leading-5 text-gray-600 mt-0.5">
                              {profile.appearance || t('noDescription')}
                            </p>
                          </div>
                          <div className="shrink-0 flex flex-col items-center">
                            {hasPortrait ? (
                              <div className="relative group rounded-md overflow-hidden border border-indigo-200 w-14 h-20 bg-gray-50 shadow-sm">
                                <img
                                  src={characterPortraits[profile.name]}
                                  alt={profile.name}
                                  className="w-full h-full object-cover cursor-zoom-in transition-transform duration-200 group-hover:scale-105"
                                  onClick={() =>
                                    openLightbox(
                                      [
                                        {
                                          src: characterPortraits[profile.name],
                                          alt: profile.name,
                                          title: profile.name,
                                          subtitle: profile.role,
                                          downloadFilename: `${profile.name}-portrait.png`,
                                        },
                                      ],
                                      0,
                                    )
                                  }
                                />
                                <button
                                  type="button"
                                  onClick={() => handleGenerateSinglePortrait(profile)}
                                  disabled={isPortraitGenerating}
                                  className="absolute inset-x-0 bottom-0 py-0.5 bg-black/60 text-[10px] text-white opacity-0 group-hover:opacity-100 transition-opacity text-center cursor-pointer"
                                >
                                  {isPortraitGenerating ? '...' : t('regenerate')}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleGenerateSinglePortrait(profile)}
                                disabled={isPortraitGenerating}
                                className="px-2 py-1 rounded text-[11px] font-medium border border-indigo-200 text-indigo-600 hover:bg-indigo-50 transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 ${isPortraitGenerating ? 'animate-spin' : ''}`} />
                                <span>{isPortraitGenerating ? t('generating') : t('generatePortrait')}</span>
                              </button>
                            )}
                          </div>
                        </div>
                        {detailSections.length > 0 && (
                          <div className="mt-3 space-y-2">
                            {detailSections.map((section) => (
                              <section key={`${profile.name}-${section.label}`}>
                                <p className="text-[11px] font-medium text-gray-400 mb-0.5">{section.label}</p>
                                <p className="text-[12px] leading-5 text-gray-600">{section.value}</p>
                              </section>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 text-[12px] text-slate-700 whitespace-pre-wrap leading-6 tracking-[0.01em]">
              {displayCharacterDesign || t('noCharacterText')}
            </div>
          )}
        </div>
      </div>

      <div className={`grid gap-3 pb-4 ${ratio === '9:16' ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'}`}>
        {generatedScript.map((script, index) => {
          const generatedImage = generatedComics[script.id];
          const isGenerating = Boolean(generatingCuts[script.id]);
          const errorMessage = generationErrors[script.id];
          const isCurrentlyGenerating = isGeneratingAll && generatingAllIndex === index;
          const matchedCharacters = pickComicCharacterProfiles({
            characterDesign: displayCharacterDesign || characterDesign,
            cleanedSegmentRaw: script.raw,
            scene: script.scene,
            plot: script.plot,
            desc: script.desc,
            characterNames,
          }).map((m) => m.profile.name);
          const hasMatchedPortrait = matchedCharacters.some((name) => Boolean(characterPortraits[name]));

          return (
            <div
              key={script.id}
              className={`bg-white border rounded-md overflow-hidden flex flex-col transition-shadow ${
                isCurrentlyGenerating
                  ? 'border-indigo-300 ring-2 ring-indigo-100'
                  : 'border-gray-200'
              }`}
            >
              <div className={`w-full ${ratio === '9:16' ? 'aspect-[9/16]' : 'aspect-video'} bg-gray-100 border-b border-gray-100 overflow-hidden flex items-center justify-center`}>
                {generatedImage ? (
                  <img
                    src={generatedImage}
                    alt={t('comicAlt', { title: script.title || getDefaultTitle(index + 1) })}
                    className="h-full w-full cursor-zoom-in object-cover transition duration-300 hover:scale-[1.03]"
                    onClick={() => {
                      const previewIndex = generatedComicPreviewItems.findIndex((item) => item.src === generatedImage);
                      openLightbox(generatedComicPreviewItems, previewIndex >= 0 ? previewIndex : 0);
                    }}
                  />
                ) : errorMessage ? (
                  <div className="w-full h-full bg-red-50 text-red-500 flex flex-col items-center justify-center text-center px-5">
                    <p className="text-sm font-semibold">{t('generationFailed')}</p>
                    <p className="text-xs leading-5 mt-1 max-w-[240px] text-red-400">{errorMessage}</p>
                  </div>
                ) : (
                  <div className="text-center px-4">
                    <p className="text-xs text-gray-400">{t('notGeneratedYet')}</p>
                    <p className="text-[11px] text-gray-300 mt-1">{t('notGeneratedHint')}</p>
                  </div>
                )}
              </div>

              <div className="px-3 py-1.5 bg-gray-50/70 border-b border-gray-100 flex items-center justify-between text-[11px] gap-2">
                <div className="flex items-center gap-1 min-w-0 text-gray-500">
                  <Users className="w-3 h-3 text-gray-400 shrink-0" />
                  <span className="truncate">
                    {matchedCharacters.length ? matchedCharacters.join('、') : t('emptySceneBadge')}
                  </span>
                </div>
                {hasMatchedPortrait ? (
                  <span className="text-[10px] font-semibold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded shrink-0">
                    {t('badgePortraitRef')}
                  </span>
                ) : characterDesignImage ? (
                  <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                    {t('badgeSheetRef')}
                  </span>
                ) : referenceImages.length ? (
                  <span className="text-[10px] font-medium text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded shrink-0">
                    {t('badgeStyleRef')}
                  </span>
                ) : null}
              </div>

              <div className="px-3 py-2 border-b border-gray-100 flex justify-between items-center gap-2">
                <div className="flex items-center min-w-0 flex-1">
                  <span className="text-xs font-semibold text-gray-700 truncate">
                    {script.title || getDefaultTitle(index + 1)}
                  </span>
                  {!isGenerating && !isCurrentlyGenerating && (
                    <button
                      type="button"
                      onClick={() => {
                        if (editingScriptId === script.id) {
                          setEditingScriptId(null);
                        } else {
                          setEditingScriptId(script.id);
                          setDraftScriptRaw(script.raw);
                        }
                      }}
                      className="p-1 rounded text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors ml-1 shrink-0"
                      title={editingScriptId === script.id ? t('collapseDetails') : t('expandDetails')}
                      aria-label={editingScriptId === script.id ? t('collapseDetails') : t('expandDetails')}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <span className="text-[10px] text-gray-400 font-mono shrink-0">{script.cut}</span>
              </div>

              <div className="p-3 flex-1 overflow-y-auto max-h-[240px]">
                {editingScriptId === script.id ? (
                  <div className="space-y-2">
                    <textarea
                      value={draftScriptRaw}
                      onChange={(e) => setDraftScriptRaw(e.target.value)}
                      className="w-full h-32 p-2 text-[12px] text-gray-700 leading-5 border border-indigo-200 rounded-md bg-indigo-50/20 resize-none focus:outline-none focus:ring-1 focus:ring-indigo-400"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingScriptId(null)}
                        className="p-1 rounded text-gray-500 hover:bg-gray-100"
                        title={t('collapseDetails')}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const trimmedRaw = draftScriptRaw.trim();
                          const cleanedRaw = sanitizeStorySegmentText(trimmedRaw) || trimmedRaw;
                          updateScriptSegment(script.id, {
                            raw: cleanedRaw,
                            ...parseSegmentFields(cleanedRaw),
                          });
                          setEditingScriptId(null);
                        }}
                        className="px-2 py-0.5 rounded text-[11px] font-medium bg-indigo-600 text-white hover:bg-indigo-700 flex items-center"
                      >
                        <Check className="w-3 h-3 mr-1" />
                        {t('save')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-[13px] text-gray-700 whitespace-pre-wrap leading-6 tracking-[0.01em]">
                    {getSegmentDisplayContent(script.raw)}
                  </div>
                )}
              </div>

              <div className="px-3 py-2 border-t border-gray-100 flex items-center justify-between gap-2">
                {generatedImage ? (
                  <button
                    onClick={() =>
                      downloadImage(generatedImage, `${script.cut.toLowerCase().replace(/\s+/g, '-')}.png`)
                    }
                    className="text-[11px] font-medium flex items-center text-gray-500 hover:text-gray-800 transition-colors"
                  >
                    <Download className="w-3 h-3 mr-1" />
                    {t('download')}
                  </button>
                ) : (
                  <span />
                )}

                <button
                  onClick={() => handleGenerateComic(script, { manageStep: false })}
                  disabled={isGenerating || isGeneratingAll}
                  className={`px-3 py-1 rounded text-[11px] font-medium flex items-center transition-colors ${
                    isGenerating
                      ? 'text-gray-400 cursor-not-allowed'
                      : 'text-indigo-600 hover:bg-indigo-50'
                  }`}
                >
                  {isGenerating ? (
                    <>
                      <div className="w-3 h-3 border-2 border-indigo-200 border-t-indigo-500 rounded-full animate-spin mr-1" />
                      {t('generating')}
                    </>
                  ) : (
                    <>
                      <PlaySquare className="w-3 h-3 mr-1" />
                      {generatedImage ? t('regenerate') : t('generateComic')}
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      </div>

      <ImageLightbox
        isOpen={Boolean(lightboxState)}
        items={lightboxState?.items ?? []}
        activeIndex={lightboxState?.index ?? 0}
        labels={{
          close: t('lightbox.close'),
          previous: t('lightbox.previous'),
          next: t('lightbox.next'),
          zoomIn: t('lightbox.zoomIn'),
          zoomOut: t('lightbox.zoomOut'),
          reset: t('lightbox.reset'),
          download: t('download'),
          imageCounter: (current, total) => t('lightbox.imageCounter', { current, total }),
          keyboardHint: t('lightbox.keyboardHint'),
        }}
        onClose={() => setLightboxState(null)}
        onIndexChange={(index) => setLightboxState((prev) => (prev ? { ...prev, index } : prev))}
        onDownload={(item) => downloadImage(item.src, item.downloadFilename || 'image.png')}
      />
    </div>
  );
};
