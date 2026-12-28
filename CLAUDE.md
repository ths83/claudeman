# claudeman

A local, read-only man page for the Claude Code setup of one user. Design: [docs/design.md](docs/design.md).

```
fs.watch → src/watch.ts → src/scan.ts → src/redact.ts → src/server.ts (127.0.0.1:4500, SSE) → public/
```

## Commands

```bash
npm run dev               # port 4501, beside the service
npm run demo              # port 4502, a false setup from scripts/demo.ts
npm test
npm run typecheck
npm run notes:stamp       # after you compare the notes with the skill files
npm run service:install   # run it again after each change in src/
```

## Configuration

`loadConfig` in `src/config.ts` gives all values that are different for each user: folders, port and notes. Do not write such a value in
another file. `README.md` describes the file `~/.config/claudeman/config.json` and the variables.

## Rules

- **No private names in the repository.** Notes for private skills go in `~/.config/claudeman/notes.json`. Tests use false names.
  The images in `docs/images/` come only from `npm run demo`, never from a real setup.
- **Private data.** Item data goes to the browser only through `publicItem` in `src/redact.ts`. Add a new field there, and add a
  false secret for it in `test/fixture.ts`. The page never shows `env`, MCP addresses, permissions or `CLAUDE.md` files.
- **Read-only.** The app never changes a Claude file and never runs a hook.
- **No request to the internet.** The Content-Security-Policy blocks it. Inline styles and inline scripts are also blocked.
- **ASD-STE100.** All page text is in `public/text.js`. `test/ste.test.ts` examines it.
- **Font.** Monospace is for text that the user types and for files. Proportional is for text that the user reads.
- There is no build step. Node 24 runs the TypeScript directly, so use only syntax that Node can remove.
