import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyzeTrajectory, buildModelCatalog, parseDurationSec } from '../sidecars/mendeleev/analyzer.mjs';

const pricingData = JSON.parse(
  readFileSync(new URL('../sidecars/mendeleev/pricing.json', import.meta.url), 'utf8')
);

test('parseDurationSec parses Go/proto duration strings', () => {
  assert.equal(parseDurationSec('1.25s'), 1.25);
  assert.equal(parseDurationSec('32.214793584s'), 32.214793584);
  assert.equal(parseDurationSec(null), null);
});

test('analyzeTrajectory computes context, cache hit rate, TPS, TTFT, cost, and quotas', () => {
  const trajectory = {
    steps: [
      {
        type: 'CORTEX_STEP_TYPE_USER_INPUT',
        status: 'CORTEX_STEP_STATUS_DONE',
        userInput: { userResponse: 'hello world' },
      },
      {
        type: 'CORTEX_STEP_TYPE_CHECKPOINT',
        status: 'CORTEX_STEP_STATUS_DONE',
        checkpoint: { checkpointIndex: 1, startStepIndex: 0, endStepIndex: 10, userIntent: 'init' },
      },
      {
        type: 'CORTEX_STEP_TYPE_VIEW_FILE',
        status: 'CORTEX_STEP_STATUS_DONE',
        viewFile: { absolutePathUri: 'file:///Users/demo/.gemini/skills/plugin/SKILL.md' },
        metadata: { toolCallOutputTokens: 400 },
      },
      {
        type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
        status: 'CORTEX_STEP_STATUS_DONE',
        metadata: {
          createdAt: '2026-11-19T12:00:00.000Z',
          finishedGeneratingAt: '2026-11-19T12:00:10.000Z',
          generatorModel: 'MODEL_PLACEHOLDER_M526',
          modelUsage: {
            model: 'MODEL_PLACEHOLDER_M526',
            inputTokens: '10000',
            cacheReadTokens: '90000',
            outputTokens: '500',
            thinkingOutputTokens: '100',
            responseOutputTokens: '400',
          },
        },
      },
    ],
    generatorMetadata: [
      {
        stepIndices: [0, 1, 2, 3],
        chatModel: {
          model: 'MODEL_PLACEHOLDER_M526',
          modelDisplayName: 'Gemini 4 Hydrogen (Medium)',
          timeToFirstToken: '1.5s',
          streamingDuration: '2.5s',
          usage: { outputTokens: '500' },
          chatStartMetadata: {
            checkpointIndex: 1,
            contextWindowMetadata: {
              estimatedTokensUsed: 50000,
              maxContextTokens: 512000,
              tokenBreakdown: {
                groups: [
                  { name: 'System Prompt', type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: 5000 },
                  { name: 'Skills', type: 'TOKEN_TYPE_SKILLS', numTokens: 6000 },
                  {
                    name: 'Chat Messages',
                    type: 'TOKEN_TYPE_CHAT_MESSAGES',
                    numTokens: 39000,
                    children: [
                      { name: '0: USER_INPUT', numTokens: 1000 },
                      { name: '3: PLANNER_RESPONSE', numTokens: 18000 },
                      { name: '2: VIEW_FILE', numTokens: 20000 },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    ],
  };

  const userStatus = {
    userStatus: {
      planStatus: { planInfo: { planName: 'Pro' } },
      cascadeModelConfigData: {
        clientModelConfigs: [
          {
            label: 'Gemini 4 Hydrogen (Medium)',
            modelOrAlias: { model: 'MODEL_PLACEHOLDER_M526' },
            quotaInfo: { remainingFraction: 0.92, resetTime: '2026-11-19T18:00:00Z' },
          },
        ],
      },
    },
  };

  const quotaSummary = {
    response: {
      groups: [
        {
          displayName: 'Gemini Models',
          description: 'Models within this group: Gemini 4 Hydrogen, Gemini 4 Carbon',
          buckets: [
            { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.64, resetTime: '2026-12-01T00:00:00Z' },
            { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.77, resetTime: '2026-11-25T12:00:00Z' },
          ],
        },
        {
          displayName: 'Claude and GPT models',
          description: 'Models within this group: Claude Opus 5.5, GPT-OSS 120B',
          buckets: [
            { bucketId: '3p-weekly', window: 'weekly', remainingFraction: 1 },
            { bucketId: '3p-5h', window: '5h', remainingFraction: 1 },
          ],
        },
      ],
    },
  };

  const report = analyzeTrajectory({
    trajectory,
    catalog: { MODEL_PLACEHOLDER_M526: { maxTokens: 1048576, displayName: 'Gemini 4 Hydrogen (Medium)' } },
    pricingData,
    userStatus,
    quotaSummary,
    globalConfigDir: '',
  });

  assert.equal(report.model, 'Gemini 4 Hydrogen (Medium)');
  assert.equal(report.usedTokens, 50000);
  assert.equal(report.limitTokens, 512000);
  assert.equal(report.modelMaxTokens, 1048576);
  assert.equal(report.requestBudgetTokens, 512000);
  assert.equal(report.telemetry.cacheHitRate, 90);
  assert.equal(report.telemetry.avgTps, 200);
  assert.equal(report.telemetry.latestTtftSec, 1.5);
  assert.ok(report.telemetry.totalCostUsd > 0);
  assert.equal(report.checkpointView.activeNumber, 1);
  assert.equal(report.files.skills.length, 1);
  assert.equal(report.quotas.pools.length, 2);
  assert.equal(report.quotas.pools[0].name, 'Gemini Models');
  assert.equal(report.quotas.pools[0].isCurrent, true);
  assert.deepEqual(report.quotas.pools[0].buckets.map((b) => [b.window, b.remainingPct]), [
    ['5h', 77],
    ['weekly', 64],
  ]);
  assert.equal(report.quotas.pools[1].name, 'Claude and GPT models');
  assert.equal(report.quotas.pools[1].isCurrent, false);
  assert.equal(report.quotas.pools[1].buckets[0].remainingPct, 100);
});

test('buildModelCatalog indexes by canonical ID and placeholder and parses checkpointer limit', () => {
  const catalog = buildModelCatalog({
    response: {
      models: {
        'gemini-4-neon-high': {
          model: 'MODEL_PLACEHOLDER_M532',
          displayName: 'Gemini 4 Neon (High)',
          maxTokens: 1048576,
          modelExperiments: {
            experiments: {
              CASCADE_USE_EXPERIMENT_CHECKPOINTER: {
                stringValue: JSON.stringify({ max_token_limit: '512000' }),
              },
            },
          },
        },
        'broken-cp-model': {
          model: 'MODEL_PLACEHOLDER_M999',
          displayName: 'Broken CP',
          maxTokens: 256000,
          modelExperiments: {
            experiments: {
              CASCADE_USE_EXPERIMENT_CHECKPOINTER: {
                stringValue: '{invalid-json',
              },
            },
          },
        },
      },
    },
  });

  assert.equal(catalog['gemini-4-neon-high'].canonicalId, 'gemini-4-neon-high');
  assert.equal(catalog['MODEL_PLACEHOLDER_M532'].canonicalId, 'gemini-4-neon-high');
  assert.equal(catalog['MODEL_PLACEHOLDER_M532'].maxTokens, 1048576);
  assert.equal(catalog['MODEL_PLACEHOLDER_M532'].contextLimitTokens, 512000);
  assert.equal(catalog['MODEL_PLACEHOLDER_M999'].contextLimitTokens, 0);
  assert.equal(catalog['MODEL_PLACEHOLDER_M999'].maxTokens, 256000);
});

test('context window resolution follows maxContextTokens > checkpointer > maxTokens > fallback', () => {
  const makeTrajectory = (maxContextTokens) => ({
    steps: [
      {
        type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
        metadata: { generatorModel: 'MODEL_PLACEHOLDER_M532' },
      },
    ],
    generatorMetadata: [
      {
        stepIndices: [0],
        chatModel: {
          model: 'MODEL_PLACEHOLDER_M532',
          modelDisplayName: 'Gemini 4 Neon (High)',
          chatStartMetadata: {
            contextWindowMetadata: maxContextTokens
              ? { estimatedTokensUsed: 1000, maxContextTokens }
              : { estimatedTokensUsed: 1000 },
          },
        },
      },
    ],
  });

  const fullCatalog = buildModelCatalog({
    models: {
      'gemini-4-neon-high': {
        model: 'MODEL_PLACEHOLDER_M532',
        displayName: 'Gemini 4 Neon (High)',
        maxTokens: 1048576,
        modelExperiments: {
          experiments: {
            CASCADE_USE_EXPERIMENT_CHECKPOINTER: {
              stringValue: JSON.stringify({ max_token_limit: '512000' }),
            },
          },
        },
      },
    },
  });

  // 1. Live maxContextTokens wins
  const r1 = analyzeTrajectory({
    trajectory: makeTrajectory(400000),
    catalog: fullCatalog,
    pricingData,
    globalConfigDir: '',
  });
  assert.equal(r1.limitTokens, 400000);
  assert.equal(r1.modelMaxTokens, 1048576);

  // 2. Checkpointer limit wins when maxContextTokens is absent
  const r2 = analyzeTrajectory({
    trajectory: makeTrajectory(0),
    catalog: fullCatalog,
    pricingData,
    globalConfigDir: '',
  });
  assert.equal(r2.limitTokens, 512000);
  assert.equal(r2.modelMaxTokens, 1048576);

  // 3. Catalog maxTokens wins when checkpointer limit is absent
  const noCpCatalog = buildModelCatalog({
    models: {
      'gemini-4-neon-high': {
        model: 'MODEL_PLACEHOLDER_M532',
        displayName: 'Gemini 4 Neon (High)',
        maxTokens: 1048576,
      },
    },
  });
  const r3 = analyzeTrajectory({
    trajectory: makeTrajectory(0),
    catalog: noCpCatalog,
    pricingData,
    globalConfigDir: '',
  });
  assert.equal(r3.limitTokens, 1048576);

  // 4. Static fallback when catalog is empty
  const r4 = analyzeTrajectory({
    trajectory: makeTrajectory(0),
    catalog: {},
    pricingData,
    globalConfigDir: '',
  });
  assert.equal(r4.limitTokens, 1048576);
});

test('dynamic pricing resolves placeholders absent from pricing.json and avoids empty-modelId bug', () => {
  const makeUsageTraj = ({ model, responseModel }) => ({
    steps: [
      {
        type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
        metadata: {
          generatorModel: model,
          modelUsage: {
            model,
            inputTokens: '100000',
            cacheReadTokens: '100000',
            outputTokens: '10000',
          },
        },
      },
    ],
    generatorMetadata: model
      ? [
          {
            stepIndices: [0],
            chatModel: {
              model,
              responseModel,
              modelDisplayName: 'Test Model',
            },
          },
        ]
      : [],
  });

  // 1. MODEL_PLACEHOLDER_M532 (not in pricing.json.placeholders) resolves via GetAvailableModels catalog
  const neonCatalog = buildModelCatalog({
    models: {
      'gemini-4-neon-high': {
        model: 'MODEL_PLACEHOLDER_M532',
        displayName: 'Gemini 4 Neon (High)',
        maxTokens: 1048576,
      },
    },
  });
  const r1 = analyzeTrajectory({
    trajectory: makeUsageTraj({ model: 'MODEL_PLACEHOLDER_M532' }),
    catalog: neonCatalog,
    pricingData,
    globalConfigDir: '',
  });
  assert.ok(r1.telemetry.totalCostUsd > 0);
  assert.ok(r1.telemetry.savedCostUsd > 0);

  // 2. Empty catalog still resolves via chatModel.responseModel
  const r2 = analyzeTrajectory({
    trajectory: makeUsageTraj({ model: 'MODEL_PLACEHOLDER_M532', responseModel: 'gemini-4-neon' }),
    catalog: {},
    pricingData,
    globalConfigDir: '',
  });
  assert.ok(r2.telemetry.totalCostUsd > 0);

  // 3. Empty modelId does not falsely match first pricing entry
  const r3 = analyzeTrajectory({
    trajectory: makeUsageTraj({ model: '' }),
    catalog: {},
    pricingData,
    globalConfigDir: '',
  });
  assert.equal(r3.telemetry.totalCostUsd, null);
  assert.equal(r3.telemetry.savedCostUsd, null);

  // 4. gemini-4-hydrogen-tiered-high resolves to gemini-4-hydrogen-tiered (input 1.5, cache 0.075, output 7.5)
  const tieredCatalog = buildModelCatalog({
    models: {
      'gemini-4-hydrogen-tiered-high': {
        model: 'MODEL_PLACEHOLDER_M530',
        displayName: 'Gemini 4 Hydrogen (High)',
        maxTokens: 1048576,
      },
    },
  });
  const r4 = analyzeTrajectory({
    trajectory: makeUsageTraj({ model: 'MODEL_PLACEHOLDER_M530' }),
    catalog: tieredCatalog,
    pricingData,
    globalConfigDir: '',
  });
  // (100k * 1.5 + 100k * 0.075 + 10k * 7.5) / 1e6 = 0.2325
  assert.equal(r4.telemetry.totalCostUsd, 0.2325);
});

test('extractFiles discovers workspace customization files/dirs and globalConfigDir', () => {
  const root = mkdtempSync(join(tmpdir(), 'mendeleev-test-'));
  const ws = join(root, 'workspace');
  const globalDir = join(root, 'global-config');
  try {
    mkdirSync(ws, { recursive: true });
    writeFileSync(join(ws, 'GEMINI.md'), '# rules');
    writeFileSync(join(ws, 'AGENTS.md'), '# agents');
    mkdirSync(join(ws, '.agent', 'skills'), { recursive: true });
    mkdirSync(join(ws, '_agents', 'rules'), { recursive: true });
    mkdirSync(join(globalDir, 'skills'), { recursive: true });
    mkdirSync(join(globalDir, 'plugins'), { recursive: true });

    const report = analyzeTrajectory({
      trajectory: { steps: [{ type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { userResponse: 'hi' } }] },
      pricingData,
      workspace: ws,
      globalConfigDir: globalDir,
    });

    const sysPaths = report.files.system.map((f) => f.path);
    assert.ok(sysPaths.some((p) => p.endsWith('/GEMINI.md')));
    assert.ok(sysPaths.some((p) => p.endsWith('/AGENTS.md')));
    assert.ok(sysPaths.some((p) => p.endsWith('/.agent/skills/')));
    assert.ok(sysPaths.some((p) => p.endsWith('/_agents/rules/')));
    assert.ok(sysPaths.some((p) => p.endsWith('/global-config/skills/')));
    assert.ok(sysPaths.some((p) => p.endsWith('/global-config/plugins/')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
