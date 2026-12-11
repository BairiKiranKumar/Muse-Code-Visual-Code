# Install — Muse Code MONO for VS Code (unofficial, v0.4.0)

v0.4.0 rebuilds the panel UI to match the four approved screens —
Chat & Composer, Model Selection, Sessions & Usage, and Account & Usage —
with their exact design tokens as local CSS (no CDN/webfonts), all custom
Meta-style components (no native selects/details/controls), and inline SVG
icons. All data is real host/session data; anything the host doesn't expose
(email/organization, cloud sessions, groups, rewind, voice, MCP contributor
usage) shows an honest empty/disabled state instead of sample numbers.

Install/upgrade: Extensions -> `...` -> **Install from VSIX...** ->
`muse-code-mono-0.4.0.vsix`, then Developer: Reload Window.
Installing replaces v0.3.1 (or older) in place. Requires the Muse
Code CLI installed and signed in (`muse login`); if it isn't found, the
panel shows the setup card with Install / Sign In / Recheck.
