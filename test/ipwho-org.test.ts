import { createMockActionContext } from '@activepieces/pieces-framework';
import { httpClient } from '@activepieces/pieces-common';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { bulkLookup } from '../src/lib/actions/bulk-lookup';
import { lookupIp } from '../src/lib/actions/lookup-ip';
import { lookupMyIp } from '../src/lib/actions/lookup-my-ip';
import { ipwhoAuth } from '../src/lib/auth';
import { describeApiError, flattenLookup } from '../src/lib/common/client';

const AUTH = { type: 'SECRET_TEXT', secret_text: 'test-key' };

// The framework's mock context has no auth, so add the connection the actions read.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ctx = (propsValue: any): any => ({ ...createMockActionContext({ propsValue }), auth: AUTH });

const googleDns = {
  ip: '8.8.8.8',
  geoLocation: { country: 'United States', countryCode: 'US', postal_Code: null, latitude: 37.751, is_in_eu: false },
  timezone: { time_zone: 'America/Chicago', offset: -21600 },
  flag: { flag_Icon: 'US', flag_unicode: 'U+1F1FA U+1F1F8' },
  currency: null,
  connection: { asn_number: 15169, connection_type: 'Corporate' },
  security: { isVpn: false, isTor: false, isThreat: 'low' },
  userAgent: { browser: { name: 'Safari' } },
};

function httpError(status: number, body: unknown) {
  return Object.assign(new Error('http error'), { response: { status, body } });
}

describe('flattenLookup', () => {
  test('keeps the API wire keys, prefixed by section', () => {
    const flat = flattenLookup(googleDns);
    expect(flat['geoLocation_postal_Code']).toBeNull();
    expect(flat['flag_flag_Icon']).toBe('US');
    expect(flat['connection_asn_number']).toBe(15169);
    expect(flat['security_isThreat']).toBe('low');
  });

  test('drops userAgent and fills missing sections with null', () => {
    const flat = flattenLookup(googleDns);
    expect(Object.keys(flat).some((k) => k.startsWith('userAgent'))).toBe(false);
    expect(flat['currency_code']).toBeNull();
    expect(flat['timezone_abbr']).toBeNull();
  });

  test('passes through fields it does not know about', () => {
    const flat = flattenLookup({ ip: '1.1.1.1', connection: { asn_number: 1, new_field: 'x' } });
    expect(flat['connection_new_field']).toBe('x');
  });

  test('every record has the same keys', () => {
    expect(Object.keys(flattenLookup({ ip: '1.1.1.1' }))).toEqual(Object.keys(flattenLookup(googleDns)));
  });
});

describe('describeApiError', () => {
  test.each<[number | undefined, unknown, RegExp]>([
    [401, { error: 'invalid_api_key' }, /not valid/],
    [401, { error: 'missing_api_key' }, /did not receive/],
    [403, { error: 'wrong_api' }, /different Lavrox API/],
    [403, { error: 'missing_entitlement' }, /no active IPWho.org plan/],
    [403, { error: 'expired_entitlement' }, /has expired/],
    [403, { error: 'free_plan_abuse_restricted', message: 'Contact support.' }, /Contact support/],
    [429, '<html>proxy</html>', /too many requests \(HTTP 429\)/],
    [undefined, undefined, /Could not reach IPWho.org/],
    [404, { success: false, message: 'Reserved range/Invalid IP address' }, /Reserved range/],
    [429, { error: 'rate_limit_exceeded' }, /00:00 UTC/],
    [429, { error: 'burst_limit_exceeded' }, /too many requests/],
    [503, { error: 'runtime_unavailable' }, /temporarily unavailable/],
  ])('%i %j', (status, body, expected) => {
    expect(describeApiError(status, body)).toMatch(expected);
  });
});

