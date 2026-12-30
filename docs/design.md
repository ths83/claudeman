# claudeman: a live man page for the Claude Code setup

## Context

A Claude Code setup is in many places: `~/.claude`, plugins, skills that claude.ai synchronizes, and each project. No single page shows all of it.

**Result:** a page on this computer that lists each item, and shows a file change in less than 1 second without a page reload.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| Small Node app, launchd | Little code. The URL always works. | **Selected** |
| Small Node app, manual start | No background process, but the page is often not available. | Rejected |
| React + Fastify | More code and a build step. | Rejected |

## Goals and limits

- The page is read-only. It never changes a Claude file and never runs a hook.
- Skills that are inside the Claude Code program (for example `/code-review`) have no file. The page says this in a note at the end of the index. It does not show a fixed list, because that list would become incorrect.
- Session history, memory files and permission rules are not on the page.
- `CLAUDE.md` files, the status line and output styles are not on the page, because they are not commands or tools.

## Structure

Node 24 runs the TypeScript directly, so there is no build step. There are three runtime dependencies: `yaml`, `markdown-it` and the font package.

| File | Function |
|---|---|
| `src/config.ts` | The values that are different for each user |
| `src/sources.ts`, `src/scan.ts` | Find the folders and make the items |
| `src/frontmatter.ts` | YAML, with a line-by-line fallback |
| `src/options.ts` | Finds the options of a skill or command |
| `src/redact.ts` | The only exit for data: field allowlist and secret detection |
| `src/watch.ts` | `fs.watch`, debounce and fallback scan |
| `src/server.ts` | HTTP and SSE |
| `public/` | The page, without a framework |

### Data model

`Option = { syntax, description, origin: declared | text | notes, stale }`

- `Item` is in `src/types.ts`.
- `kind`: skill, command, agent, hook, plugin, mcp.
- `scope`: user, plugin, synced, project, managed, app.
- `status`: active or disabled.
- `fromClaude`: true for a `synced` item, and for each item of a plugin from an Anthropic marketplace. The page uses it to hide these items.
- `id`: a hash of kind, scope, path and name (for a hook: event and index).

### Sources

| Source | Read |
|---|---|
| User | `~/.claude/{skills,commands,agents}`, `settings.json`, `settings.local.json`, and `mcpServers` in `~/.claude.json` |
| Disabled | `~/.claude/skills-disabled`. Ignore `.trash`, `.staging` and `.bucket-*`. |
| Synced | `~/.claude/skills/synced/*/*/SKILL.md` |
| Plugins | `plugins/installed_plugins.json` gives each `installPath`. Read `plugin.json`, `skills/`, `agents/`, `commands/`, `hooks/hooks.json` and `.mcp.json`. `enabledPlugins` gives the status. Two projects can use two versions of one plugin, so keep the versions apart. The repository owner in `plugins/known_marketplaces.json` shows if a marketplace is from Anthropic. Only the result goes to the browser. |
| Projects | The union of the project paths in `~/.claude.json` and each folder with `.claude/`, `.mcp.json` or `CLAUDE.md` below the project folders (maximum depth 4). Skip `node_modules`, `.git`, `.worktrees`, `/` and the home folder itself. |
| Managed | `managed-settings.json` in the system folder of macOS or Linux, if it exists |
| Apps | The newest `.json` file in `~/.cmuxterm/claude-settings`. The `cmux` app gives this file to Claude Code with `--settings`. |

Hooks also come from the frontmatter of skills and agents.

### Options of each skill and command

Most skills have no `argument-hint`. Most `--flags` in the text belong to other tools: `smart-commit` contains `--amend`, which is a `git` flag. A search for all flags would thus show false options. `options.ts` uses these sources, in this order of priority:

1. **Notes**: `notes/options.json` for public skills and `~/.config/claudeman/notes.json` for private skills. Each entry keeps a hash of the skill file.
2. **Declared text**: a list below a heading `Options`, `Args`, `Arguments` or `Usage`, or below `$ARGUMENTS` (for example `understand`).
3. **`argument-hint`** in the frontmatter. This gives the syntax, and frequently no description.
4. **Examples** in the description that start with the name of the skill, such as `/deploy staging`.

Rules:

- When a skill file changes, its note can be incorrect. The page then shows the options from sources 2 to 4 first, and marks the note "can be out of date".
- A new skill gets its options from sources 2 to 4 immediately. If there are none, the page says "No declared options. You can add free text after the name."
- A skill with `user-invocable: false` shows "Claude uses this skill automatically", not a command.
- The page never changes a skill file.

