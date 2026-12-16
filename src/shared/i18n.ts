import type { SupportedLanguage } from './types';

export interface TranslationStrings {
  appName: string;
  tagline: string;
  navOverview: string;
  navAnalytics: string;
  navWeekly: string;
  navDaily: string;
  navConnections: string;
  navChat: string;
  navSettings: string;
  syncNow: string;
  syncing: string;
  connected: string;
  disconnected: string;
  error: string;
  dailyUsage: string;
  weeklyUsage: string;
  remainingQuota: string;
  nextReset: string;
  verifiedProvider: string;
  localEstimated: string;
  unavailable: string;
  lastUpdated: string;
  apiHealth: string;
  welcomeGreeting: string;
  goodbyeMessage: string;
  sleepMessage: string;
  wakeMessage: string;
}

const en: TranslationStrings = {
  appName: 'AI Genie Mascot',
  tagline: 'Intelligent Multi-Provider AI Companion',
  navOverview: 'Overview',
  navAnalytics: 'Usage Analytics',
  navWeekly: 'Weekly Report',
  navDaily: 'Daily Usage',
  navConnections: 'AI Connections',
  navChat: 'Quick AI Chat',
  navSettings: 'Settings',
  syncNow: 'Sync Now',
  syncing: 'Syncing...',
  connected: 'Connected',
  disconnected: 'Not Connected',
  error: 'Needs Attention',
  dailyUsage: 'Daily Usage',
  weeklyUsage: 'Weekly Usage',
  remainingQuota: 'Remaining Quota',
  nextReset: 'Next Reset',
  verifiedProvider: 'Verified Provider API',
  localEstimated: 'Local Tracked / Estimated',
  unavailable: 'Unavailable from Provider',
  lastUpdated: 'Last updated',
  apiHealth: 'API Health',
  welcomeGreeting: '✨ Greetings! Your AI Genie is ready to help!',
  goodbyeMessage: '✨ Farewell! Summon me anytime!',
  sleepMessage: '💤 Resting in the lamp... hover to wake me!',
  wakeMessage: '🌟 Wide awake and ready for magic!',
};

const es: TranslationStrings = {
  ...en,
  tagline: 'Compañero Inteligente de IA Multi-Proveedor',
  navOverview: 'Resumen',
  navAnalytics: 'Analítica de Uso',
  navWeekly: 'Informe Semanal',
  navDaily: 'Uso Diario',
  navConnections: 'Conexiones IA',
  navChat: 'Chat Rápido IA',
  navSettings: 'Configuración',
  syncNow: 'Sincronizar',
  syncing: 'Sincronizando...',
  connected: 'Conectado',
  disconnected: 'Desconectado',
  error: 'Requiere Atención',
  dailyUsage: 'Uso Diario',
  weeklyUsage: 'Uso Semanal',
  remainingQuota: 'Cuota Restante',
  nextReset: 'Próximo Reinicio',
  verifiedProvider: 'API Verificada del Proveedor',
  localEstimated: 'Rastreado Local / Estimado',
  unavailable: 'No Disponible del Proveedor',
  lastUpdated: 'Actualizado',
  welcomeGreeting: '✨ ¡Saludos! ¡Tu Genio de IA está listo!',
};

const fr: TranslationStrings = {
  ...en,
  tagline: 'Compagnon IA Multi-Fournisseurs Intelligent',
  navOverview: 'Aperçu',
  navAnalytics: 'Analytique',
  navWeekly: 'Rapport Hebdomadaire',
  navDaily: 'Usage Quotidien',
  navConnections: 'Connexions IA',
  navChat: 'Chat IA Rapide',
  navSettings: 'Paramètres',
  syncNow: 'Synchroniser',
  syncing: 'Synchronisation...',
  connected: 'Connecté',
  disconnected: 'Non connecté',
  error: 'Attention requise',
  dailyUsage: 'Usage Quotidien',
  weeklyUsage: 'Usage Hebdomadaire',
  remainingQuota: 'Quota Restant',
  nextReset: 'Prochaine Réinitialisation',
  verifiedProvider: 'API Fournisseur Vérifiée',
  localEstimated: 'Suivi Local / Estimé',
  unavailable: 'Indisponible du Fournisseur',
};

const de: TranslationStrings = {
  ...en,
  tagline: 'Intelligenter Multi-Provider KI-Begleiter',
  navOverview: 'Übersicht',
  navAnalytics: 'Nutzungsanalyse',
  navWeekly: 'Wochenbericht',
  navDaily: 'Tagesnutzung',
  navConnections: 'KI-Verbindungen',
  navChat: 'Schneller KI-Chat',
  navSettings: 'Einstellungen',
  syncNow: 'Synchronisieren',
  syncing: 'Synchronisiere...',
  connected: 'Verbunden',
  disconnected: 'Nicht verbunden',
  error: 'Prüfung erforderlich',
  dailyUsage: 'Tagesnutzung',
  weeklyUsage: 'Wochennutzung',
  remainingQuota: 'Verbleibendes Kontingent',
  nextReset: 'Nächster Reset',
};

const ja: TranslationStrings = {
  ...en,
  tagline: 'インテリジェント AI コンパニオン',
  navOverview: '概要',
  navAnalytics: '利用分析',
  navWeekly: '週間レポート',
  navDaily: '日次利用',
  navConnections: 'AI接続',
  navChat: 'クイックチャット',
  navSettings: '設定',
  syncNow: '今すぐ同期',
  syncing: '同期中...',
  connected: '接続済み',
  disconnected: '未接続',
  error: '要確認',
  dailyUsage: '本日の利用',
  weeklyUsage: '週間利用',
  remainingQuota: '残りクォータ',
  nextReset: '次回リセット',
};

const hi: TranslationStrings = {
  ...en,
  tagline: 'बुद्धिमान मल्टी-प्रोवाइडर AI साथी',
  navOverview: 'सारांश',
  navAnalytics: 'उपयोग विश्लेषण',
  navWeekly: 'साप्ताहिक रिपोर्ट',
  navDaily: 'दैनिक उपयोग',
  navConnections: 'AI कनेक्शन',
  navChat: 'त्वरित AI चैट',
  navSettings: 'सेटिंग्स',
  syncNow: 'सिंक करें',
  syncing: 'सिंक हो रहा है...',
  connected: 'कनेक्टेड',
  disconnected: 'कनेक्ट नहीं है',
  error: 'ध्यान दें',
  dailyUsage: 'दैनिक उपयोग',
  weeklyUsage: 'साप्ताहिक उपयोग',
  remainingQuota: 'शेष कोटा',
  nextReset: 'अगला रीसेट',
};

export const TRANSLATIONS: Record<SupportedLanguage, TranslationStrings> = {
  en,
  es,
  fr,
  de,
  ja,
  hi,
};

export function t(lang: SupportedLanguage): TranslationStrings {
  return TRANSLATIONS[lang] ?? TRANSLATIONS.en;
}