describe('actions', () => {
  let send: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    send = vi.spyOn(httpClient, 'sendRequest');
  });
  afterEach(() => vi.restoreAllMocks());

  test('lookup_ip sends the key in a header, not the URL, and encodes IPv6', async () => {
    send.mockResolvedValue({ status: 200, headers: {}, body: { success: true, data: googleDns } });
    const out = await lookupIp.run(ctx({ ip: ' 2606:4700::1111 ' }));
    const request = send.mock.calls[0][0];
    expect(request.url).toBe('https://api.ipwho.org/ip/2606%3A4700%3A%3A1111');
    expect(request.headers).toMatchObject({ 'X-API-Key': 'test-key' });
    expect(request.url).not.toContain('test-key');
    expect(request.queryParams).toBeUndefined();
    expect(out['geoLocation_country']).toBe('United States');
  });

  test('lookup_ip narrows with get= and keeps only those columns', async () => {
    send.mockResolvedValue({ status: 200, headers: {}, body: { success: true, data: { security: googleDns.security } } });
    const out = await lookupIp.run(ctx({ ip: '8.8.8.8', sections: ['security'] }));
    expect(send.mock.calls[0][0].queryParams).toEqual({ get: 'security' });
    expect(Object.keys(out)).toEqual(['ip', 'security_isVpn', 'security_isTor', 'security_isThreat']);
    expect(out['ip']).toBe('8.8.8.8');
  });

  test('lookup_ip turns an API error into a plain message', async () => {
    send.mockRejectedValue(httpError(404, { success: false, message: 'Reserved range/Invalid IP address' }));
    await expect(lookupIp.run(ctx({ ip: '10.0.0.1' }))).rejects.toThrow(
      'Reserved range/Invalid IP address',
    );
  });

  test('lookup_my_ip throws on the 200 success:false reply for private callers', async () => {
    send.mockResolvedValue({ status: 200, headers: {}, body: { success: false, message: 'Invalid/Reserved IP' } });
    await expect(lookupMyIp.run(ctx({}))).rejects.toThrow('Invalid/Reserved IP');
  });

  test('bulk_lookup returns one row per address with identical keys, failures included', async () => {
    send.mockResolvedValue({
      status: 200,
      headers: {},
      body: {
        success: true,
        data: {
          responseArray: [
            { ...googleDns, success: true },
            { ip: '999.1.1.1', success: false, message: 'Reserved range/Invalid IP address' },
          ],
        },
      },
    });
    const rows = await bulkLookup.run(ctx({ ips: ['8.8.8.8', ' 999.1.1.1 '] }));
    expect(send.mock.calls[0][0].url).toBe('https://api.ipwho.org/bulk/8.8.8.8,999.1.1.1');
    expect(rows).toHaveLength(2);
    expect(Object.keys(rows[0])).toEqual(Object.keys(rows[1]));
    expect(rows[1]).toMatchObject({ ip: '999.1.1.1', success: false, message: 'Reserved range/Invalid IP address', geoLocation_country: null });
    expect(rows[0]).toMatchObject({ success: true, message: null, error: null });
  });

  test('bulk_lookup counts addresses inside comma text and nested lists, and rejects non-text items', async () => {
    send.mockResolvedValue({ status: 200, headers: {}, body: { success: true, data: { responseArray: [] } } });
    await bulkLookup.run(ctx({ ips: ['8.8.8.8, 1.1.1.1\n9.9.9.9', ['4.4.4.4']] }));
    expect(send.mock.calls[0][0].url).toBe('https://api.ipwho.org/bulk/8.8.8.8,1.1.1.1,9.9.9.9,4.4.4.4');
    const hundredInOneItem = Array.from({ length: 101 }, (_, i) => `1.0.0.${i}`).join(',');
    send.mockClear();
    await expect(bulkLookup.run(ctx({ ips: [hundredInOneItem] }))).rejects.toThrow('at most 100');
    await expect(bulkLookup.run(ctx({ ips: [{ ip: '8.8.8.8' }] }))).rejects.toThrow('must be text');
    expect(send).not.toHaveBeenCalled();
  });

  test('bulk_lookup keeps the error code of an entry that hit the quota partway through', async () => {
    send.mockResolvedValue({
      status: 200,
      headers: {},
      body: { success: true, data: { responseArray: [{ ip: '1.1.1.1', success: false, error: 'rate_limit_exceeded' }] } },
    });
    const rows = await bulkLookup.run(ctx({ ips: ['1.1.1.1'] }));
    expect(rows[0]).toMatchObject({ ip: '1.1.1.1', success: false, error: 'rate_limit_exceeded', message: null });
  });

  test('bulk_lookup fails loudly when the reply has no responseArray', async () => {
    send.mockResolvedValue({ status: 200, headers: {}, body: { success: true, data: {} } });
    await expect(bulkLookup.run(ctx({ ips: ['8.8.8.8'] }))).rejects.toThrow('no results');
  });

  test('lookup_my_ip returns the flat record on success', async () => {
    send.mockResolvedValue({ status: 200, headers: {}, body: { success: true, data: googleDns } });
    const out = await lookupMyIp.run(ctx({}));
    expect(send.mock.calls[0][0].url).toBe('https://api.ipwho.org/me');
    expect(out['ip']).toBe('8.8.8.8');
  });

  test('a failed request never puts the key in the thrown message', async () => {
    send.mockRejectedValue(new Error('Invalid character in header content ["X-API-Key"]: test-key'));
    await expect(lookupIp.run(ctx({ ip: '8.8.8.8' }))).rejects.toThrow(/Could not reach IPWho.org/);
    await lookupIp.run(ctx({ ip: '8.8.8.8' })).catch((e: Error) => expect(e.message).not.toContain('test-key'));
  });

  test('bulk_lookup rejects an empty list and more than 100 addresses without calling the API', async () => {
    await expect(bulkLookup.run(ctx({ ips: [' ', ''] }))).rejects.toThrow('at least one');
    const tooMany = Array.from({ length: 101 }, (_, i) => `1.0.0.${i}`);
    await expect(bulkLookup.run(ctx({ ips: tooMany }))).rejects.toThrow('at most 100');
    expect(send).not.toHaveBeenCalled();
  });
});

describe('auth validation', () => {
  afterEach(() => vi.restoreAllMocks());
  const validate = (auth: string) => ipwhoAuth.validate!({ auth, server: {} as never } as never);

  test('a 404 for the reserved probe address means the key was accepted', async () => {
    vi.spyOn(httpClient, 'sendRequest').mockRejectedValue(httpError(404, { success: false }));
    await expect(validate('good')).resolves.toEqual({ valid: true });
  });

  test('401 means the key is not valid', async () => {
    vi.spyOn(httpClient, 'sendRequest').mockRejectedValue(httpError(401, { error: 'invalid_api_key' }));
    await expect(validate('bad')).resolves.toMatchObject({ valid: false });
  });

  test('403 means the key is not usable, 429 means it was accepted', async () => {
    const spy = vi.spyOn(httpClient, 'sendRequest');
    spy.mockRejectedValue(httpError(403, { error: 'wrong_api' }));
    await expect(validate('k')).resolves.toMatchObject({ valid: false, error: expect.stringContaining('different Lavrox API') });
    spy.mockRejectedValue(httpError(429, { error: 'rate_limit_exceeded' }));
    await expect(validate('k')).resolves.toEqual({ valid: true });
  });

  test('a network failure is not reported as a good key', async () => {
    vi.spyOn(httpClient, 'sendRequest').mockRejectedValue(new Error('ECONNRESET'));
    await expect(validate('x')).resolves.toMatchObject({ valid: false });
  });
});
