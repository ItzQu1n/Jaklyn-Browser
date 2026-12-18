# Extension Store Design

The extension framework (`jaklyn-ext-compat`) doubles as an extension registry so
Jaklyn Browser can list and install extensions with one click.

## Registry

Lives in the `jaklyn-ext-compat` repo under `registry/`:

- `registry/index.json` - `{ version, extensions: RegistryEntry[] }`
- `registry/packages/<id>-<version>.zip` - hosted extension packages
- `extensions/<id>/` - source of first-party extensions, packaged by
  `scripts/build-registry.js`

`RegistryEntry`:

- `id`, `name`, `version`, `description`
- `source`: `native` (hosted here) | `external` (points elsewhere)
- `license` (shown as a tag in the UI)
- native: `package` (relative path) + `sha256` (verified before install)
- external: `downloadUrl` / `homepage`

Hosting policy: an extension may be hosted natively only when its license
permits redistribution **and** we can maintain and review it. Everything else is
an external entry that links to the official release. The browser shows
`native` and `external` tags plus the license.

## Browser flow

1. Extensions panel lists installed extensions, then "Available extensions"
   fetched from the registry index (main process fetches with `net.fetch`; the
   renderer CSP does not allow remote fetches).
2. A native entry shows **Install**: the package is downloaded, its SHA-256 is
   verified against the index, and it goes through the existing
   `ExtensionManager.install` pipeline.
3. An external entry shows **Open**: it opens the release page in a new tab.

## Security

- Package hashes are pinned in the index and verified before install.
- Only `native` entries are ever installed from the registry.
- The registry URL is a constant pointing at the project's GitHub repo.
