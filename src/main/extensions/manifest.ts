import * as fs from 'fs';
import * as path from 'path';

/** User-facing extension error; its message is shown in the UI. */
export class ExtensionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtensionError';
  }
}

export interface ExtensionManifest {
  manifest_version: number;
  name: string;
  version: string;
  default_locale?: string;
  permissions?: string[];
  host_permissions?: string[];
  optional_permissions?: string[];
  background?: { page?: string; scripts?: string[]; service_worker?: string };
  action?: { default_popup?: string };
  browser_action?: { default_popup?: string };
  content_scripts?: Array<{ matches?: string[]; js?: string[]; css?: string[] }>;
  [key: string]: unknown;
}

/** Read and validate manifest.json from an unpacked extension. */
export function readManifest(dir: string): ExtensionManifest {
  const file = path.join(dir, 'manifest.json');

  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    throw new ExtensionError('manifest.json is missing');
  }

  let manifest: ExtensionManifest;
  try {
    manifest = JSON.parse(raw) as ExtensionManifest;
  } catch {
    throw new ExtensionError('manifest.json is not valid JSON');
  }

  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new ExtensionError('manifest.json must contain an object');
  }
  if (manifest.manifest_version !== 2 && manifest.manifest_version !== 3) {
    throw new ExtensionError('manifest.json: unsupported manifest_version (expected 2 or 3)');
  }
  if (typeof manifest.name !== 'string' || !manifest.name.trim()) {
    throw new ExtensionError('manifest.json: missing name');
  }
  if (typeof manifest.version !== 'string' || !manifest.version.trim()) {
    throw new ExtensionError('manifest.json: missing version');
  }

  return manifest;
}

/** Resolve a `__MSG_name__` manifest name through the extension's _locales. */
export function resolveName(dir: string, manifest: ExtensionManifest): string {
  const match = /^__MSG_(.+)__$/.exec(manifest.name);
  if (!match || !manifest.default_locale) return manifest.name;

  try {
    const file = path.join(dir, '_locales', manifest.default_locale, 'messages.json');
    const messages = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<
      string,
      { message?: string }
    >;
    const key = match[1];
    const message = messages[key]?.message ?? messages[key.toLowerCase()]?.message;
    return typeof message === 'string' && message ? message : manifest.name;
  } catch {
    return manifest.name;
  }
}