### Known traps

- **Frontmatter is not always correct YAML.** A description that contains `: ` breaks a strict parser. On an error, use the line-by-line fallback and keep the item.
- **One bad file must not stop the scan.** The item gets a warning, and the page shows it in "Problems".
- **A half-written JSON file:** keep the last good result and scan again after 250 ms.
- **A skill can be a symlink.** FSEvents does not follow symlinks, so also watch the real path of each linked skill.

### Real-time updates

1. `fs.watch(…, { recursive: true })` watches `~/.claude` and the project folders. A non-recursive watch on the home folder finds changes to `~/.claude.json`, because an atomic save replaces that file.
2. A path filter ignores `projects/`, `sessions/`, `history.jsonl`, `node_modules` and similar paths, because Claude Code writes to them all the time.
3. A 150 ms debounce groups the events. Then the server scans and compares the hash of the result.
4. If the result is different, the server sends an SSE `changed` event with the ids of added, changed and removed items.
5. The browser gets the new data and draws it again. It keeps the scroll position, the search text and the open item. Changed items flash for a short time.
6. A scan each 60 seconds is the backstop for lost events. `EventSource` connects again automatically, and the page then loads all data again.

### API

- `GET /api/items`: all items without the body text.
- `GET /api/items/:id`: one item with its Markdown as HTML.
- `GET /api/events`: SSE.
- `GET /api/health`: `{ ok, pid }`.

### Protection of sensitive information

All data goes through `redact.ts` before it goes to the browser. The rule is "refuse by default": a field that is not on the allowlist does not leave the server.

| Data | The page shows | The page never shows |
|---|---|---|
| Settings, `~/.claude.json` | Hooks, plugin names | All other keys, account data, permission rules |
| `env` | Nothing | Names and values |
| MCP servers | Name, transport, scope | URL, arguments, headers, environment |
| Hooks | Event, matcher, masked command (maximum 400 characters) | Tokens, passwords, credentials in URLs, the path of a URL |
| Skills, commands, agents | Name, description, options, full text | Full text of a file in which the server finds a secret |
| `CLAUDE.md`, rules | Nothing | The text, because it can contain private data |

- **A secret in a skill hides its full text.** The page shows a warning in "Problems" with the file name, but not the secret. The detector looks for known token formats, private keys, `password=`-type pairs, credentials in URLs and long random strings.
- E-mail addresses are masked. The home folder shows as `~`, so the user name does not appear.
- The server never reads `.env`, `.mise.toml`, `.credentials.json`, history, sessions or memory files.
- Error messages and logs contain file names only, never file text.
- The server listens on `127.0.0.1` only, sends no CORS header, and refuses a different `Host` or a cross-site request. Thus another website cannot read the page data.
- The page loads nothing from the internet: no fonts, no CDN, no analytics. A strict Content-Security-Policy enforces this. Responses use `Cache-Control: no-store`.
- The API accepts an `id`, never a path. `markdown-it` runs with `html: false`, because plugin text comes from other people.

**Limit:** no detector can recognize each secret in free text. The allowlist is thus the primary protection, and the detector is the second one.

### Text: ASD-STE100

The rules apply to:

- All page text: labels, buttons, help, messages for empty results and errors.
- The option descriptions in the notes.
- `README.md`, `CLAUDE.md`, `docs/design.md`, code comments and commit messages.

Main limits: 20 words for an instruction, 25 words for a description, active voice, simple tenses, no `-ing` verb forms, no phrasal verbs, and the articles stay. One word has one meaning: the page always uses "option", never "flag" or "argument" for the same thing.

**Exception:** the page shows the names, descriptions and full text of the skill files without a change of style, because other people wrote them. A change could also make them incorrect. Option descriptions from source 2 (declared text) are also original text.

Page text is in one file, `public/text.js`, so a test can examine it. `test/ste.test.ts` examines that file and `notes/options.json` for sentence length, contractions, `-ing` verb forms and a list of phrasal verbs. A short list permits technical names. The test cannot find all errors, so I also read all the text against the rules.

### Visual design (from the `frontend-design` skill)

**Idea: a printed reference manual with color index tabs.** Each kind of item has one color. The same color marks its tab, its command names and its search results. The tabs are the one bold element. All other parts stay quiet.

