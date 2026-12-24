import { z } from 'zod';

export const providerIdSchema = z.enum(['claude', 'gemini', 'codex']);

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
  theme: z.enum(['dark', 'light']).optional(),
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
    .object({
      claude: providerBudgetSchema.partial().optional(),
      gemini: providerBudgetSchema.partial().optional(),
      codex: providerBudgetSchema.partial().optional(),
    })
    .optional(),
});

export const chatPromptSchema = z.object({
  providerId: providerIdSchema,
  prompt: z.string().trim().min(1).max(8000),
});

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
