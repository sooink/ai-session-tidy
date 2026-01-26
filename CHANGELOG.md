# Changelog

## 0.1.4

- Added support for Claude Code tasks
- Improve macOS background activity attribution for LaunchAgent (displays as `ai-session-tidy`)

## 0.1.3

- Fixed ignored folder patterns to match folders themselves (e.g., `/Downloads`, `/Documents`)
- Fixed log files not being cleared on service start, causing stale error messages
- Added TTY checks for interactive mode (`-i`) and confirmation prompts
- Added helpful error messages in non-TTY environments (scripts/CI)
- Changed `clean -i` to show clean "Selected items" list after selection

## 0.1.2

- Added system folder ignore patterns for watch mode
- Added automatic exclusion of macOS system folders (Library, Applications, Downloads, etc.)
- Added exclusion of hidden folders and node_modules from watching

## 0.1.1

- Fixed npm publish configuration

## 0.1.0

- Added scan command to find orphaned sessions from Claude Code and Cursor
- Added clean command with interactive mode and trash support
- Added watch command for automatic cleanup on project deletion
- Added background daemon with auto-start at login (macOS)
- Added config command for managing watch paths, delay, and depth