**Font: Recursive** (OFL license, one local 74 KB file, `@fontsource-variable/recursive`, `latin-mono`). One font family has a proportional form and a monospace form, so the form has a meaning:

- **Monospace = text that you type or that is a file:** `/deploy staging`, paths, hook commands.
- **Proportional = text that you read:** descriptions, labels, headings.

| Use | Form | Size / line | Weight |
|---|---|---|---|
| Item title | mono | 32 / 38 px | 800 |
| Kind heading | proportional | 22 / 28 px | 750 |
| Man section heading | proportional | 16 / 24 px | 700 |
| Body text | proportional | 16 / 26 px, maximum 72 characters | 400 |
| Command, option | mono | 15 / 24 px | 600 |
| Scope, path, time | proportional or mono | 13 / 20 px | 450 |

**Base colors**

| Name | Light | Dark | Use |
|---|---|---|---|
| Cover | `#F5B82E` | `#2A3158` | Sidebar and top bar |
| On cover | `#1C2340` | `#F8C54A` | Text on the cover |
| Paper | `#FBFCFE` | `#171C33` | Content |
| Well | `#EDF0F6` | `#202744` | Command block, selected line |
| Ink | `#1C2340` | `#E9ECF7` | Text |
| Muted | `#545C78` | `#A7AFCB` | Secondary text |
| Field | `#7A829C` | `#7F88AA` | Borders of controls |

**Tab colors**

| Kind | Light | Dark |
|---|---|---|
| Skills | `#2B50C8` | `#93AEFF` |
| Commands | `#A62B7B` | `#F29BD0` |
| Agents | `#0B7158` | `#6FD3B2` |
| Hooks | `#B23A1E` | `#FF9F85` |
| Plugins | `#6A45B5` | `#C3A8FF` |
| MCP servers | `#176A8C` | `#7CCBEA` |

I calculated the contrast. All text pairs are 5.2:1 or higher (WCAG AA is 4.5:1), and control borders are 3.7:1 or higher. A color never carries a meaning alone: each tab also has a text label.

**Project colors:** the view by project has 9 colors for projects and 3 fixed colors for Root, claude.ai and the plugins (`.p-*` in `style.css`).
The browser keeps the color of each project, so a new project does not change the others. After 9 projects, the colors occur again.
The minimum contrast with the paper is 5.05:1.

**Rules of the design**

- Left alignment. Sections use space, not boxes or shadows. Only the command block has a background.
- Headings use sentence case ("Options", not "OPTIONS"), because this is easier to read. The man section order stays.
- One automatic movement only: when a file changes, the tab color goes across the changed line one time, then goes away. This shows the live update. With `prefers-reduced-motion`, a static mark replaces it.
- The yellow cover prevents the usual look of a black terminal page.

### Page

The page has two views of the same items: by type (the default) and by project (`?view=project`).
A plugin for one project belongs to that project. With many projects, only the list of tabs scrolls.

A checkbox hides the items from Claude (`?claude=hide`). It is not selected by default. It has no effect on the detail view or on "Problems", so links work and errors stay visible.

At 390 px, the cover becomes a top bar with the search field, and the tabs become one row that scrolls.

- The first view is the index: each kind is a section, and each item is one line with name, scope and short description.
- Hooks are in groups by event, with matcher, command and source.
- Each index line also shows the option names. The user sees the options without a click.
- A click on a command or an option copies it, for example `/deploy staging`.
- Plain labels explain each kind in one sentence, for example "Hooks: scripts that run automatically".
- A long description shows a short first sentence. The full description is in the detail view.
- Empty results, a lost connection and a removed item each have a clear message and a next step.
- All functions work with the mouse only. The keys are a shortcut, and `?` shows them.
- Search covers name, description and options. The URL hash holds the open item, so a link to it works.
- Keys: `/` search, `j`/`k` move, `Enter` open, `Esc` back.
- Light and dark mode follow the system. A button changes the mode. Keyboard focus is always visible.
### Service

`scripts/service.ts` installs a launchd service with the label `local.claudeman`. It waits until launchd removes the old service, then compares the
process id of the answer with the id from launchd. Thus a different program on the same port cannot look like a good install.

## Measured limits

On an Apple computer with 60 projects and 1,000 items, the start takes 0.25 s, a search takes 0.05 s, and a live change takes 0.35 s.
Thus the page draws all items and does not need a virtual list.
