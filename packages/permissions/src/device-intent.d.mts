export const DEVICE_INTENT_SYSTEM: string;
export type DeviceIntent = { tool: 'search_contacts' | 'find_and_dial'; query: string } | { tool: 'dial'; number: string } | { final: string };
export function parseDeviceIntent(text: string): DeviceIntent;
