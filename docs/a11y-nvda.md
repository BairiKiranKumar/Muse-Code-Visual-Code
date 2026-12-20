# NVDA manual verification checklist (Muse Code panel 3.0.0)

**Status: not yet run by a human.** This document lists what a human tester with NVDA on Windows should verify after automated axe scans pass in the Playwright harness.

## Setup

- Windows 11, VS Code with this extension, NVDA current stable.
- Test four themes: Light Modern, Dark Modern, High Contrast Dark, High Contrast Light.
- Panel widths 320 px and 600 px.

## Connection and announcements

- [ ] When Muse connects, NVDA speaks "Connected to Muse" once (not on every status tick).
- [ ] When a turn starts, NVDA speaks "Muse started".
- [ ] When Muse needs approval, NVDA speaks the approval summary; composer keeps focus until you press Ctrl+Enter.
- [ ] When a turn finishes, NVDA speaks "Muse finished".
- [ ] Errors are spoken; streaming reply text is **not** spoken word by word.

## Approval guard (B5)

- [ ] With an approval card visible and focus in the composer, typing Space/Enter does not activate a choice.
- [ ] Digit keys 1–9 do nothing when focus is outside the card.
- [ ] Inside the card, after 500 ms, digit keys activate the matching choice.
- [ ] Ctrl+Enter moves focus to the first choice on the waiting card.

## Keyboard and focus

- [ ] Tab through header, transcript, composer, and cards without traps; focus ring visible.
- [ ] Shift+Tab from composer cycles permission mode and is announced.
- [ ] Esc closes menus, suggestions, or views and returns focus sensibly.
- [ ] Suggestion list (@ and /) behaves as a combobox with arrow keys and Enter.

## Layout and motion

- [ ] At 200% zoom, Send, Stop, and mode remain reachable; no horizontal page scroll.
- [ ] With "Reduce motion" on, looping agent/composer animations stop.

## About and links

- [ ] About view in More menu: version, author links, unofficial notice read correctly.
- [ ] External links are opened by the editor, not inside the webview.

Record the date, NVDA version, VS Code version, and any failures in the issue tracker. Do not mark this release as NVDA-verified until all boxes are checked by a person.