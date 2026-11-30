import React from 'react';
import { useTranslations } from 'next-intl';
import { useAppStore } from '../../store';
import {
  generateCharacterAssets,
  parseSegmentFields,
  sanitizeStorySegmentText,
} from '../../api/llm';
import { Users, FastForward, PlaySquare, Pencil } from 'lucide-react';
import { SegmentEditDialog, type SegmentEditDraft } from './SegmentEditDialog';
import { getAnimeStylePrompt } from '../../lib/animeStyles';
import { getImageApiConfig, getTextApiConfig } from '../../lib/textProviders.ts';

const getSegmentDisplayContent = (raw: string) => sanitizeStorySegmentText(raw);
export const StoryScriptBoard: React.FC = () => {
  const [isGeneratingCharacters, setIsGeneratingCharacters] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const t = useTranslations('StoryBoard');
  const {
    generatedScript,
    updateScriptSegment,
    setCurrentStep,
    apiKey,
    openApiSettings,
    ratio,
    language,
    animeStyle,
    customAnimeStyle,
    style,
    storyInput,
    referenceImages,
    setCharacterDesign,
    setCharacterDesignImage,
    setCharacterNames,
    setCharacterPortraits,
    setPendingComicId,
  } = useAppStore();
  const getDefaultTitle = React.useCallback((index: number) => t('defaultSegmentTitle', { index }), [t]);

  // Meta-text blocks are filtered once when the script is parsed. Re-filtering here used to delete
  // user-edited segments and renumber the rest, which shifted every generated comic onto the wrong cut.

  const handleGenerateCharacters = async () => {
    const state = useAppStore.getState();
    if (!getImageApiConfig(state).hasApiKey || !getTextApiConfig(state).hasApiKey) {
      openApiSettings();
      return;
    }

    // The previous character sheet stays until the new one arrives, so a failure loses nothing.
    setIsGeneratingCharacters(true);
    setCurrentStep('generating_characters');

    try {
      const selectedAnimeStyle = getAnimeStylePrompt(animeStyle, customAnimeStyle);
      const { characterText, characterNames, characterImage } = await generateCharacterAssets({
        apiKey,
        storyInput,
        generatedScript,
        language,
        aspectRatio: ratio,
        animeStyle: selectedAnimeStyle,
        style,
        referenceImages,
      });

      setCharacterDesign(characterText);
      setCharacterDesignImage(characterImage);
      setCharacterNames(characterNames);
      setPendingComicId(null);

      setCurrentStep('characters_done');
    } catch (error) {
      alert(error instanceof Error ? error.message : t('alerts.generateCharactersFailed'));
      setCurrentStep('story_done');
    } finally {
      setIsGeneratingCharacters(false);
    }
  };

  const handleSkipToComics = () => {
    if (!getImageApiConfig(useAppStore.getState()).hasApiKey) {
      openApiSettings();
      return;
    }

    setCharacterDesign(null);
    setCharacterDesignImage(null);
    setCharacterNames([]);
    setCharacterPortraits({});
    setPendingComicId('__all__');
    setCurrentStep('generating_comics');
  };

  const handleGenerateSingleComic = (scriptId: string) => {
    if (!getImageApiConfig(useAppStore.getState()).hasApiKey) {
      openApiSettings();
      return;
    }

    setPendingComicId(scriptId);
    setCurrentStep('generating_comics');
  };

  const editingIndex = editingId ? generatedScript.findIndex((script) => script.id === editingId) : -1;
  const editingScript = editingIndex >= 0 ? generatedScript[editingIndex] : null;

  const handleSaveEdit = (scriptId: string, { title, raw }: SegmentEditDraft) => {
    const trimmedRaw = raw.trim();
    if (!trimmedRaw) return;
    const cleanedRaw = sanitizeStorySegmentText(trimmedRaw) || trimmedRaw;
    updateScriptSegment(scriptId, {
      title: title.trim(),
      raw: cleanedRaw,
      ...parseSegmentFields(cleanedRaw),
    });
    setEditingId(null);
  };

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="shrink-0 border-b border-gray-100 px-5 py-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <span className="text-sm font-semibold text-gray-800">{t('title')}</span>
          <span className="ml-2 text-xs text-gray-400">{t('subtitle', { count: generatedScript.length })}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleSkipToComics}
            disabled={isGeneratingCharacters}
            className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center transition-colors ${
              isGeneratingCharacters
                ? 'text-gray-400 cursor-not-allowed'
                : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
            }`}
          >
            <FastForward className="w-3.5 h-3.5 mr-1.5" />
            {t('skipToComics')}
          </button>
          <button
            onClick={handleGenerateCharacters}
            disabled={isGeneratingCharacters}
            className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center transition-colors ${
              isGeneratingCharacters
                ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                : 'bg-indigo-600 text-white hover:bg-indigo-700'
            }`}
          >
            <Users className="w-3.5 h-3.5 mr-1.5" />
            {isGeneratingCharacters ? t('generatingCharacters') : t('generateCharacters')}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 bg-gray-50/40">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] justify-items-start gap-3 pb-6 content-start">
          {generatedScript.map((script, index) => {
            const currentTitle = script.title || getDefaultTitle(index + 1);

            return (
              <div
                key={script.id}
                className="w-full min-w-0 max-w-[300px] bg-white border border-gray-200 hover:border-gray-300 rounded-md overflow-hidden flex flex-col h-[380px] transition-all"
              >
                <div className="px-3 py-2 border-b border-gray-100 flex justify-between items-center gap-2">
                  <div className="flex items-center min-w-0 flex-1">
                    <span className="text-xs font-semibold text-gray-700 truncate" title={currentTitle}>
                      {currentTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingId(script.id)}
                      disabled={isGeneratingCharacters}
                      className="p-1 rounded text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors ml-1 shrink-0"
                      title={t('edit')}
                      aria-label={t('edit')}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>
                  <span className="text-[10px] text-gray-400 font-mono shrink-0">{script.cut}</span>
                </div>

                <div
                  className="p-3 flex-1 overflow-y-auto cursor-text"
                  onDoubleClick={() => !isGeneratingCharacters && setEditingId(script.id)}
                  title={t('editDoubleClickHint')}
                >
                  <div className="text-[13px] text-gray-700 whitespace-pre-wrap leading-6 tracking-[0.01em]">
                    {getSegmentDisplayContent(script.raw)}
                  </div>
                </div>

                <div className="px-3 py-2 border-t border-gray-100 flex justify-between items-center">
                  <button
                    type="button"
                    onClick={() => setEditingId(script.id)}
                    disabled={isGeneratingCharacters}
                    className="text-[11px] font-medium text-gray-400 hover:text-indigo-600 flex items-center transition-colors"
                  >
                    <Pencil className="w-3 h-3 mr-1" />
                    {t('edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGenerateSingleComic(script.id)}
                    disabled={isGeneratingCharacters}
                    className={`px-3 py-1 rounded text-[11px] font-medium flex items-center transition-colors ${
                      isGeneratingCharacters
                        ? 'text-gray-400 cursor-not-allowed'
                        : 'text-indigo-600 hover:bg-indigo-50'
                    }`}
                  >
                    <PlaySquare className="w-3 h-3 mr-1" />
                    {t('generateCurrentPage')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {editingScript && (
        <SegmentEditDialog
          key={editingScript.id}
          cut={editingScript.cut}
          initialTitle={editingScript.title || getDefaultTitle(editingIndex + 1)}
          initialRaw={editingScript.raw}
          onSave={(draft) => handleSaveEdit(editingScript.id, draft)}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
};
