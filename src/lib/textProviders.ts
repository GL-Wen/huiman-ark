// shortcut: providers use OpenAI compatibility; add Messages support when native Claude features are needed.
export const TEXT_PROVIDER_PRESETS = {
  volcengine: { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-1-lite-260915' },
  'volcengine-agent': { baseUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3', model: 'doubao-seed-2.1-lite' },
  'volcengine-coding': { baseUrl: 'https://ark.cn-beijing.volces.com/api/coding/v3', model: 'doubao-seed-2.1-lite' },
  aliyun: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  'aliyun-coding': { baseUrl: 'https://coding.dashscope.aliyuncs.com/v1', model: 'qwen3.7-plus' },
  claude: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-opus-5-5' },
} as const;

export const IMAGE_PROVIDER_PRESETS = {
  volcengine: { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seedream-5-0-flash-260915' },
  'volcengine-pro': { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seedream-5-0-pro-260628' },
  aliyun: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-image-2.1-pro' },
  'aliyun-3': { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-image-3.0-pro' },
} as const;

export type TextProvider = 'default' | keyof typeof TEXT_PROVIDER_PRESETS;
export type ImageProvider = 'default' | keyof typeof IMAGE_PROVIDER_PRESETS;

export interface TextProviderConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  workspaceId: string;
}
export type TextProviderConfigs = Record<Exclude<TextProvider, 'default'>, TextProviderConfig>;

export interface ImageProviderConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}
export type ImageProviderConfigs = Record<Exclude<ImageProvider, 'default'>, ImageProviderConfig>;

// Blank baseUrl/model means "use the preset", so preset updates reach every user instead of being frozen in storage.
export const createTextProviderConfigs = (): TextProviderConfigs => Object.fromEntries(
  Object.keys(TEXT_PROVIDER_PRESETS).map((provider) => [provider, { baseUrl: '', model: '', apiKey: '', workspaceId: '' }]),
) as TextProviderConfigs;

export const createImageProviderConfigs = (): ImageProviderConfigs => Object.fromEntries(
  Object.keys(IMAGE_PROVIDER_PRESETS).map((provider) => [provider, { baseUrl: '', model: '', apiKey: '' }]),
) as ImageProviderConfigs;

export const getTextApiConfig = (state: {
  textProvider: TextProvider;
  textProviderConfigs: TextProviderConfigs;
  apiBaseUrl: string;
  textModel: string;
  apiKey: string;
  hasDefaultApiKey: boolean;
}, apiKey = state.apiKey) => {
  if (state.textProvider === 'default') {
    return {
      baseUrl: state.apiBaseUrl.trim(), model: state.textModel.trim(), apiKey: apiKey.trim(),
      workspaceId: '', hasApiKey: Boolean(apiKey.trim() || state.hasDefaultApiKey),
    };
  }
  const config = state.textProviderConfigs[state.textProvider];
  const preset = TEXT_PROVIDER_PRESETS[state.textProvider];
  return {
    baseUrl: config.baseUrl.trim() || preset.baseUrl,
    model: config.model.trim() || preset.model,
    apiKey: config.apiKey.trim(),
    workspaceId: config.workspaceId.trim(),
    hasApiKey: Boolean(config.apiKey.trim()),
  };
};

export const getImageApiConfig = (state: {
  imageProvider: ImageProvider;
  imageProviderConfigs: ImageProviderConfigs;
  imageApiBaseUrl: string;
  imageModel: string;
  imageApiKey: string;
  hasDefaultApiKey: boolean;
}) => {
  if (state.imageProvider === 'default') {
    const apiKey = state.imageApiKey.trim();
    return {
      baseUrl: state.imageApiBaseUrl.trim(),
      model: state.imageModel.trim(),
      apiKey,
      hasApiKey: Boolean(apiKey || state.hasDefaultApiKey),
    };
  }
  const config = state.imageProviderConfigs[state.imageProvider];
  const preset = IMAGE_PROVIDER_PRESETS[state.imageProvider];
  return {
    baseUrl: config.baseUrl.trim() || preset.baseUrl,
    model: config.model.trim() || preset.model,
    apiKey: config.apiKey.trim(),
    hasApiKey: Boolean(config.apiKey.trim()),
  };
};
