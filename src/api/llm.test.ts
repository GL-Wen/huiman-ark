import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

test('browser requests carry user overrides and omit empty fields for server defaults', async () => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setTimeout,
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    },
  });
  const calls: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    return Response.json(url.endsWith('/image') ? { imageUrl: 'data:image/png;base64,aW1hZ2U=' } : { content: 'A story' });
  });

  try {
    const { useAppStore } = await import('../store/index.ts');
    const { generateContent, generateImage } = await import('./llm.ts');
    useAppStore.getState().setApiBaseUrl(' https://user-provider.example ');
    useAppStore.getState().setTextModel(' user-text-model ');
    useAppStore.getState().setImageModel(' user-image-model ');
    useAppStore.getState().setImageApiBaseUrl(' https://user-image.example ');
    useAppStore.getState().setImageApiKey(' image-key ');

    assert.equal(await generateContent(' user-key ', 'Story prompt', 'Write'), 'A story');
    assert.equal(calls[0].url, '/api/ai/chat');
    assert.equal(calls[0].headers.get('Authorization'), 'Bearer user-key');
    assert.deepEqual(calls[0].body, {
      prompt: 'Story prompt', systemPrompt: 'Write', baseUrl: 'https://user-provider.example', model: 'user-text-model',
    });

    assert.equal(await generateImage('Draw'), 'data:image/png;base64,aW1hZ2U=');
    assert.equal(calls[1].url, '/api/ai/image');
    // Image settings are independent of the text endpoint and key.
    assert.equal(calls[1].body.baseUrl, 'https://user-image.example');
    assert.equal(calls[1].body.model, 'user-image-model');
    assert.equal(calls[1].headers.get('Authorization'), 'Bearer image-key');
    assert.equal('apiKey' in calls[1].body, false);

    useAppStore.getState().resetApiOverrides();
    await generateContent('', 'Story prompt', 'Write');
    await generateImage('Draw');
    for (const call of calls.slice(2)) {
      assert.equal(call.headers.has('Authorization'), false);
      assert.equal('baseUrl' in call.body, false);
      assert.equal('model' in call.body, false);
    }

    const { createTextProviderConfigs, getTextApiConfig, TEXT_PROVIDER_PRESETS } = await import('../lib/textProviders.ts');
    const configs = createTextProviderConfigs();
    for (const [provider, config] of Object.entries(configs)) {
      config.apiKey = `${provider}-key`;
      if (provider === 'claude') config.workspaceId = 'wrkspc_browser';
    }
    useAppStore.getState().setImageApiBaseUrl('https://image-provider.example');
    useAppStore.getState().setImageApiKey('image-provider-key');
    useAppStore.getState().setImageModel('image-only-model');
    for (const provider of Object.keys(configs) as Array<keyof typeof configs>) {
      useAppStore.getState().setTextApiSettings(provider, configs);
      await generateContent('image-provider-key', 'Story prompt', 'Write');
      const call = calls[calls.length - 1];
      assert.equal(call.headers.get('Authorization'), `Bearer ${provider}-key`);
      assert.equal(call.body.baseUrl, TEXT_PROVIDER_PRESETS[provider].baseUrl);
      assert.equal(call.body.model, TEXT_PROVIDER_PRESETS[provider].model);
      assert.equal(call.body.provider, provider);
      assert.equal(call.body.workspaceId, provider === 'claude' ? 'wrkspc_browser' : undefined);
    }
    await generateImage('Draw');
    const imageCall = calls[calls.length - 1];
    assert.equal(imageCall.body.baseUrl, 'https://image-provider.example');
    assert.equal(imageCall.body.model, 'image-only-model');
    assert.equal(imageCall.headers.get('Authorization'), 'Bearer image-provider-key');
    assert.equal('provider' in imageCall.body, false);

    useAppStore.getState().setTextApiSettings('claude', createTextProviderConfigs());
    useAppStore.getState().setAiDefaults({ baseUrl: 'https://server.example', textModel: 'server-text', imageModel: 'server-image', hasApiKey: true });
    assert.equal(getTextApiConfig(useAppStore.getState()).hasApiKey, false);
    const callCount = calls.length;
    await assert.rejects(generateContent('image-provider-key', 'Story prompt', 'Write'), /API Key/);
    assert.equal(calls.length, callCount);
  } finally {
    mock.restoreAll();
    Reflect.deleteProperty(globalThis, 'window');
  }
});

test('generateCharacterPortraits produces portraits keyed by character name and original index', async () => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setTimeout,
      clearTimeout,
    },
  });

  mock.method(globalThis, 'fetch', async () => {
    return Response.json({ imageUrl: 'data:image/png;base64,mockPortrait' });
  });

  try {
    const { generateCharacterPortraits } = await import('./llm.ts');
    const result = await generateCharacterPortraits({
      characterText: '',
      language: 'zh',
      animeStyle: '日系二次元',
      style: '精致',
      sheetImage: 'data:image/png;base64,sheet',
      targetProfiles: [
        {
          profile: {
            name: '艾尔',
            appearance: '少年剑士',
            outfit: '披风',
            personality: '勇敢',
            role: '主角',
            staging: '站立',
            raw: '艾尔设定',
          },
          originalIndex: 0,
        },
      ],
    });

    assert.equal(result.failures.length, 0);
    assert.equal(result.portraits['艾尔'], 'data:image/png;base64,mockPortrait');
    assert.equal(result.portraits['艾尔#0'], 'data:image/png;base64,mockPortrait');
  } finally {
    mock.restoreAll();
    Reflect.deleteProperty(globalThis, 'window');
  }
});

