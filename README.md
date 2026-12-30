# claudeman

**A live man page for your Claude Code setup.** It shows your skills, commands, agents, hooks, plugins and MCP servers on one page.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/by-type-dark.webp">
  <img src="docs/images/by-type-light.webp" alt="The claudeman page. The sidebar has a colored tab for each type of item. The list shows each skill with its options and its origin." width="1280">
</picture>

A Claude Code setup is in many folders: `~/.claude`, your plugins and each of your projects. It is easy to forget what you have, and how to start it.
`claudeman` finds all of it and shows it in one place.

- **Complete:** it finds the items of your home folder, your plugins, claude.ai and all your projects. It also finds the hooks that the `cmux` app adds.
- **Live:** when you change a file, the page changes in less than 1 second.
- **Useful:** each skill shows its options with a short description. Click an option to copy the full command.
- **Private:** it runs only on your computer, and it hides secrets.
- **Safe:** it is read-only. It never changes a file and never runs a hook.

## Quick start

You must have [Node](https://nodejs.org) 24 or later, on macOS or Linux.

1. Get the code and install the packages:

   ```bash
   git clone https://github.com/ths83/claudeman.git
   cd claudeman
   npm install
   ```

2. Start `claudeman`.

   On macOS, this command starts it now and at each login:

   ```bash
   npm run service:install
   ```

   On Linux, or to start it one time only:

   ```bash
   npm start
   ```

3. Open **http://127.0.0.1:4500**.

No configuration is necessary.

**Do you want to see it first?** Run `npm run demo`, then open http://127.0.0.1:4502. The demo shows a false setup, and does not read your files. The images on this page come from the demo.

## Two views

Use the buttons in the sidebar, or the `v` key, to change the view. The page remembers your last view.

**By type** shows all skills together, all agents together, and so on. Use it to find an item when you do not know its location.

**By project** shows what each project has. Each project has its own color. Root, claude.ai, the apps and the plugins come last, because all projects use them.

![The view by project. Each project has a wide band in its own color, with its name and its folder. Its skills, agents and MCP servers are below the band.](docs/images/by-project.webp)

### Hide the items from Claude

Select **Hide the items from Claude** in the sidebar to see only the other items. This hides the claude.ai items and each plugin from a marketplace of Anthropic.
It also hides a plugin that a different author publishes in such a marketplace. The page remembers your selection, and "Problems" continues to show all files with an error.

The page also works in a narrow window, beside your editor or your terminal:

<img src="docs/images/narrow.webp" alt="The view by project in a narrow window. The tabs are in one row above the list." width="300">

## The options of a skill

Open a skill to see its synopsis, its options, its origin and its full text.

![The page of the skill "deploy". It shows the synopsis and the options staging, production, rollback and status, each with a description.](docs/images/skill.webp)

`claudeman` reads the options from the skill file. To show the options of your own skill, add a list below the heading `Options`:

```markdown
## Options

- `staging`: Deploy to the test server.
- `production`: Deploy to the public server.
```

It also reads `argument-hint`, and examples such as `"/deploy staging"` in the description.
If you do not want to change the skill file, write a [note](#your-own-notes).

## Keys

| Key | Function |
|---|---|
| `/` | Go to the search field |
| `j`, `k` | Go to the next or the previous item |
| `Enter` | Open the item |
| `Esc` | Go back to the index |
| `v` | Change the view |
| `?` | Show the keys |

## Configuration

`claudeman` finds each project that Claude Code opened before. It also examines these folders in your home folder, if they exist:
`Projects`, `code`, `dev`, `Developer`, `src`, `repos`, `work` and `workspace`.

To use different folders or a different port, make the file `~/.config/claudeman/config.json`. Each value is optional.

```json
{ "projectFolders": ["~/clients", "~/code"], "port": 4600 }
```

`projectFolders` replaces the list of usual folders. The app looks for projects to a depth of 4 folders.

| Variable | Effect |
|---|---|
| `PORT` | Has priority over the port in the file. |
| `CLAUDE_CONFIG_DIR` | The app reads this folder in place of `~/.claude`. |

The app reads the configuration only when it starts. After a change, start it again. On macOS, run `npm run service:install`.

### Your own notes

A note gives a description for each option of a skill, without a change to the skill file. There are two files:

- `notes/options.json` is for public skills, and it is in the repository.
- `~/.config/claudeman/notes.json` is for your own skills. It has priority, and it stays on your computer.

The key is `user/<skill>`, `<project>/<skill>` or `<plugin>/<skill>`:

```json
{
  "user/deploy": {
    "hashes": [],
    "options": [{ "syntax": "staging", "description": "Deploy to the test server." }]
  }
}
```

After you write or correct a note, run `npm run notes:stamp`. It records the version of the skill file.
When the skill file changes later, the page marks the note as possibly out of date.

## Private data

The server listens only on your computer, and the page loads nothing from the internet.

| Item | The page shows | The page never shows |
|---|---|---|
| Skills, commands, agents | The name, options and full text | The full text of a file that contains a secret |
| Hooks | The event and the command | Tokens and passwords in the command |
| MCP servers | The name and the type of connection | The address, arguments, headers and environment |
| Settings | The hooks and the plugins | Your account, permissions and environment |
| `CLAUDE.md` files | Nothing | The text |

Your home folder shows as `~`, and e-mail addresses are hidden.

> [!WARNING]
> A detector cannot recognize each secret in free text. Do not put secrets in skill files.

## Problems and solutions

| Problem | Solution |
|---|---|
| The page does not open. | On macOS, read `~/Library/Logs/claudeman/err.log`. Then run `npm run service:install` again. |
| "Another program uses port 4500" | Set a different `port` in the [configuration](#configuration). |
| A project does not show. | A project shows only if it has a skill, command, agent, hook or MCP server. Also make sure that its folder is in `projectFolders`. |
| A built-in skill does not show. | Skills such as `/code-review` are inside Claude Code and have no file. Type `/` in Claude Code to see them. |
| "Problems" shows a number. | Click it. The page shows each file with an error, and how to correct it. |
| The service stops after a Node upgrade. | Run `npm run service:install` again, because the service uses the path of the old Node. |

## How it works

```mermaid
flowchart LR
  files["Your Claude Code files"] -- "a file changes" --> scan["Scan"]
  scan --> mask["Mask the secrets"]
  mask --> server["Local server"]
  server -- "live update" --> page["Page in the browser"]
```

There is no build step and no framework. [docs/design.md](docs/design.md) gives the decisions and their reasons.

## Update and remove

To update, get the new code. Then run `npm install` and `npm run service:install`.

To remove the service, run `npm run service:uninstall`. Then delete the `claudeman` folder and `~/.config/claudeman`.

> [!CAUTION]
> `~/.config/claudeman` contains your own notes. Keep a copy if you want to use them again.

## Develop

```bash
npm run dev         # port 4501, starts again after a change in src/
npm run demo        # port 4502, with a false setup
npm test
npm run typecheck
```

## License

[MIT](LICENSE). The font is [Recursive](https://github.com/arrowtype/recursive), with the SIL Open Font License 1.1.
