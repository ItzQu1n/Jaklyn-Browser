# Contributing / Branching

This repository uses a simple branch model:

| Branch | Purpose |
| --- | --- |
| `main` | Stable, release-ready code. GitHub Releases are cut from here. |
| `dev` | Integration branch: the newest working version of the browser. |
| `feature/<name>` | One branch per addition, created from `dev` and merged back when done. |

## Starting a new addition

```bash
git checkout dev
git pull
git checkout -b feature/my-addition
```

Work, commit, then push the branch so any computer can check it out:

```bash
git add -A
git commit -m "Describe the addition"
git push -u origin feature/my-addition
```

When it is tested, merge it back:

```bash
git checkout dev
git pull
git merge --no-ff feature/my-addition
git push
```

`main` gets updated from `dev` only when cutting a release.

## Testing an existing feature branch

Each addition has its own branch, so you can check out exactly the state where it
was finished and debug it in isolation:

```bash
git fetch
git checkout feature/<name>
npm install
npm start
```

Existing branches:

- `feature/bookmarks-and-private-windows`
- `feature/find-zoom-pin-print`
- `feature/main-menu`
- `feature/private-mode-tab-groups`

Note: older feature branches do not contain additions made after them.
`dev` always has everything.

## Tests

```bash
npm test         # renderer + store unit tests (jsdom)
npm run test:app # drives the real app headlessly (Linux, no display needed)
```
