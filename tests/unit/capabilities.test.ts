import { describe, expect, it } from 'vitest';
import { detectPlatformCapabilities } from '../../apps/desktop/src/capabilities';

describe('platform capabilities', () => {
  it('keeps Android in chat-only mode and routes native secrets to its adapter', () => {
    const result = detectPlatformCapabilities({
      userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel) AppleWebKit/537.36',
      platform: 'Linux armv8l',
      isTauri: true,
    });
    expect(result.platform).toBe('android');
    expect(result.isAndroid).toBe(true);
    expect(result.runMode).toBe('chat-only');
    expect(result.workspaceToolsEnabled).toBe(false);
    expect(result.supportsNativeSecretStorage).toBe(true);
  });

  it('keeps native desktop key storage available without enabling workspace tools', () => {
    const result = detectPlatformCapabilities({ userAgent: 'Windows', platform: 'Win32', isTauri: true });
    expect(result.platform).toBe('windows');
    expect(result.supportsNativeSecretStorage).toBe(true);
    expect(result.workspaceToolsEnabled).toBe(false);
  });
});
