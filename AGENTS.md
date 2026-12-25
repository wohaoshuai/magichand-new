# Magic Hand UI updates

After frontend changes, verify the affected interactions and build the production UI. Publish the verified frontend assets first and switch the served HTML last, without restarting the backend. Keep `public/ui-refresh.js` connected so idle tabs automatically pick up changed JS or CSS. Never discard unsent input or attachments. If another task is changing the same build, isolate the release or wait; do not publish its unfinished changes. Verify the served version and report any rollout that could not be checked.

## Draw graph CRUD

For adding, reading, updating or deleting `/draw` graph files, read [`draw/AGENTS.md`](draw/AGENTS.md) first. It documents the fast `npm run draw:crud -- ...` / `batch` CLI, data policy, validation and the `npm run draw:crud:bench` benchmark.

## UILab

`/UILab` is the standalone UI component board product (external skill source: `../ui-component-skill`, private repo `wohaoshuai/ui-component-skill`). Read [`uilab/README.md`](uilab/README.md) for routes, catalog sync (`npm run uilab:sync`), board data and the `magic-uilab` agent contract.
