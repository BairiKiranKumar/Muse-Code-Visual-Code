# Install — Muse Code 2.0.0 (unofficial)

1. Coming from 1.1.2 or earlier? First run **Muse Code: Turn Off Edit Review**,
   then uninstall the old extension. 2.0.0 has a new extension ID, so it does
   not replace it, and earlier settings and folder-trust answers do not carry over.
2. In VS Code (or Antigravity): Extensions → `…` → **Install from VSIX…** →
   `muse-code-2.0.0.vsix`, then **Developer: Reload Window**.
3. Make sure the Muse Code CLI is installed and signed in (`muse login`). If it
   isn't, the panel shows a card with **Install CLI**, **Sign in** and
   **Check again**.
4. Open a project folder, press `Ctrl+Escape`, and choose **Turn on review** to
   approve edits before they are written.

Turn review off (**Muse Code: Turn Off Edit Review**) before uninstalling.
