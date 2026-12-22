import { HttpMethod, httpClient } from '@activepieces/pieces-common';

export const API_BASE_URL = 'https://api.ipwho.org';

// Sections of a lookup result and their fields. Field names are the API's own
// wire keys (see https://ipwho.org/openapi.yaml), including the mixed-case ones
// such as postal_Code and flag_Icon. They are listed so every record has the
// same columns, with null where the API had no value.
// The API also returns `userAgent`, which describes the calling client (here,
// the Activepieces server), so it is left out of the output.
const SECTION_FIELDS: Record<string, string[]> = {
  geoLocation: [
    'continent',
    'continentCode',
    'country',
    'countryCode',
    'capital',
    'region',
    'regionCode',
    'city',
    'postal_Code',
    'dial_code',
    'is_in_eu',
    'latitude',
    'longitude',
    'accuracy_radius',
  ],
  timezone: ['time_zone', 'abbr', 'offset', 'is_dst', 'utc', 'current_time'],
  flag: ['flag_Icon', 'flag_unicode'],
  currency: ['code', 'symbol', 'name', 'name_plural'],
  connection: ['asn_number', 'asn_org', 'isp', 'org', 'domain', 'connection_type'],
  security: ['isVpn', 'isTor', 'isThreat'],
};

export const SECTION_NAMES = Object.keys(SECTION_FIELDS);

const IGNORED_SECTIONS = new Set(['userAgent']);

export type FlatRecord = Record<string, string | number | boolean | null>;

type ApiRecord = Record<string, unknown>;

function isPlainObject(value: unknown): value is ApiRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toScalar(value: unknown): string | number | boolean | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  return JSON.stringify(value);
}

/**
 * Flattens one lookup result into `<section>_<field>` columns, e.g.
 * `geoLocation_country` or `connection_asn_number`.
 * Only the sections in `sections` are given default null columns, so a lookup
 * narrowed with the API's `get` parameter does not grow empty columns.
 */
export function flattenLookup(
  record: ApiRecord,
  sections: string[] = SECTION_NAMES,
): FlatRecord {
  const flat: FlatRecord = { ip: toScalar(record['ip']) };
  for (const section of sections) {
    for (const field of SECTION_FIELDS[section] ?? []) {
      flat[`${section}_${field}`] = null;
    }
  }
  for (const [section, value] of Object.entries(record)) {
    if (section === 'ip' || section === 'success' || section === 'message' || section === 'error') continue;
    if (IGNORED_SECTIONS.has(section) || !isPlainObject(value)) continue;
    for (const [field, fieldValue] of Object.entries(value)) {
      flat[`${section}_${field}`] = toScalar(fieldValue);
    }
  }
  return flat;
}

export function readHttpError(error: unknown): { status: number | undefined; body: unknown } {
  const response = (error as { response?: { status?: number; body?: unknown } })?.response;
  let body = response?.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      // keep the text as it is
    }
  }
  return { status: response?.status, body };
}

function bodyField(body: unknown, field: string): string | undefined {
  if (isPlainObject(body) && typeof body[field] === 'string') {
    return body[field] as string;
  }
  return undefined;
}

export function describeApiError(status: number | undefined, body: unknown): string {
  const code = bodyField(body, 'error');
  const message = bodyField(body, 'message');
  switch (status) {
    case 401:
      return code === 'missing_api_key'
        ? 'IPWho.org did not receive an API key. Check the connection.'
        : 'The IPWho.org API key is not valid, or it has been revoked. Check the connection.';
    case 403:
      if (code === 'wrong_api') return 'This key belongs to a different Lavrox API. Use your IPWho.org key.';
      if (code === 'missing_entitlement') return 'This account has no active IPWho.org plan.';
      if (code === 'expired_entitlement') return 'The IPWho.org plan on this account has expired.';
      return message ?? 'IPWho.org refused this request (403). Check the plan on this account.';
    case 404:
      return message ?? 'IPWho.org could not look up that address.';
    case 429:
      if (code === 'rate_limit_exceeded') return 'The daily quota for this IPWho.org key is used up. It resets at 00:00 UTC.';
      if (code === 'burst_limit_exceeded') return 'IPWho.org is receiving too many requests in a short time. Slow down and retry.';
      return 'IPWho.org says there were too many requests (HTTP 429). Wait a moment and retry.';
  }
  if (status !== undefined && status >= 500) {
    return `IPWho.org is temporarily unavailable (HTTP ${status}). Try again shortly.`;
  }
  if (status === undefined) {
    return 'Could not reach IPWho.org. Check your connection and try again.';
  }
  return message ?? code ?? `IPWho.org request failed (HTTP ${status}).`;
}

type ApiGetParams = {
  path: string;
  apiKey: string;
  queryParams?: Record<string, string>;
};

/** GET against api.ipwho.org with the key in the X-API-Key header, never in the URL. */
export async function ipwhoGet({ path, apiKey, queryParams }: ApiGetParams): Promise<ApiRecord> {
  try {
    const response = await httpClient.sendRequest<ApiRecord>({
      method: HttpMethod.GET,
      url: `${API_BASE_URL}${path}`,
      headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
      queryParams,
    });
    return response.body;
  } catch (error) {
    const { status, body } = readHttpError(error);
    throw new Error(describeApiError(status, body));
  }
}

export function unwrapData(body: ApiRecord): ApiRecord {
  if (body['success'] === false || !isPlainObject(body['data'])) {
    throw new Error(bodyField(body, 'message') ?? 'IPWho.org returned no data for this lookup.');
  }
  return body['data'] as ApiRecord;
}
