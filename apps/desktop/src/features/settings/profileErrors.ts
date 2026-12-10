import { secretErrorKey } from '@forge-ai/storage';
import { ProviderError } from '@forge-ai/core';

/** Never display/persist arbitrary upstream error bodies in settings. */
export function providerErrorKey(error: unknown, listing = false): string {
  if (!(error instanceof ProviderError)) return secretErrorKey(error, 'connectionFailed');
  if (listing && error.status === 404) return 'modelListUnsupported';
  const keys: Record<string, string> = {
    network: 'errorNetworkCors', timeout: 'errorTimeout', unauthorized: 'errorUnauthorized',
    rate_limit: 'errorRateLimit', invalid_request: 'errorInvalidRequest', http_error: 'errorHttp',
    malformed_response: 'errorMalformed', unsupported: 'errorUnsupported',
  };
  return keys[error.code] ?? 'connectionFailed';
}
