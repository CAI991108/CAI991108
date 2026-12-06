# AGENTS.md

This repository **is** the GitHub profile page. Whatever lands in `README.md` is
rendered at <https://github.com/CAI991108> for every visitor. Treat it as a
published artefact, not a scratchpad.

## Start here

Read `.scratch/profile-redesign/HANDOFF.md` before touching anything: current
commit, locked design decisions, open threads, and this machine's workarounds.
It is gitignored, so a fresh clone has none of it — and neither have the harness
files named further down. When it is missing, `docs/`, `research/` and
`git log` are the state, and `tools/` is the verification.

This workspace owns the profile repo only. The personal site is a separate repo
with its own workspace, on the original author's machine at
`C:\Users\zcai\Downloads\Project\CAI991108.github.io`; the facts that must stay
in sync between the two are listed in this repo's handoff §4b.

## Agent skills

### Issue tracker

Work tickets live as GitHub issues on `CAI991108/CAI991108`, via `gh` or the deck
tools. The deck backend is anchored in `docs/agents/workspace.yaml`; that file
beats prose when the two disagree. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary, applied as issue labels (plus the `wayfinder:*`
types for maps). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context. The page vocabulary (hero, dashboard island, chip, Selected work) is defined in `docs/agents/domain.md`. See `docs/agents/domain.md`.

## Rendering constraints (non-negotiable)

GitHub sanitises README HTML. These were verified against `html-pipeline`'s
`SanitizationFilter` and live pages — see `research/github-profile-readme.md`:

- **Never write `style=`.** It is stripped, silently. Layout only via `<p align>`,
  `<table>`, and `<img width|align>`.
- Allowed and useful: `h1`–`h6`, `p align`, `img` (`src`/`width`/`height`/`alt`),
  `table`/`tr`/`td`, `details`/`summary`, `br`, `hr`, `sub`, `sup`, `kbd`, `picture`.
- GitHub's renderer appends `max-width: 100%` to every `<img>`, so a wide image
  shrinks to the container instead of overflowing.
- Every `<img>` needs `alt`. Badges are `flat-square`, 20 px tall, coloured by
  section (Mocha accents), one stack group per `<p>` — 10–12 badges, which is
  exactly one row on desktop and folds to 3–4 on a phone. Do not put two
  sections in one `<p>`, and do not grow a group past 12: it would wrap.
- Image budget: ≤ 150 KB each, ≤ 400 KB total. ~400 px wide is the ceiling for an
  image that has to read on a phone (±10 % is fine — the certificates sit at
  405–438 px); wider must be pure decoration (the snake is the one exception).
- At least two `##` headings — that is what gives readers the Outline menu.

## Layout

| Path | Contents |
|---|---|
| `README.md` | The profile itself. The only file most visitors see. |
| `research/` | Cited research notes. Committed. |
| `.scratch/` | Local drafts + preview harness. **Gitignored**, local only. |
| `docs/agents/` | This setup: tracker, labels, domain vocabulary, the deck backend anchor (`workspace.yaml`). |
| `docs/private/` | Personal material (resume). **Gitignored**. |
| `assets/` | Optimised images referenced by the README. |
| `tools/` | Verification scripts that need no local `.scratch/` harness. |

## Build and verification

There is no build step. Verification is a checklist over the rendered artefact,
and the checklist is code, so it cannot drift from this prose:

```powershell
node tools/verify-readme.mjs        # static: sanitisation, alt, density, budget, outline
node tools/cdp-viewport.mjs         # live: 360/390 px scrollWidth, broken images
```

Both exit non-zero on failure. `verify-readme.mjs` is offline — third-party
images it cannot fetch are covered by `.github/workflows/card-health.yml`, which
runs on GitHub's network every Monday and opens an issue when a card dies.
`cdp-viewport.mjs` drives a Chrome already listening on a debugging port; its
header has the launch line. (A plain `--window-size` screenshot lies on Windows:
the window is clamped wider, then cropped, so the capture looks fine while the
page overflows.)

Target: `style="` count 0, image total ≤ 400 KB, at least two `##` headings,
no badge group over 12, `scrollWidth` ≤ viewport, no broken images.

## Preview

GitHub renders the README, so previews must go through GitHub's own renderer.
The harness below lives in `.scratch/` and is gitignored: a fresh clone does not
have it, and the live page is then the preview. `tools/cdp-viewport.mjs` still
works, because it only needs the URL.

```powershell
pwsh -File .scratch/preview/build.ps1      # renders README.md to .scratch/preview/
node .scratch/preview/serve.mjs            # http://127.0.0.1:8123/
```

Do not set `GH_CONFIG_DIR` for it here: `gh` on this machine keeps its login in
the keyring under the normal config path. (The old machine needed the override
because `gh` could not write to AppData there.)

The server does **not** survive a harness restart — rebuild, restart it, then open
the URL in the sidebar. See `.scratch/profile-redesign/HANDOFF.md` §7.

For copy tweaks there is a live workbench, which renders through the same GitHub
API and autosaves the file:

```powershell
node .scratch/workbench/server.mjs         # http://127.0.0.1:8124/
```

It writes `README.md` 1.2 s after the last keystroke, so coordinate with the human
before editing that file while it is open.

## Delivery

Push works from this machine as-is: `gh` is logged in (`CAI991108`, keyring) and
plain `git push origin main` succeeds through the credential helper. Do **not**
set `GH_CONFIG_DIR` first — pointing it at an empty `.tmp/gh-config` makes `gh`
report "not logged in" and the push fail. That variable is the old machine's
workaround, kept below only for when the helper genuinely breaks.

Token route, token never printed:

```powershell
$t = (gh auth token).Trim()
$b64 = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("x-access-token:$t"))
git -c http.extraHeader="Authorization: Basic $b64" push origin main
```

The old machine also needed `-c http.sslBackend=openssl` because its schannel TLS
stack was broken. This one does not: plain `git` over https works.

Network note: DNS on this network path is poisoned for some hosts —
`github-stats-extended.vercel.app` resolves into a Facebook range, so the six
stats cards never load from this box even though the page is fine. Verify image
hosts through GitHub's camo proxy or in CI, never from here.
