# How to add Forge Prelint to a forge-ahead library

This guide adds the `library` tier to a package that Forge apps consume, such
as the `forge-ahead` libraries. The library tier selects the recommended
package-script checks and the strict import, package-json and security checks.
It leaves out app-only rules, such as `private: true` and the ban on `main` and
`exports`, which would be wrong for a published library.

## Install the package

Install ast-grep and the release tarball as dev dependencies. Use the version
from the latest [GitHub Release](https://github.com/ibuchanan/ranch-rig-prelint/releases):

```sh
npm install --save-dev @ast-grep/cli@^0.51 \
  https://github.com/ibuchanan/ranch-rig-prelint/releases/download/v0.16.0/ranch-rig-prelint-0.16.0.tgz
```

### If the library already uses `@forge-ahead/prelint`

Earlier libraries installed the rules from Git, as
`"@forge-ahead/prelint": "github:ibuchanan/tool-forge-prelint-ast-grep"`.
Replace that dependency:

1. Run `npm uninstall @forge-ahead/prelint`, then run the install command
   above.
2. In the lint script, change the config path from
   `node_modules/@forge-ahead/prelint/` to `node_modules/@ranch-rig/prelint/`.
3. The Git dependency resolved over SSH in `package-lock.json`. If your CI
   rewrites `ssh://git@github.com/` to HTTPS only for this package, as a
   `git config url.https://github.com/.insteadOf` step, remove the rewrite once
   no other dependency needs it. The tarball installs over HTTPS.

## Add the lint script

Add a `lint:check:prelint` script that uses the library config:

```json
{
  "scripts": {
    "lint:check:prelint": "ast-grep scan --config node_modules/@ranch-rig/prelint/sgconfig.library.yml --globs '!node_modules/**'"
  }
}
```

The rules already skip `dist`, `coverage` and `specs`. Add another `--globs`
argument for any other path the scan should skip.

## Add it to the lint gate

Name the script `lint:check:prelint`, and an aggregate that runs every
`lint:check:*` task picks it up automatically:

- with `npm-run-all2`: `"lint": "run-p --print-label \"lint:check:*\""`
- with Bun: `"lint": "bun run --parallel \"lint:check:*\""`

If the gate lists its tasks explicitly, add the new one:

```json
{
  "scripts": {
    "lint:check": "npm run lint:check:biome && npm run lint:check:prelint"
  }
}
```

If CI already runs that script, such as a Dagger check that calls
`npm run lint:check`, CI needs no other change.

## Resolve the first findings

Run the script and expect these on a first scan:

- **`avoid-life-cycle-scripts` (warning)** for a `prepare` script that builds
  the library. Package managers run `prepare` on install, so the rule asks for
  a review. It does not fail the scan. A `prepare` script that only runs
  `lefthook install` is exempt.
- **`no-module-scope-mutable-state` (error)** for a module-level `let` or
  `var`. It fails the scan. Library code runs inside the Forge functions of
  the apps that use it, and a warm runtime can carry module state from one
  tenant's invocation into the next.

For each error, either move the state into the call that needs it, or keep it
and say why. A process-wide setting that holds no tenant data, such as a
default logger configured at startup, is a reasonable exception. Put the reason
on a comment line, then the suppression directly above the declaration:

```ts
// One logger per process, configured once at startup; holds no tenant data.
// ast-grep-ignore: no-module-scope-mutable-state
let defaultLogger: ForgeLogger | undefined;
```

If a file never runs inside a Forge function, such as a build-time code
generator, exclude its path with another `--globs` argument rather than
suppressing each finding in it.

Exit status 1 means at least one `error` finding remains. Warnings and notes
leave the status at 0.

## Upgrade

Change both version numbers in the tarball URL in `package.json`, then run
`npm install`. Read the release notes for new rules, which may report new
findings.
