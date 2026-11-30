import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  createImageProviderConfigs,
  createTextProviderConfigs,
  IMAGE_PROVIDER_PRESETS,
  TEXT_PROVIDER_PRESETS,
  type ImageProvider,
  type ImageProviderConfigs,
  type TextProvider,
  type TextProviderConfigs,
} from '../lib/textProviders.ts';

export type Step =
  | 'initial'
  | 'generating_story'
  | 'story_done'
  | 'generating_characters'
  | 'characters_done'
  | 'generating_comics'
  | 'done';

export interface ScriptSegment {
  id: string;
  title: string;
  cut: string;
  scene: string;
  plot: string;
  desc: string;
  raw: string;
}

export interface GeneratedComicMap {
  [scriptId: string]: string;
}

export interface AiDefaultConfig {
  baseUrl: string;
  textModel: string;
  imageModel: string;
  hasApiKey: boolean;
}

interface AppState {
  textProvider: TextProvider;
  textProviderConfigs: TextProviderConfigs;
  setTextApiSettings: (provider: TextProvider, configs: TextProviderConfigs) => void;
  imageProvider: ImageProvider;
  imageProviderConfigs: ImageProviderConfigs;
  setImageApiSettings: (provider: ImageProvider, configs: ImageProviderConfigs) => void;
  rememberApiKey: boolean;
  setRememberApiKey: (remember: boolean) => void;
  apiKey: string;
  setApiKey: (key: string) => void;
  apiBaseUrl: string;
  setApiBaseUrl: (baseUrl: string) => void;
  imageApiKey: string;
  setImageApiKey: (key: string) => void;
  imageApiBaseUrl: string;
  setImageApiBaseUrl: (baseUrl: string) => void;
  textModel: string;
  setTextModel: (model: string) => void;
  imageModel: string;
  setImageModel: (model: string) => void;
  defaultApiBaseUrl: string;
  defaultTextModel: string;
  defaultImageModel: string;
  hasDefaultApiKey: boolean;
  setAiDefaults: (config: AiDefaultConfig) => void;
  resetApiOverrides: () => void;
  isApiSettingsOpen: boolean;
  openApiSettings: () => void;
  closeApiSettings: () => void;

  isSidebarCollapsed: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;

  storyInput: string;
  setStoryInput: (story: string) => void;
  language: string;
  setLanguage: (lang: string) => void;
  paragraphCount: string;
  setParagraphCount: (count: string) => void;
  customParagraphCount: string;
  setCustomParagraphCount: (count: string) => void;
  panelsPerParagraph: string;
  setPanelsPerParagraph: (count: string) => void;
  ratio: '16:9' | '9:16';
  setRatio: (ratio: '16:9' | '9:16') => void;
  animeStyle: string;
  setAnimeStyle: (style: string) => void;
  customAnimeStyle: string;
  setCustomAnimeStyle: (style: string) => void;
  style: string;
  setStyle: (style: string) => void;
  referenceImages: string[];
  setReferenceImages: (images: string[]) => void;

  currentStep: Step;
  setCurrentStep: (step: Step) => void;

  generatedScript: ScriptSegment[];
  setGeneratedScript: (script: ScriptSegment[]) => void;
  updateScriptSegment: (scriptId: string, updates: Partial<ScriptSegment>) => void;

  characterDesign: string | null;
  setCharacterDesign: (design: string | null) => void;

  characterDesignImage: string | null;
  setCharacterDesignImage: (image: string | null) => void;

  characterNames: string[];
  setCharacterNames: (names: string[]) => void;

  characterPortraits: Record<string, string>;
  setCharacterPortrait: (name: string, image: string) => void;
  setCharacterPortraits: (portraits: Record<string, string>) => void;

  generatedComics: GeneratedComicMap;
  setGeneratedComics: (comics: GeneratedComicMap) => void;
  setGeneratedComic: (scriptId: string, image: string) => void;

  pendingComicId: string | null;
  setPendingComicId: (scriptId: string | null) => void;

  // Bumped whenever the current story is replaced, so in-flight generations for the old story can
  // tell their results are stale and drop them instead of writing into the new story.
  generationRunId: number;
  bumpGenerationRun: () => void;

  clearHistory: () => void;
}

