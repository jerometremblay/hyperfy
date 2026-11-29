# Hyperfy agent instructions

## App properties

- Use live app properties (`live: true` and the `props` event) wherever changes can be applied safely to a running app. Reserve rebuilds for settings that actually require them.

## 3333 test world

- The test world is `https://monstre.duckdns.org:3333`, configured as profile `online-world` and scene `local-world` in `../hyperfy-world-jerome`.
- Automatically publish each completed change Jérôme intends to test on 3333 in the same turn. Do not wait for a separate deploy request.
- Do not create Git commits or push to GitHub unless Jérôme explicitly asks.

### Hyperfy runtime code in this checkout

- Run `npm run build` after runtime or client code changes.
- Before claiming the build is live, check the TCP 3333 listener with `lsof -nP -iTCP:3333 -sTCP:LISTEN` and verify its working directory with `lsof -nP -a -p <pid> -d cwd`. The expected runtime serves this checkout's `build/public` directory.
- Verify the live page and status endpoint respond, then compare the served JavaScript entry asset with the corresponding file in `build/public` (for example, by SHA-256). Refreshing the browser loads the new client bundle.
- A client-only change needs the rebuilt bundle and a browser refresh. A server-runtime change also needs a restart of the confirmed server process, followed by health and live-page verification. Never restart a listener whose working directory does not match this checkout.
- Do not use `worldsync deploy` for engine or client runtime code; it only updates mapped world app blueprints and their assets.

### World and app assets

- Inspect the current source, `worldsync.config.json`, and `.worldsync/destinations/online-world.json` before deployment. Do not print or copy token values.
- For an existing mapped app, review the planned change before deploying:

  ```sh
  npm run worldsync -- diff --root ../hyperfy-world-jerome --object <object-key> --profile online-world
  npm run worldsync -- deploy --root ../hyperfy-world-jerome --object <object-key> --profile online-world
  ```

- Use `worldsync bootstrap` only when the requested change is a whole-scene deployment. Stop if the guarded path reports an unexpected live-state conflict that cannot be reconciled safely.
- Verify deployed app fields and referenced asset hashes from the live API after deployment. Report build, deployment, and browser checks separately.
