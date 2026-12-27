// Privacy switches for the "Google services off" choice in setup/settings.
// Most of these only take effect at startup, which is why changing the choice
// later asks for a restart.

/** Telemetry, ad and analytics hosts blocked while Google services are off. */
export const GOOGLE_SERVICE_HOSTS = [
  'google-analytics.com',
  'googletagmanager.com',
  'googlesyndication.com',
  'doubleclick.net',
  'googleadservices.com',
  'adservice.google.com',
] as const;

export function isGoogleServiceHost(host: string): boolean {
  const name = host.toLowerCase();
  return GOOGLE_SERVICE_HOSTS.some((blocked) => name === blocked || name.endsWith(`.${blocked}`));
}

/** webRequest URL patterns for the blocked hosts. */
export function googleServiceFilterUrls(): string[] {
  return GOOGLE_SERVICE_HOSTS.map((host) => `*://*.${host}/*`);
}

/**
 * Chromium command-line switches for the current Google services choice.
 * Returns nothing when services are allowed.
 */
export function googleServicesSwitches(enabled: boolean): Array<[string, string?]> {
  if (enabled) return [];
  return [
    ['disable-background-networking'],
    ['disable-component-update'],
    ['disable-domain-reliability'],
    ['disable-sync'],
    ['disable-breakpad'],
    ['metrics-recording-only'],
    ['no-pings'],
    ['disable-client-side-phishing-detection'],
    ['safebrowsing-disable-auto-update'],
    ['disable-features', 'Translate,OptimizationHints,MediaRouter,AutofillServerCommunication'],
  ];
}
