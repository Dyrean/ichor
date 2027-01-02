This is a **100% pure Blood** workspace (`package.blood` + `.blood` files) with two packages:
- Root (`main.blood`, `src/`): local HTTP/SSE/MCP server, agent harnesses, SQLite store, and CLI (`ichor`).
- `native/` (`native/main.blood`, `native/*.blood`): native desktop UI (`ichor-native`, no WebView or JavaScript).

## Blood Reference

- Run `blood guide` for syntax and language laws.
- Run `blood guide std` for typed stdlib signatures.
- Run `blood guide list` for all topics.

## Verification After Edits

Run these after making changes (`blood check` and `blood test` auto-sync disk):

```sh
blood check && blood test
(cd native && blood check && blood test)
```

When touching shell scripts, installer/launcher paths, or native builds, also run:

```sh
./tools/ci.sh scripts
./native/install.sh
blood build -o target/ichor
```

## Conventions

- **No JavaScript / Web UI:** Keep all features and UI work in Blood (`src/` and `native/`).
- **Local data layout:** User state lives under `~/.ichor/` (`ichor.db`, `native.key`, `scratch/`, `images/`, `files/`, `durable/`, `undo/`, `drafts/`). Keep deletes synced across DB, filesystem, and SSE.
- **Default agent context:** Keep ordinary prompts clean — do not inject always-on workspace or plugin tutorials into regular threads.
