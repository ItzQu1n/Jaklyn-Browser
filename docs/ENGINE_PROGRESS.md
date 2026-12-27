# Jaklyn Engine - Progress Toward an Electron We Control

Status document for the custom Electron runtime. Updated as milestones land.

Repo: [ItzQu1n/jaklyn-electron](https://github.com/ItzQu1n/jaklyn-electron) (Electron v33.4.11, `jaklyn` branch)
Build workspace (this machine): `~/electron-src` (Chromium checkout), `~/electron-build` (sysroot, RPMs, `env.sh`), `~/depot_tools`.

## Milestones

| # | Milestone | Status |
| --- | --- | --- |
| 1 | Own repo with Electron source + history | DONE |
| 2 | depot_tools + gclient configured | DONE |
| 3 | Source sync (~114 GB) | DONE |
| 4 | Hooks (clang, PGO profiles, toolchain) | DONE |
| 5 | Build sysroot without sudo | DONE |
| 6 | `gn gen` succeeds | DONE |
| 7 | First stock build compiles and links | DONE |
| 8 | Built `electron` binary runs (`--version`) | DONE |
| 9 | Existing headless test harness passes on it | DONE |
| 10 | Reproducible build script (one command) | DONE |
| 11 | First Jaklyn patch on `jaklyn` branch | PENDING |
| 12 | Patch proven by a test that fails on stock | PENDING |
| 13 | Browser packaged with the custom runtime (`electronDist`) | DONE |
| 14 | AppImage shipped with the custom runtime | DONE (built; not yet published) |

## Environment fixes needed so far

Recorded because a resync or a new machine will need them again.

1. **Sysroot integration** - Chromium's build rebases absolute `-I`/`-L` paths onto its Debian bullseye sysroot, so Fedora `-devel` RPMs are merged into `src/build/linux/debian_bullseye_amd64-sysroot` with **no-clobber** (`cp -an`), never replacing Debian's libc headers.
2. **Pristine sysroot** - restore with `python3 build/linux/sysroot_scripts/install-sysroot.py --arch=amd64` if it gets polluted.
3. **No Fedora libs that shadow Debian's** - remove anything from the sysroot's `usr/lib64` whose name also exists under `usr/lib/x86_64-linux-gnu` / `lib/x86_64-linux-gnu` (e.g. `libm.so` linker scripts).
4. **Normalize `.pc` prefixes** - `sed -i -E 's|^prefix=.*|prefix=/usr|'` for all sysroot `.pc` files (they used `${pcfiledir}`-relative prefixes).
5. **gperf** - available only in the sysroot, so `$SYSROOT/usr/bin` is appended to `PATH`.
6. **gperf fallthrough patch** (Chromium source, not in git): newer gperf emits its own `[[fallthrough]]` block, and `gperf.py` adds another one after `#endif`, which is a hard clang error. Patch in `third_party/blink/renderer/build/scripts/gperf.py` after the `/*FALLTHROUGH*/` replacement:

```python
# Jaklyn patch: newer gperf versions already emit their own fallthrough
# annotation, so drop the duplicate that follows the #endif block.
gperf_output = re.sub(r'(#endif\n)\s*\[\[fallthrough\]\];', r'\1', gperf_output)
```

## Build configuration

```
gn gen out/Release --args='import("//electron/build/args/release.gn") symbol_level = 0 blink_symbol_level = 0 use_thin_lto = false treat_warnings_as_errors = false'
ninja -j 8 -C out/Release electron
```

`env.sh`:

```sh
export PATH=/home/sebastianq/depot_tools:/tmp/opencode/toolchain/node/bin:$PATH
export SYSROOT=/home/sebastianq/electron-build/sysroot
export PATH=$PATH:$SYSROOT/usr/bin
export PKG_CONFIG_PATH=$SYSROOT/usr/lib64/pkgconfig:$SYSROOT/usr/share/pkgconfig
```

## Windows engine (paused)

- VM `win11` (libvirt, `qemu:///system`, 10 vCPUs, 12 GiB RAM) has Windows 11 with VS 2022 Build Tools, Windows SDK 10.0.26100, Git, Python 3.12, Node 22, depot_tools and a full Chromium/Electron checkout at `C:\electron-src` (C: is 255 GB).
- SSH access: `ssh -i ~/.ssh/jaklyn_vm basti@192.168.122.79` (admin shell).
- GN is configured (`out/Release`). Resume the engine build with:
  `ninja -j 5 -C C:\electron-src\src\out\Release electron`
- Known local patches in the checkout: `SDK_VERSION = '10.0.26100.0'` in `build/vs_toolchain.py` and `build/toolchain/win/setup_toolchain.py`; `_CopyDebugger` skips when Debugging Tools are absent; `rc.exe` fetched from `chromium-browser-clang/rc` by its sha1.
- Paused on 2026-12-21: the engine has no Jaklyn patches yet, so a Windows engine build has no user-visible benefit until the first real patch lands.

## Log

- 2026-12-19: milestones 1-6 complete; first build started; six environment issues fixed; build resumed with ~20,000 objects compiled.
- 2026-12-19: build ~76% complete (9,002 build steps remaining), no failures. Phone notification sent at the 75% mark; watcher re-armed for the final link.
- 2026-12-19: Runtime pruning. `scripts/make-runtime-dist.sh` now assembles the runtime dist: it strips the engine binary (282 MB -> 176 MB, harness still 56/56) and keeps only 14 locales (English plus major world languages). Runtime 414 MB -> 234 MB; the AppImage is 90 MB, smaller than the stock Electron build (103 MB).
- 2026-12-19: Browser packaged with the custom engine. A trimmed runtime dist (`~/electron-build/dist-runtime`, 414 MB) is fed to electron-builder via `electronDist`; `npm run dist:engine` builds `release/Jaklyn-Browser-0.5.0-x86_64.AppImage` (114 MB). Verified: the packaged binary's SHA-256 equals `out/Release/electron`.
- 2026-12-19: `jaklyn/build.sh` added to the engine repo (applies `jaklyn/patches/*`, regenerates GN on demand, builds, prints the binary). The gperf fix is now a tracked patch, not an untracked local edit.
- 2026-12-19: build finished. `out/Release/electron` (282 MB) runs (reports v0.0.0-no-git-tag-found since tags were not fetched). The full browser harness passes on it: 56/56 checks. Milestones 7-9 complete.
