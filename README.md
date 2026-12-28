# claudeman

A live man page for your Claude Code setup. It shows your skills, commands, agents, hooks, plugins and MCP servers in the browser.
The page changes when a file changes. It is read-only.

- **By type:** all skills together, all agents together, and so on.
- **By project:** the items of each project, then the items that all projects use.
- Each skill shows its options. A click copies the command.

## Requirements

- Node 24 or later
- macOS or Linux. The login service is for macOS only.

## Install

1. Run `npm install`.
2. Start the app:
   - On macOS, run `npm run service:install`. The page then starts at each login.
   - On Linux, run `npm start`.
3. Open http://127.0.0.1:4500.

No configuration is necessary. The app finds each project that Claude Code opened before.
It also examines these folders in your home folder, if they exist:
`Projects`, `code`, `dev`, `Developer`, `src`, `repos`, `work` and `workspace`.

After a Node upgrade or a change in `src/`, run `npm run service:install` again. The service keeps the old code until then.

To remove the service, run `npm run service:uninstall`. The logs are in `~/Library/Logs/claudeman/`.

## Configuration

To use different folders or a different port, make the file `~/.config/claudeman/config.json`. Each value is optional.

```json
{ "projectFolders": ["~/clients", "~/code"], "port": 4600 }
```

`projectFolders` replaces the list of usual folders. The app looks for projects to a depth of 4 folders.

| Variable | Effect |
|---|---|
| `PORT` | Has priority over the port in the file. |
| `CLAUDE_CONFIG_DIR` | The app reads this folder in place of `~/.claude`. |

The app reads the configuration only when it starts. Start it again after a change.

## Option descriptions

Many skills do not declare their options. A note gives a description for each option. There are two files:

- `notes/options.json` is for public skills, and it is in the repository.
- `~/.config/claudeman/notes.json` is for your own skills. It has priority, and it stays on your computer.

The key is `user/<skill>`, `<project>/<skill>` or `<plugin>/<skill>`:

```json
{ "user/deploy": { "hashes": [], "options": [{ "syntax": "staging", "description": "Deploy to the test server." }] } }
```

When a skill file changes, the page marks its descriptions as possibly out of date.

1. Compare the options with the skill file.
2. Correct the descriptions.
3. Run `npm run notes:stamp`.

## Private data

The server listens on your computer only, and the page loads nothing from the internet.
The server sends only the fields that `src/redact.ts` permits, and it masks secrets.
A detector cannot recognize each secret in free text. Do not put secrets in skill files.
