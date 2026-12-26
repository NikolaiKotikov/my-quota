export const PROVIDERS = {
  codex: {
    name: 'Codex',
    iconPath: '/brand-icons/openai.svg',
    description: 'OpenAI account state, local config awareness, and future model tooling.',
    defaultUrl: 'https://chatgpt.com/settings/usage',
    status: 'imported',
    emptyTitle: 'No Codex accounts imported.',
    emptyDescription: 'Import your local Codex auth file and Quota will show usage windows here.',
    signInName: 'OpenAI',
    signInHint: 'Open OpenAI, finish the Codex authorization, then return here once the browser says Codex connected.',
  },
  cursor: {
    name: 'Cursor',
    iconPath: '/brand-icons/cursor.svg',
    description: 'Cursor account connection via browser OAuth or local SQLite import.',
    defaultUrl: 'https://cursor.com/dashboard/usage',
    status: 'connected',
    emptyTitle: 'No Cursor accounts connected.',
    emptyDescription: 'Connect Cursor and this page will show every authorized account.',
    signInName: 'Cursor',
    signInHint: 'Open Cursor, authorize Quota, then return here once the browser says you are connected.',
  },
} as const;

export type ProviderKey = keyof typeof PROVIDERS;
export const PROVIDER_KEYS = Object.keys(PROVIDERS) as ProviderKey[];
