import { z } from 'zod';
import { normalizeAccelerator } from './hotkey';
import { PROVIDER_IDS, type ProviderId } from './providerRegistry';

/** L-01: accepts exactly the ids registered in `providerRegistry.ts`. */
export const providerIdSchema = z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]]);

export const authMethodSchema = z.enum([
  'api_key',
  'admin_api_key',
  'google_oauth_monitoring',
]);

export const usageUnitSchema = z.enum(['requests', 'tokens', 'usd']);

export const resetScheduleTypeSchema = z.enum([
  'provider_header',
  'rolling_24h',
  'daily_utc',
  'daily_pacific',
  'daily_local',
  'custom_hour',
]);

export const providerCredentialsInputSchema = z.object({
  providerId: providerIdSchema,
  authMethod: authMethodSchema,
  apiKey: z.string().trim().max(512).optional(),
  adminKey: z.string().trim().max(512).optional(),
  organizationId: z.string().trim().max(200).optional(),
  projectId: z.string().trim().max(200).optional(),
  model: z.string().trim().min(1).max(120).optional(),
  customDailyLimit: z.number().positive().max(1_000_000_000).nullable().optional(),
  customWeeklyLimit: z.number().positive().max(10_000_000_000).nullable().optional(),
  quotaUnit: usageUnitSchema.optional(),
  resetScheduleType: resetScheduleTypeSchema.optional(),
  resetHour: z.number().int().min(0).max(23).optional(),
});

export const manualUsageEntrySchema = z.object({
  providerId: providerIdSchema,
  requestsCount: z.number().int().min(0).max(1_000_000),
  inputTokens: z.number().int().min(0).max(1_000_000_000),
  outputTokens: z.number().int().min(0).max(1_000_000_000),
  costUsd: z.number().min(0).max(100_000).optional(),
  modelName: z.string().trim().max(120).optional(),
});

export const notificationPreferencesSchema = z.object({
  enabled: z.boolean(),
  dailyThresholds: z.array(z.number().int().min(1).max(100)).max(10),
  weeklyThresholds: z.array(z.number().int().min(1).max(100)).max(10),
  budgetThresholds: z.array(z.number().int().min(1).max(100)).max(10),
  notifyQuotaRenewal: z.boolean(),
  notifyConnectionIssues: z.boolean(),
  notifyWeeklyReport: z.boolean(),
  showGenieBubble: z.boolean(),
  showWindowsToast: z.boolean(),
});

export const updateChannelSchema = z.enum(['stable', 'beta']);

export const providerBudgetSchema = z.object({
  monthlyUsd: z.number().positive().max(1_000_000).nullable(),
  monthlyTokens: z.number().int().positive().max(100_000_000_000).nullable(),
  blockQuickChatWhenExceeded: z.boolean(),
});

const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');

export const contextAwarenessSchema = z.object({
  hideInFullscreen: z.boolean(),
  respectFocusAssist: z.boolean(),
  dndManual: z.boolean(),
  dndScheduleEnabled: z.boolean(),
  dndStart: timeOfDaySchema,
  dndEnd: timeOfDaySchema,
  dndDays: z.array(z.number().int().min(0).max(6)).max(7),
});

/** N-08: Electron accelerator with at least one of Ctrl/Alt/Super; normalised on parse. */
export const acceleratorSchema = z
  .string()
  .trim()
  .max(60)
  .refine((v) => normalizeAccelerator(v) !== null, 'Use a combination with Ctrl, Alt or Win, e.g. Ctrl+Alt+G')
  .transform((v) => normalizeAccelerator(v) as string);

