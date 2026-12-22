import { createAction, Property } from '@activepieces/pieces-framework';
import { ipwhoAuth } from '../auth';
import { FlatRecord, flattenLookup, ipwhoGet, unwrapData } from '../common/client';

const MAX_BULK = 100;

// Accepts what a flow can put in the list: plain strings, text with several
// addresses separated by commas, spaces or new lines, and nested lists.
function collectIps(items: unknown): string[] {
  if (Array.isArray(items)) {
    return items.flatMap((item) => collectIps(item));
  }
  if (typeof items === 'string') {
    return items.split(/[\s,]+/).filter((part) => part.length > 0);
  }
  if (items === null || items === undefined) {
    return [];
  }
  throw new Error('Each IP address must be text, for example 76.102.11.203. Check the list you passed in.');
}

export const bulkLookup = createAction({
  auth: ipwhoAuth,
  name: 'bulk_lookup',
  classification: 'READ',
  displayName: 'Look Up IP Addresses (Bulk)',
  description: 'Look up a list of IP addresses in one request. Returns one row per address.',
  audience: 'both',
  aiMetadata: {
    description:
      'Look up up to 100 IPv4/IPv6 addresses in one call and return one flat record per address, in input order. An address that cannot be looked up comes back with success false and a message instead of failing the whole call. Each address counts as one lookup against the key\'s quota. Read-only and safe to retry.',
    idempotent: true,
  },
  props: {
    ips: Property.Array({
      displayName: 'IP Addresses',
      description: `The addresses to look up, one per item (up to ${MAX_BULK}). To use a list from an earlier step, pick it here. For more than ${MAX_BULK}, split the list into batches with a Loop.`,
      required: true,
    }),
  },
  async run(context) {
    const ips = collectIps(context.propsValue.ips);
    if (ips.length === 0) {
      throw new Error('Add at least one IP address.');
    }
    if (ips.length > MAX_BULK) {
      throw new Error(`Look up at most ${MAX_BULK} addresses at a time (got ${ips.length}). Split the list into batches with a Loop.`);
    }
    const body = await ipwhoGet({
      path: `/bulk/${ips.map(encodeURIComponent).join(',')}`,
      apiKey: context.auth.secret_text,
    });
    const data = unwrapData(body);
    if (!Array.isArray(data['responseArray'])) {
      throw new Error('IPWho.org returned no results for this bulk lookup.');
    }
    const entries = data['responseArray'] as Record<string, unknown>[];
    return entries.map((entry): FlatRecord => ({
      ...flattenLookup(entry),
      success: entry['success'] === true,
      message: typeof entry['message'] === 'string' ? entry['message'] : null,
      error: typeof entry['error'] === 'string' ? entry['error'] : null,
    }));
  },
});
