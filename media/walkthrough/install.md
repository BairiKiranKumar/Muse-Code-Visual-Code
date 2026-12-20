# Install the Muse CLI

Muse Code Panel is an **unofficial** VS Code front end. It runs the `muse` you install. It is not made or endorsed by Meta.

Use the command **Muse Code: Install Muse Code CLI**, or run Meta's installer yourself:

- Windows (PowerShell): `irm https://dev.meta.ai/install.ps1 | iex`
- macOS / Linux: `curl -fsSL https://dev.meta.ai/install.sh | bash`

Then confirm with `muse --version`. Tested with **1.5.1** on Windows 11. macOS and Linux are untested until REL-1.

The extension looks up `muse` on your PATH and in the usual install folders. `museCode.executablePath` is machine-scoped; a workspace cannot point it at a binary inside the project.
