// Global types available to the renderer scripts (no imports, so they are
// compiled as plain scripts instead of CommonJS modules).
type TabState = import('../shared/types').TabState;
type TabListState = import('../shared/types').TabListState;
type DownloadState = import('../shared/types').DownloadState;
type HistoryEntry = import('../shared/types').HistoryEntry;
type BookmarkEntry = import('../shared/types').BookmarkEntry;
type TabGroup = import('../shared/types').TabGroup;
type ExtensionInfo = import('../shared/types').ExtensionInfo;
type ClearDataOptions = import('../shared/types').ClearDataOptions;
type BookmarkDisplay = import('../shared/types').BookmarkDisplay;
type CompatCapability = import('../shared/types').CompatCapability;
type RegistryEntry = import('../shared/types').RegistryEntry;
type ExtensionActionInfo = import('../shared/types').ExtensionActionInfo;
type PanelMode = import('../shared/types').PanelMode;
type Settings = import('../shared/types').Settings;
type FeatureSettings = import('../shared/types').FeatureSettings;
type FeatureName = import('../shared/types').FeatureName;
type CustomFont = import('../shared/types').CustomFont;
type SearchEngine = import('../shared/types').SearchEngine;
type ToolbarPosition = import('../shared/types').ToolbarPosition;
type TabStripPosition = import('../shared/types').TabStripPosition;
type StartPageTheme = import('../shared/types').StartPageTheme;
type JaklynApi = import('../shared/types').JaklynApi;

interface Window {
  jaklyn: JaklynApi;
}
