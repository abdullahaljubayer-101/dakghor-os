/** Settings tabs, shared by the server page (which reads ?tab=) and the client form. */
export const SETTINGS_TABS = ["profile", "business", "integrations", "backups", "security"] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]
export const isSettingsTab = (value: unknown): value is SettingsTab => SETTINGS_TABS.includes(value as SettingsTab)
