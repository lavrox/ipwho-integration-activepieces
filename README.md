# IPWho.org for Activepieces

An [Activepieces](https://www.activepieces.com) piece for [IPWho.org](https://www.ipwho.org), the IP geolocation API. It gives your flows the location, timezone, currency and network of an IPv4 or IPv6 address.

## Install

In Activepieces, open **Settings**, then **My Pieces**, then **Install Piece**, and enter the package name:

```
@ipwho/piece-ipwho-org
```

Add the IPWho.org step to a flow and connect it with your IPWho.org API key. Get a key at https://www.ipwho.org.

## Actions

| Action | What it does |
|---|---|
| Look Up IP Address | One IPv4 or IPv6 address. Optionally return only some sections (location, timezone, flag, currency, connection, security). |
| Look Up IP Addresses (Bulk) | Up to 100 addresses at a time, one output row per address. A bad address gives a failed row; the rest still come back. |
| Look Up This Server's IP | The address the flow runs from. |
| Custom API Call | Any other IPWho.org API request, already signed with your key. |

Output fields keep the API's own names. Nested sections are flattened to `section_field` (for example `geoLocation_country`). Fields the API leaves empty come back as null.

The key is sent to `api.ipwho.org` in the `X-API-Key` header and nowhere else.

API reference: https://www.ipwho.org/docs

## Building from source

A piece cannot be built on its own: it depends on the Activepieces framework packages, and the published file has them inlined. `scripts/build-in-activepieces.sh` fetches a pinned Activepieces commit, drops this piece into it, then builds, lints, tests and bundles it, and writes the npm package to `.out/`. It needs git, node, npm and bun, and installs the whole Activepieces workspace (several GB of disk). CI runs the same script on every pull request and keeps the package as a build artifact.

The config files (`tsconfig*.json`, `.eslintrc.json`, `vitest.config.ts`) point at paths inside the Activepieces repository, so they only work after the script has copied them there.

## Publishing

Publishing to npm is a separate, manual step by the owners of the `@ipwho` scope: download the package from a green CI run on `main`, check it holds only `package/package.json` and `package/src/index.js`, then run `npm publish <file>.tgz --access public`. Raise the version in `package.json` for each release.

## Licence

MIT. See [LICENSE](LICENSE).