test('getMaxReferenceImages caps Qwen 3.0 at 3 and parseSegmentFields extracts updated fields', async () => {
  const { getMaxReferenceImages, parseSegmentFields, buildComicPagePrompt } = await import('./llm.ts');
  assert.equal(getMaxReferenceImages('qwen-image-3.0-pro'), 3);
  assert.equal(getMaxReferenceImages('qwen-image-2.1-pro'), 6);
  assert.equal(getMaxReferenceImages('doubao-seedream-5-0-flash-260915'), 6);

  const parsed = parseSegmentFields('场景：荒野客栈\n情节概述：雪夜偶遇\n画面描述：灯火摇曳\n本段落漫画分格建议：\n- 第1格：推门');
  assert.deepEqual(parsed, { scene: '荒野客栈', plot: '雪夜偶遇', desc: '灯火摇曳' });

  const prompt = buildComicPagePrompt({
    segment: { id: 'cut-1', title: '开场', cut: 'Cut 1', ...parsed, raw: '场景：荒野客栈' },
    storyInput: '故事',
    characterDesign: null,
    characterNames: [],
    language: '中文（简体）',
    aspectRatio: '16:9',
    animeStyle: '国风',
    style: '',
    characterReferenceMode: 'none',
    portraitNames: [],
    panelsPerParagraph: '4~5',
  });
  assert.match(prompt, /4~5 个分格/);
});

test('dialogue dedup keeps apostrophes intact and keeps the copy inside the panel', async () => {
  const { buildComicPagePrompt } = await import('./llm.ts');
  const raw = [
    '场景：Rooftop',
    '画面描述：Kai shouts "I can\'t go, it\'s over" at the sky.',
    '- 第1格：Kai: "I can\'t go, it\'s over" (close-up), wind blowing hard.',
    '- 第2格：Mia: "Don\'t say that" softly. Kai\'s cat and Mia\'s dog watch.',
    '- 第3格：Kai\'s cat and Mia\'s dog run.',
  ].join('\n');
  const prompt = buildComicPagePrompt({
    segment: { id: 'cut-1', title: 'T', cut: 'Cut 1', scene: '', plot: '', desc: '', raw },
    storyInput: 's', characterDesign: null, characterNames: [], language: 'English', aspectRatio: '16:9',
    animeStyle: 'x', style: '', characterReferenceMode: 'none', portraitNames: [],
  });
  assert.match(prompt, /- 第1格：Kai: "I can't go, it's over" \(close-up\), wind blowing hard\./);
  assert.match(prompt, /画面描述：Kai shouts at the sky\./);
  assert.match(prompt, /- 第3格：Kai's cat and Mia's dog run\./);
});

test('character matching works for kana, Hangul and kanji names', async () => {
  const { pickComicCharacterProfiles } = await import('./llm.ts');
  const names = ['ユウキ', 'ハルカ', 'ソウタ', 'メイ', '지우', '沈砚秋', 'Kai'];
  const design = names.map((name) => `【角色名称】${name}\n【外貌】x\n【服装】y`).join('\n<character>\n');
  const pick = (text: string) => pickComicCharacterProfiles({
    characterDesign: design, cleanedSegmentRaw: text, scene: '', plot: '', desc: '', characterNames: names,
  }).map((m) => m.profile.name);
  assert.deepEqual(pick('场景：教室\n画面描述：メイが窓辺に立つ。'), ['メイ']);
  assert.deepEqual(pick('장면: 지우가 웃는다'), ['지우']);
  assert.deepEqual(pick('画面描述：沈砚秋撑伞'), ['沈砚秋']);
  assert.deepEqual(pick('Visual: Kai runs; Kaiser is absent'), ['Kai']);
});

test('structured segments are never discarded as meta text, but questions to the user are', async () => {
  const { isInvalidStoryMetaBlock } = await import('./llm.ts');
  assert.equal(isInvalidStoryMetaBlock('[第三章]\n场景：警局\n情节概述：侦探发现线索不足，需要更多信息才能锁定凶手。\n画面描述：灯光昏暗。'), false);
  assert.equal(isInvalidStoryMetaBlock('场景：茶馆\n画面描述：她说"我可以在保持冷静的前提下回答你"。'), false);
  assert.equal(isInvalidStoryMetaBlock('如果需要我继续完善，请告诉我主角人数和年龄段。'), true);
  assert.equal(isInvalidStoryMetaBlock(''), true);
});
