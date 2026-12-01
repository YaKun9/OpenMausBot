# Usage analytics

This fork has no product telemetry or diagnostic report uploader. Desktop startup, use of the app, and crashes do not send events to the project. Local diagnostic tools read information on this computer.

The app also disables usage reporting, error reporting and self-update checks when it launches Claude Code. Its Codex CLI sessions disable analytics, feedback submission, startup update checks and OpenTelemetry export. These settings apply to child processes launched by the app.
