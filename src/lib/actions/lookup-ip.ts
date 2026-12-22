import { createAction, Property } from '@activepieces/pieces-framework';
import { ipwhoAuth } from '../auth';
import { flattenLookup, ipwhoGet, SECTION_NAMES, unwrapData } from '../common/client';

export const SECTION_LABELS: Record<string, string> = {
  geoLocation: 'Location (country, region, city, coordinates)',
  timezone: 'Timezone',
  flag: 'Flag',
  currency: 'Currency',
  connection: 'Network (ASN, ISP, connection type)',
  security: 'Security (basic VPN, Tor and threat-level fields)',
};

export const lookupIp = createAction({
  auth: ipwhoAuth,
  name: 'lookup_ip',
  classification: 'READ',
  displayName: 'Look Up IP Address',
  description: 'Get the location, timezone, currency and network details of an IPv4 or IPv6 address.',
  audience: 'both',
  aiMetadata: {
    description:
      'Look up one IPv4 or IPv6 address and return its location, timezone, currency, network (ASN, ISP) and basic VPN/Tor flags as a flat record. Use Look Up IP Addresses (Bulk) for a list. Read-only and safe to retry; each call counts as one lookup against the key\'s quota.',
    idempotent: true,
  },
  props: {
    ip: Property.ShortText({
      displayName: 'IP Address',
      description: 'The public IPv4 or IPv6 address to look up, for example 76.102.11.203. Private addresses such as 192.168.1.1 are not found.',
      required: true,
    }),
    sections: Property.StaticMultiSelectDropdown({
      displayName: 'Only Return',
      description: 'Pick the parts of the result you need. Leave empty to get everything.',
      required: false,
      options: {
        options: SECTION_NAMES.map((name) => ({ label: SECTION_LABELS[name] ?? name, value: name })),
      },
    }),
  },
  async run(context) {
    const ip = context.propsValue.ip.trim();
    if (!ip) {
      throw new Error('Enter an IP address to look up.');
    }
    const sections = (context.propsValue.sections ?? []).filter((name) => SECTION_NAMES.includes(name));
    const body = await ipwhoGet({
      path: `/ip/${encodeURIComponent(ip)}`,
      apiKey: context.auth.secret_text,
      queryParams: sections.length > 0 ? { get: sections.join(',') } : undefined,
    });
    // The API leaves the address out of a narrowed result, so put it back.
    return flattenLookup({ ip, ...unwrapData(body) }, sections.length > 0 ? sections : SECTION_NAMES);
  },
});
