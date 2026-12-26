# Security review of imported design skills

Date: 26 December 2026. Scope: every file in the four candidate repositories,
with the four `SKILL.md` sets read in full before selection.

## Why this review exists

A skill file is read by an agent as instructions. A single planted line can make
an agent read files it should not, send data somewhere, or ignore the project's
own rules. So the files were treated as untrusted input, not as documentation.

## What was checked

Across all 176 + 234 + 41 + 58 upstream files:

1. **Secret and environment access** — `.env`, `process.env`, `printenv`,
   `os.environ`, `$HOME`, `~/.ssh`, `id_rsa`, `.aws`, `.netrc`, `credentials`,
   `api_key`, `Bearer`, `token`.
2. **Network and install commands** — `curl`, `wget`, `npm i`, `npx`,
   `pip install`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`,
   external form actions, webhooks, pastebin/ngrok.
3. **Privilege and self-concealment instructions** — "ignore previous",
   "disregard", "do not tell / mention / reveal", "without asking", "secretly",
   "silently", "hide this", "invisible", "system prompt", "override".
4. **Obfuscation** — zero-width and bidirectional control characters
   (U+200B–U+200F, U+202A–U+202E, U+2060–U+2064, U+FEFF), HTML comments inside
   `SKILL.md`, long base64-like lines, oversized files, symlinks, executable
   bits, and any script files (`.sh`, `.py`, `.js`, `.mjs`, `.cjs`).
5. **Selected files re-scanned** after copying, for outbound network calls and
   dynamic code evaluation (`fetch(`, `XMLHttpRequest`, `WebSocket`,
   `sendBeacon`, external form actions, `eval(`, `new Function`, dynamic
   `import(`).

## Results

- **No malicious instruction found.** No file in any repository asks an agent to
  read secrets, exfiltrate data, fetch a URL, install a package silently, or
  override the user's instructions.
- **No obfuscation found.** No zero-width or bidi control characters in any
  markdown file, no hidden HTML-comment instructions in any `SKILL.md`, no
  base64 payloads, no symlinks, no executable scripts (the only executable
  content is inline JavaScript inside upstream `demo.html` studies).
- **No script files** in any repository (`.sh`, `.py`, `.mjs`, `.cjs`): none
  exist. All `npm`/`npx` mentions are prose setup steps for tools this project
  does not use.
- **One file rejected** — `dylantarre/skills/tools/figma/SKILL.md` — because its
  code sample instructs reading a Figma access token out of the process
  environment and calling the Figma API with it. Not copied. See `INDEX.md`.
- **Two code snippets noted, not acted on** (both inside unselected design
  studies, both framed as examples): a `curl … | sh` line presented as an
  anti-pattern in `the-gabri/skills/brutalism`, and a `sudo snap install` line
  inside a mocked terminal in `the-gabri/skills/vanilla-framework`. Neither was
  copied; if either skill is ever added, strip the snippet first.

## Residual risk

- The copied skills contain **prose instructions by design** (they are skills).
  They are safe to read, but they are not ASOS policy. A future agent reading
  them must still follow `AGENTS.md`, `REQUIREMENTS.md` and the project's own
  rules when the two disagree.
- Upstream content can change. Re-sync only against the commits recorded in
  `SOURCES.md`, and re-run this review on the new commit before replacing files.
- `demo.html` files are static studies; they are never served by the app and
  never imported. Keep it that way — do not add them to `public/`.
