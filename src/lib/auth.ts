import { HttpMethod, httpClient } from '@activepieces/pieces-common';
import { PieceAuth } from '@activepieces/pieces-framework';
import { API_BASE_URL, describeApiError, readHttpError } from './common/client';

export const ipwhoAuth = PieceAuth.SecretText({
  displayName: 'API Key',
  description: `
To get your IPWho.org API key:

1. Sign in at https://ipwho.org (create a free account if you do not have one).
2. Open your dashboard and copy your API key.
3. Paste it here.

The key is sent to api.ipwho.org in an \`X-API-Key\` header.
`,
  required: true,
  validate: async ({ auth }) => {
    if (!auth) {
      return { valid: false, error: 'API key is required' };
    }
    // A reserved address is rejected with 404 only after the key is accepted,
    // so 404 means "key ok" and 401/403 mean "key not ok".
    try {
      await httpClient.sendRequest({
        method: HttpMethod.GET,
        url: `${API_BASE_URL}/ip/0.0.0.0`,
        headers: { 'X-API-Key': auth },
      });
      return { valid: true };
    } catch (error) {
      const { status, body } = readHttpError(error);
      if (status === 404 || status === 429) {
        return { valid: true };
      }
      if (status === 401 || status === 403) {
        return { valid: false, error: describeApiError(status, body) };
      }
      return {
        valid: false,
        error: 'Could not check the key with IPWho.org. Try again in a moment.',
      };
    }
  },
});
