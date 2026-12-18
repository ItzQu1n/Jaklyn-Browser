import { CompatCapability, CompatReport } from '../../shared/types';
import { readManifest, resolveName } from './manifest';

type Rule = Pick<CompatCapability, 'status' | 'detail'>;

const SUPPORTED: Rule = { status: 'supported' };

/**
 * How well Electron's extension support covers common permissions and
 * manifest features. Unknown permissions are reported conservatively.
 */
const PERMISSION_RULES: Record<string, Rule> = {
  storage: SUPPORTED,
  webRequest: SUPPORTED,
  webNavigation: SUPPORTED,
  cookies: SUPPORTED,
  tabs: { status: 'partial', detail: 'the tabs API is only partially supported' },
  webRequestBlocking: { status: 'partial', detail: 'blocking listeners are limited' },
  contextMenus: { status: 'unsupported', detail: 'not available in Electron' },
  notifications: { status: 'unsupported', detail: 'not available in Electron' },
  declarativeNetRequest: { status: 'unsupported', detail: 'rules are not applied' },
  nativeMessaging: { status: 'unsupported', detail: 'not available in Electron' },
  identity: { status: 'unsupported', detail: 'not available in Electron' },
  debugger: { status: 'unsupported', detail: 'not available in Electron' },
  devtools: { status: 'unsupported', detail: 'not available in Electron' },
  management: { status: 'unsupported', detail: 'not available in Electron' },
  webstore: { status: 'unsupported', detail: 'no Chrome Web Store integration' },
};

/** Analyze an unpacked extension's manifest into a compatibility report. */
export function analyzeExtension(dir: string): CompatReport {
  const manifest = readManifest(dir);
  const permissions = [...(manifest.permissions ?? [])];
  const hostPermissions = [...(manifest.host_permissions ?? [])];
  const capabilities: CompatCapability[] = [];

  const add = (name: string, rule: Rule): void => {
    if (capabilities.some((capability) => capability.name === name)) return;
    capabilities.push({ name, ...rule });
  };

  for (const permission of permissions) {
    if (permission.includes('://')) {
      add('host access', SUPPORTED);
      continue;
    }
    add(
      permission,
      PERMISSION_RULES[permission] ?? {
        status: 'unsupported',
        detail: 'unverified API - may still work',
      },
    );
  }
  for (const _host of hostPermissions) add('host access', SUPPORTED);

  if (manifest.content_scripts?.length) add('content scripts', SUPPORTED);
  if (manifest.background?.page || manifest.background?.scripts?.length) {
    add('background page', SUPPORTED);
  }
  if (manifest.background?.service_worker) {
    add('service worker', { status: 'partial', detail: 'MV3 support is partial' });
  }

  const popup = manifest.action?.default_popup ?? manifest.browser_action?.default_popup;
  if (popup) add('action popup', { status: 'partial', detail: 'popup UI is not shown yet' });

  return {
    manifestVersion: manifest.manifest_version,
    name: resolveName(dir, manifest),
    version: manifest.version,
    permissions,
    hostPermissions,
    capabilities,
  };
}
