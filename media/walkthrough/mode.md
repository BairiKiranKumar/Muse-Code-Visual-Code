# Choose a permission mode

Set **Muse Code: Default Mode** (`museCode.defaultMode`) to `ask`, `accept` (Edit automatically), or `plan`. You can still change mode per chat with `Shift+Tab` in the composer.

| Mode | File edits | Shell |
| --- | --- | --- |
| Ask before edits | Diff, then wait | Muse decides when to ask. Needs a working Muse OS sandbox. |
| Edit automatically | Written, with a checkpoint | Follows Muse's own rules |
| Plan | Blocked | Read-only |
| Auto | Written, with a checkpoint | Runs, with no approval cards. Confirmed once, the first time you select it. |

**Limit:** while the sandbox is missing (`setupRequired`), shell tools fail before any card. Ask does not promise a card per command. Auto is not available in Restricted Mode. `:unrestricted` is not offered.

Changing the Default Mode setting completes this step.