export const partialAppSettingsSchema = z.object({
  genieSize: z.enum(['small', 'medium', 'large', 'xl']).optional(),
  geniePosition: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
      displayId: z.number().finite().optional(),
    })
    .nullable()
    .optional(),
  genieAppearance: z
    .enum(['celestial_sapphire', 'astral_amethyst', 'aurora_emerald', 'solaris_gold'])
    .optional(),
  animationSpeed: z.number().min(0.5).max(2.0).optional(),
  animationsPaused: z.boolean().optional(),
  soundEffects: z.boolean().optional(),
  theme: z.enum(['dark', 'light', 'high_contrast']).optional(),
  launchAtStartup: z.boolean().optional(),
  alwaysOnTop: z.boolean().optional(),
  transparency: z.number().min(0.5).max(1.0).optional(),
  language: z.enum(['en', 'es', 'fr', 'de', 'ja', 'hi']).optional(),
  refreshIntervalMinutes: z.number().int().min(1).max(120).optional(),
  notifications: notificationPreferencesSchema.partial().optional(),
  mascotMinimized: z.boolean().optional(),
  updateChannel: updateChannelSchema.optional(),
  autoCheckUpdates: z.boolean().optional(),
  lastSeenVersion: z.string().trim().max(40).nullable().optional(),
  onboardingCompleted: z.boolean().optional(),
  seenProvenanceExplainers: z
    .array(z.enum(['verified_provider', 'local_estimated', 'unavailable']))
    .max(3)
    .optional(),
  budgets: z
    .partialRecord(providerIdSchema, providerBudgetSchema.partial())
    .optional(),
  // Only the dedicated chat:set-encryption channel may change this; settings:update drops it.
  chatEncryptionEnabled: z.boolean().optional(),
  historyRetentionDays: z.union([z.literal(30), z.literal(90), z.literal(365)]).nullable().optional(),
  globalHotkeyEnabled: z.boolean().optional(),
  globalHotkey: acceleratorSchema.optional(),
  quickActionProvider: z.union([z.literal('auto'), providerIdSchema]).optional(),
  contextAwareness: contextAwarenessSchema.partial().optional(),
  reduceMotion: z.enum(['system', 'on', 'off']).optional(),
});

export const chatPromptSchema = z.object({
  providerId: providerIdSchema,
  prompt: z.string().trim().min(1).max(8000),
});

const conversationIdSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** N-06 / N-07: chat:send payload from a renderer. */
export const chatSendPayloadSchema = chatPromptSchema.extend({
  conversationId: conversationIdSchema.nullable().optional(),
  /** Correlates streamed deltas with this request in the renderer. */
  requestId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
});

export const conversationIdArgSchema = conversationIdSchema;

export const conversationRenameSchema = z.object({
  conversationId: conversationIdSchema,
  title: z.string().trim().min(1).max(80),
});

export const conversationSearchSchema = z.object({
  query: z.string().trim().min(1).max(200),
  providerId: providerIdSchema.optional(),
});

export const booleanArgSchema = z.boolean();

export const quickActionIdSchema = z.enum(['summarize', 'explain', 'translate', 'fix_grammar']);

export const settingsSectionSchema = z.enum([
  'appearance',
  'notifications',
  'budgets',
  'privacy',
  'hotkey',
  'context',
  'accessibility',
  'updates',
  'data',
]);

// External provider API response schemas (strict validation of external responses)
export const anthropicModelsResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      display_name: z.string().optional(),
    })
  ),
});

export const anthropicMessageResponseSchema = z.object({
  id: z.string().optional(),
  model: z.string().optional(),
  content: z.array(
    z.object({
      type: z.string(),
      text: z.string().optional(),
    })
  ),
  usage: z
    .object({
      input_tokens: z.number().int().nonnegative().default(0),
      output_tokens: z.number().int().nonnegative().default(0),
    })
    .optional(),
});

export const anthropicUsageReportSchema = z.object({
  data: z.array(
    z.object({
      starting_at: z.string(),
      ending_at: z.string(),
      results: z
        .array(
          z.object({
            uncached_input_tokens: z.number().nonnegative().optional(),
            cache_read_input_tokens: z.number().nonnegative().optional(),
            output_tokens: z.number().nonnegative().optional(),
            model: z.string().nullable().optional(),
          })
        )
        .default([]),
    })
  ),
});

export const geminiModelsResponseSchema = z.object({
  models: z
    .array(
      z.object({
        name: z.string(),
        displayName: z.string().optional(),
      })
    )
    .default([]),
});

export const geminiGenerateResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(
              z.object({
                text: z.string().optional(),
              })
            ),
          })
          .optional(),
      })
    )
    .default([]),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().int().nonnegative().default(0),
      candidatesTokenCount: z.number().int().nonnegative().default(0),
      totalTokenCount: z.number().int().nonnegative().default(0),
    })
    .optional(),
});

