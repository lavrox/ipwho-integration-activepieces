import { createAction } from '@activepieces/pieces-framework';
import { ipwhoAuth } from '../auth';
import { flattenLookup, ipwhoGet, unwrapData } from '../common/client';

export const lookupMyIp = createAction({
  auth: ipwhoAuth,
  name: 'lookup_my_ip',
  classification: 'READ',
  displayName: 'Look Up This Server\'s IP',
  description: 'Get the location and network details of the public IP address your flow runs from (the Activepieces server, not a visitor).',
  audience: 'both',
  aiMetadata: {
    description:
      'Look up the public IP address that Activepieces itself calls from and return its location, timezone, currency, network and basic VPN/Tor flags. It does not identify a visitor or a user; to look up a given address use Look Up IP Address. Read-only and safe to retry; counts as one lookup.',
    idempotent: true,
  },
  props: {},
  async run(context) {
    const body = await ipwhoGet({ path: '/me', apiKey: context.auth.secret_text });
    return flattenLookup(unwrapData(body));
  },
});
