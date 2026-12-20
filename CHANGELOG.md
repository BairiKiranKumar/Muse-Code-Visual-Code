# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [3.0.0] - Unreleased

### Security

- F0: Restrict `museCode.executablePath` to machine scope, refuse relative paths, and ignore workspace-level overrides (B1).
- F1: Move extension sources from `source/` to repository root; stop tracking VSIX artifacts.
- F2: Split chat controller and host manager into `src/chat/` and `src/host/` modules under 400 lines each.
- F3: Add typed panel/extension protocol with runtime validation on both sides.