# Stalopxasine acceptance run

`npm run test:stalopxa` drives the built server (`build/index.js`) as a real MCP client
over stdio against a real Godot editor opened on a **lab worktree** of the Stalopxasine
game, and checks results on disk or with Godot itself. It is not part of `npm test`.

## Lab setup (once)

```bash
git -C ~/godot/StalopxasineRemaster worktree add --detach ~/godot/StalopxasineRemaster-mcp-lab
```

The lab's `project.godot` must have `[godot_mcp] editor_port=…` (any value; the run sets
it to `STALOPXA_EDITOR_PORT`, default 9092). Each run then:

- syncs `addons/godot_mcp_server/` into the lab (`rsync -a`, no `--delete`) and re-applies
  the pinned-port patch to `websocket_server.gd`;
- runs `godot --headless --import`, starts `godot --headless --editor` on the lab (port
  9092), stops it at the end (`STALOPXA_EDITOR_WINDOWED=1` for a windowed editor);
- writes probe files only under `res://_mcp_probe/` and deletes it afterwards;
- after every test asserts `git status` of the lab is clean except the addon and the
  port line — a tool that writes anything else fails the test.

Env: `STALOPXA_LAB` (lab path), `GODOT_PATH` (default: `godot` on PATH),
`STALOPXA_PROFILE` (server `GODOT_MCP_PROFILE`, default `stalopxa`).

Remove the lab: `git -C ~/godot/StalopxasineRemaster worktree remove --force ~/godot/StalopxasineRemaster-mcp-lab`.
