export type OptionalPlugin = "writer" | "pdf-split";
export const pluginPreferenceKey = (id: OptionalPlugin) => `studyapp.plugin.${id}.disabled.v1`;

// Preserve existing users' access; a missing preference is enabled.
export function pluginEnabled(id: OptionalPlugin): boolean {
  try { return localStorage.getItem(pluginPreferenceKey(id)) !== "true"; }
  catch { return true; }
}
export function savePluginEnabled(id: OptionalPlugin, enabled: boolean): void {
  localStorage.setItem(pluginPreferenceKey(id), enabled ? "false" : "true");
}
