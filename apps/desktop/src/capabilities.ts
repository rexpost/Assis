export type RuntimePlatform = 'android' | 'ios' | 'windows' | 'macos' | 'linux' | 'web';

export interface RuntimeHints {
  userAgent: string;
  platform: string;
  isTauri: boolean;
}

export interface PlatformCapabilities {
  platform: RuntimePlatform;
  isAndroid: boolean;
  isMobile: boolean;
  isTauri: boolean;
  supportsNativeSecretStorage: boolean;
  /** Deliberately false until native adapters and policy enforcement are shipped and reviewed. */
  workspaceToolsEnabled: false;
  runMode: 'chat-only';
}

export function detectPlatformCapabilities(hints: RuntimeHints): PlatformCapabilities {
  const agent = hints.userAgent.toLowerCase();
  const platformHint = hints.platform.toLowerCase();
  const isAndroid = agent.includes('android') || platformHint.includes('android');
  const isIos = /iphone|ipad|ipod/.test(agent) || /iphone|ipad|ipod/.test(platformHint);
  const isWindows = platformHint.includes('win') || agent.includes('windows');
  const isMac = platformHint.includes('mac') || agent.includes('mac os');
  const isLinux = platformHint.includes('linux') || agent.includes('linux');
  const platform: RuntimePlatform = isAndroid ? 'android'
    : isIos ? 'ios'
      : isWindows ? 'windows'
        : isMac ? 'macos'
          : isLinux ? 'linux' : 'web';

  return Object.freeze({
    platform,
    isAndroid,
    isMobile: isAndroid || isIos,
    isTauri: hints.isTauri,
    // The existing keyring integration is configured for desktop OS backends only.
    supportsNativeSecretStorage: hints.isTauri && !isAndroid && platform !== 'web',
    workspaceToolsEnabled: false as const,
    runMode: 'chat-only' as const,
  });
}

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: unknown;
}

const runtimeHints: RuntimeHints = {
  userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
  platform: typeof navigator === 'undefined' ? '' : navigator.platform,
  isTauri: typeof window !== 'undefined' && Boolean((window as TauriWindow).__TAURI_INTERNALS__),
};

/** Single source of truth for platform-specific behavior throughout the frontend. */
export const capabilities = detectPlatformCapabilities(runtimeHints);