const isValidPanelsRange = (value: string) => {
  const match = value.match(/^(\d+)~(\d+)$/);
  return Boolean(match && Number(match[1]) >= 1 && Number(match[2]) >= Number(match[1]));
};

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      textProvider: 'default',
      textProviderConfigs: createTextProviderConfigs(),
      setTextApiSettings: (textProvider, textProviderConfigs) => set({ textProvider, textProviderConfigs }),
      imageProvider: 'default',
      imageProviderConfigs: createImageProviderConfigs(),
      setImageApiSettings: (imageProvider, imageProviderConfigs) => set({ imageProvider, imageProviderConfigs }),
      rememberApiKey: false,
      setRememberApiKey: (rememberApiKey) => set({ rememberApiKey }),
      apiKey: '',
      setApiKey: (key) => set({ apiKey: key }),
      apiBaseUrl: '',
      setApiBaseUrl: (apiBaseUrl) => set({ apiBaseUrl }),
      imageApiKey: '',
      setImageApiKey: (imageApiKey) => set({ imageApiKey }),
      imageApiBaseUrl: '',
      setImageApiBaseUrl: (imageApiBaseUrl) => set({ imageApiBaseUrl }),
      textModel: '',
      setTextModel: (textModel) => set({ textModel }),
      imageModel: '',
      setImageModel: (imageModel) => set({ imageModel }),
      defaultApiBaseUrl: 'https://api.antmoo.cc',
      defaultTextModel: 'claude-opus-5-5',
      defaultImageModel: 'gpt-image-2',
      hasDefaultApiKey: false,
      setAiDefaults: (config) => set({
        defaultApiBaseUrl: config.baseUrl,
        defaultTextModel: config.textModel,
        defaultImageModel: config.imageModel,
        hasDefaultApiKey: config.hasApiKey,
      }),
      resetApiOverrides: () => set({
        apiBaseUrl: '', textModel: '', imageModel: '', apiKey: '', imageApiBaseUrl: '', imageApiKey: '', rememberApiKey: false,
        textProvider: 'default', textProviderConfigs: createTextProviderConfigs(),
        imageProvider: 'default', imageProviderConfigs: createImageProviderConfigs(),
      }),
      isApiSettingsOpen: false,
      openApiSettings: () => set({ isApiSettingsOpen: true }),
      closeApiSettings: () => set({ isApiSettingsOpen: false }),

      isSidebarCollapsed: false,
      toggleSidebar: () => set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),
      setSidebarCollapsed: (isSidebarCollapsed) => set({ isSidebarCollapsed }),

      storyInput: '',
      setStoryInput: (story) => set({ storyInput: story }),
      language: '',
      setLanguage: (lang) => set({ language: lang }),
      paragraphCount: 'auto',
      setParagraphCount: (count) => set({ paragraphCount: count }),
      customParagraphCount: '10',
      setCustomParagraphCount: (customParagraphCount) => set({ customParagraphCount }),
      panelsPerParagraph: '3~6',
      setPanelsPerParagraph: (panelsPerParagraph) => set({ panelsPerParagraph }),
      ratio: '16:9',
      setRatio: (ratio) => set({ ratio }),
      animeStyle: 'guofeng',
      setAnimeStyle: (animeStyle) => set({ animeStyle }),
      customAnimeStyle: '',
      setCustomAnimeStyle: (customAnimeStyle) => set({ customAnimeStyle }),
      style: '',
      setStyle: (style) => set({ style }),
      referenceImages: [],
      setReferenceImages: (images) => set({ referenceImages: images }),

      currentStep: 'initial',
      setCurrentStep: (step) => set({ currentStep: step }),

      generatedScript: [],
      setGeneratedScript: (script) => set({ generatedScript: script }),
      updateScriptSegment: (scriptId, updates) =>
        set((state) => ({
          generatedScript: state.generatedScript.map((segment) =>
            segment.id === scriptId ? { ...segment, ...updates } : segment,
          ),
        })),

      characterDesign: null,
      setCharacterDesign: (design) => set({ characterDesign: design }),

      characterDesignImage: null,
      setCharacterDesignImage: (image) => set({ characterDesignImage: image }),

      characterNames: [],
      setCharacterNames: (names) => set({ characterNames: names }),

      characterPortraits: {},
      setCharacterPortrait: (name, image) =>
        set((state) => ({
          characterPortraits: {
            ...state.characterPortraits,
            [name]: image,
          },
        })),
      setCharacterPortraits: (portraits) => set({ characterPortraits: portraits }),

      generatedComics: {},
      setGeneratedComics: (comics) => set({ generatedComics: comics }),
      setGeneratedComic: (scriptId, image) =>
        set((state) => ({
          generatedComics: {
            ...state.generatedComics,
            [scriptId]: image,
          },
        })),

      pendingComicId: null,
      setPendingComicId: (scriptId) => set({ pendingComicId: scriptId }),

      generationRunId: 0,
      bumpGenerationRun: () => set((state) => ({ generationRunId: state.generationRunId + 1 })),

      clearHistory: () =>
        set((state) => ({
          generationRunId: state.generationRunId + 1,
          storyInput: '',
          paragraphCount: 'auto',
          customParagraphCount: '10',
          panelsPerParagraph: '3~6',
          ratio: '16:9',
          animeStyle: 'guofeng',
          customAnimeStyle: '',
          style: '',
          referenceImages: [],
          currentStep: 'initial',
          generatedScript: [],
          characterDesign: null,
          characterDesignImage: null,
          characterNames: [],
          characterPortraits: {},
          generatedComics: {},
          pendingComicId: null,
        })),
    }),
    {
      name: 'huiman-ark-storage',
      // Restore only current preferences; ignore saved credentials and obsolete settings.
      merge: (persistedState, currentState) => {
        const saved = persistedState as Partial<AppState> | undefined;
        const rememberApiKey = saved?.rememberApiKey === true;
        const textProviderConfigs = createTextProviderConfigs();
        for (const provider of Object.keys(TEXT_PROVIDER_PRESETS) as Array<keyof TextProviderConfigs>) {
          const config = saved?.textProviderConfigs?.[provider];
          for (const field of ['baseUrl', 'model', 'workspaceId'] as const) {
            if (typeof config?.[field] === 'string') textProviderConfigs[provider][field] = config[field];
          }
          // Older versions stored copies of the preset; treat those as "use the preset".
          for (const field of ['baseUrl', 'model'] as const) {
            if (textProviderConfigs[provider][field].trim() === TEXT_PROVIDER_PRESETS[provider][field]) textProviderConfigs[provider][field] = '';
          }
          if (rememberApiKey && typeof config?.apiKey === 'string') {
            textProviderConfigs[provider].apiKey = config.apiKey;
          }
        }
        const imageProviderConfigs = createImageProviderConfigs();
        for (const provider of Object.keys(IMAGE_PROVIDER_PRESETS) as Array<keyof ImageProviderConfigs>) {
          const config = saved?.imageProviderConfigs?.[provider];
          for (const field of ['baseUrl', 'model'] as const) {
            if (typeof config?.[field] === 'string') imageProviderConfigs[provider][field] = config[field];
            if (imageProviderConfigs[provider][field].trim() === IMAGE_PROVIDER_PRESETS[provider][field]) imageProviderConfigs[provider][field] = '';
          }
          if (rememberApiKey && typeof config?.apiKey === 'string') {
            imageProviderConfigs[provider].apiKey = config.apiKey;
          }
        }
        return {
          ...currentState,
          rememberApiKey,
          textProvider: saved?.textProvider && Object.keys(TEXT_PROVIDER_PRESETS).includes(saved.textProvider) ? saved.textProvider : 'default',
          textProviderConfigs,
          imageProvider: saved?.imageProvider && Object.keys(IMAGE_PROVIDER_PRESETS).includes(saved.imageProvider) ? saved.imageProvider : 'default',
          imageProviderConfigs,
          apiBaseUrl: typeof saved?.apiBaseUrl === 'string' ? saved.apiBaseUrl : '',
          textModel: typeof saved?.textModel === 'string' ? saved.textModel : '',
          imageModel: typeof saved?.imageModel === 'string' ? saved.imageModel : '',
          // Before text and image were configured separately, the image endpoint followed apiBaseUrl/apiKey.
          imageApiBaseUrl: typeof saved?.imageApiBaseUrl === 'string'
            ? saved.imageApiBaseUrl
            : typeof saved?.apiBaseUrl === 'string' ? saved.apiBaseUrl : '',
          language: saved?.language ?? currentState.language,
          paragraphCount: saved?.paragraphCount ?? currentState.paragraphCount,
          customParagraphCount: saved?.customParagraphCount ?? currentState.customParagraphCount,
          panelsPerParagraph: typeof saved?.panelsPerParagraph === 'string' && isValidPanelsRange(saved.panelsPerParagraph)
            ? saved.panelsPerParagraph
            : currentState.panelsPerParagraph,
          ratio: saved?.ratio ?? currentState.ratio,
          animeStyle: saved?.animeStyle ?? currentState.animeStyle,
          customAnimeStyle: saved?.customAnimeStyle ?? currentState.customAnimeStyle,
          style: saved?.style ?? currentState.style,
          apiKey: rememberApiKey && typeof saved?.apiKey === 'string' ? saved.apiKey : '',
          imageApiKey: !rememberApiKey ? '' : typeof saved?.imageApiKey === 'string'
            ? saved.imageApiKey
            : typeof saved?.apiKey === 'string' ? saved.apiKey : '',
        };
      },
      partialize: (state) => ({
        ...(state.rememberApiKey ? { rememberApiKey: true, apiKey: state.apiKey, imageApiKey: state.imageApiKey } : {}),
        textProvider: state.textProvider,
        textProviderConfigs: Object.fromEntries(Object.entries(state.textProviderConfigs).map(([provider, config]) => [provider, {
          baseUrl: config.baseUrl,
          model: config.model,
          workspaceId: config.workspaceId,
          ...(state.rememberApiKey && config.apiKey ? { apiKey: config.apiKey } : {}),
        }])),
        imageProvider: state.imageProvider,
        imageProviderConfigs: Object.fromEntries(Object.entries(state.imageProviderConfigs).map(([provider, config]) => [provider, {
          baseUrl: config.baseUrl,
          model: config.model,
          ...(state.rememberApiKey && config.apiKey ? { apiKey: config.apiKey } : {}),
        }])),
        apiBaseUrl: state.apiBaseUrl,
        textModel: state.textModel,
        imageModel: state.imageModel,
        imageApiBaseUrl: state.imageApiBaseUrl,
        language: state.language,
        paragraphCount: state.paragraphCount,
        customParagraphCount: state.customParagraphCount,
        panelsPerParagraph: state.panelsPerParagraph,
        ratio: state.ratio,
        animeStyle: state.animeStyle,
        customAnimeStyle: state.customAnimeStyle,
        style: state.style,
      }),
    },
  ),
);
