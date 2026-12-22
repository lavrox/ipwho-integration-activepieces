import { createPiece, PieceCategory } from '@activepieces/pieces-framework';
import { createCustomApiCallAction } from '@activepieces/pieces-common';
import { ipwhoAuth } from './lib/auth';
import { API_BASE_URL } from './lib/common/client';
import { bulkLookup } from './lib/actions/bulk-lookup';
import { lookupIp } from './lib/actions/lookup-ip';
import { lookupMyIp } from './lib/actions/lookup-my-ip';

export const ipwhoOrg = createPiece({
  displayName: 'IPWho.org',
  description: 'IP geolocation API: look up the location, timezone, currency and network of IPv4 and IPv6 addresses.',
  auth: ipwhoAuth,
  minimumSupportedRelease: '0.36.1',
  logoUrl: 'https://www.ipwho.org/logo.png',
  categories: [PieceCategory.DEVELOPER_TOOLS],
  authors: [],
  actions: [
    lookupIp,
    bulkLookup,
    lookupMyIp,
    createCustomApiCallAction({
      auth: ipwhoAuth,
      baseUrl: () => API_BASE_URL,
      authMapping: async (auth) => ({
        'X-API-Key': auth.secret_text,
      }),
    }),
  ],
  triggers: [],
});