// --- N-06: streaming chat events (validated per event; unknown fields are ignored) ---

const tokenCount = z.number().int().nonnegative();

/** Anthropic Messages API stream events (message_start, content_block_delta, message_delta, error, …). */
export const anthropicStreamEventSchema = z.object({
  type: z.string(),
  message: z
    .object({
      model: z.string().optional(),
      usage: z.object({ input_tokens: tokenCount.optional(), output_tokens: tokenCount.optional() }).optional(),
    })
    .optional(),
  delta: z
    .object({
      type: z.string().optional(),
      text: z.string().optional(),
    })
    .optional(),
  usage: z.object({ input_tokens: tokenCount.optional(), output_tokens: tokenCount.optional() }).optional(),
  error: z.object({ type: z.string().optional(), message: z.string().optional() }).optional(),
});

/** OpenAI Chat Completions stream chunks (with stream_options.include_usage). */
export const openaiStreamChunkSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        delta: z.object({ content: z.string().nullable().optional() }).optional(),
      })
    )
    .default([]),
  usage: z
    .object({
      prompt_tokens: tokenCount.default(0),
      completion_tokens: tokenCount.default(0),
      total_tokens: tokenCount.default(0),
    })
    .nullable()
    .optional(),
  error: z.object({ message: z.string().optional() }).optional(),
});

/** Gemini streamGenerateContent (alt=sse) chunks; usageMetadata is cumulative. */
export const geminiStreamChunkSchema = geminiGenerateResponseSchema.extend({
  modelVersion: z.string().optional(),
  error: z.object({ message: z.string().optional() }).optional(),
});

export const openaiModelsResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
    })
  ),
});

export const openaiChatResponseSchema = z.object({
  id: z.string().optional(),
  model: z.string().optional(),
  choices: z.array(
    z.object({
      message: z.object({
        content: z.string().nullable().optional(),
      }),
    })
  ),
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative().default(0),
      completion_tokens: z.number().int().nonnegative().default(0),
      total_tokens: z.number().int().nonnegative().default(0),
    })
    .optional(),
});

export const openaiUsageCompletionsSchema = z.object({
  data: z.array(
    z.object({
      start_time: z.number(),
      end_time: z.number(),
      results: z
        .array(
          z.object({
            input_tokens: z.number().nonnegative().optional(),
            output_tokens: z.number().nonnegative().optional(),
            num_model_requests: z.number().nonnegative().optional(),
            model: z.string().nullable().optional(),
          })
        )
        .default([]),
    })
  ),
});

// SEC-04: IPC payload schemas for every renderer → main channel
export const dashboardTabSchema = z.enum([
  'overview',
  'analytics',
  'weekly',
  'daily',
  'connections',
  'chat',
  'settings',
]);

export const optionalDashboardTabSchema = dashboardTabSchema.optional();

export const exportFormatSchema = z.enum(['json', 'csv']);

export const genieAnimationStateSchema = z.enum([
  'welcome',
  'idle',
  'breathing',
  'sleeping',
  'waking',
  'wave',
  'heart',
  'laugh',
  'thinking',
  'celebrate',
  'magic_wand',
  'notify',
  'goodbye',
  'speaking',
]);

export const mascotEventPayloadSchema = z
  .object({
    animation: genieAnimationStateSchema.optional(),
    bubbleText: z.string().max(500).optional(),
    bubbleDurationMs: z.number().int().min(0).max(60_000).optional(),
    sound: z
      .enum(['chime', 'heart', 'notify', 'celebrate', 'sleep', 'wake', 'goodbye'])
      .optional(),
  })
  .strict();

export const externalUrlSchema = z.string().trim().min(1).max(2048);

export const ignoreMouseSchema = z.boolean();

export const mascotMoveDeltaSchema = z.object({
  deltaX: z.number().finite().min(-10_000).max(10_000),
  deltaY: z.number().finite().min(-10_000).max(10_000),
});

/** testConnection requires an explicit `models` array (no default) to detect schema drift. */
export const geminiModelsListStrictSchema = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      displayName: z.string().optional(),
      supportedGenerationMethods: z.array(z.string()).optional(),
    })
  ),
});

export const digestExportFormatSchema = z.enum(['html', 'pdf']);
