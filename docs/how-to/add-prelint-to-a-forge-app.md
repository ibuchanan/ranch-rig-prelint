# How to add Forge Prelint to a Forge app

This guide adds Forge Prelint to a Forge app's lint gate and CI. It assumes the
app is in reasonable shape. If a first scan reports more than you can fix at
once, work through the
[adoption tutorial](../tutorials/adopt-prelint-in-an-existing-forge-app.md)
instead, which brings in the rules one step at a time.

## Choose a tier

| Tier          | Use it when                                           | Blocks on findings |
| ------------- | ----------------------------------------------------- | ------------------ |
| `recommended` | You want advice without a gate.                       | No                 |
| `strict`      | The app is headed for production.                     | Yes                |
| `atlassian`   | The app is an Atlassian open-source repository.       | Yes                |
| `ecosol`      | The app follows the ecosol sample and demo templates. | Yes                |

Each tier includes every rule from the tiers above it in this table. The
README's [tier reference](../../README.md#tiers) lists what each one checks.
The examples below use `strict`. Change the config filename for another tier.

## Install the package

Install ast-grep and the release tarball as dev dependencies. Use the version
from the latest [GitHub Release](https://github.com/ibuchanan/ranch-rig-prelint/releases):

```sh
npm install --save-dev @ast-grep/cli@^0.51 \
  https://github.com/ibuchanan/ranch-rig-prelint/releases/download/v0.16.0/ranch-rig-prelint-0.16.0.tgz
```

npm records the package as `@ranch-rig/prelint`. If npm reports an
`allow-scripts` warning for `@ast-grep/cli`, approve it in your script-approval
workflow and run `npm install` again: the install script selects the native
binary for your platform.

## Add the lint script

Add a `lint:check:prelint` script to `package.json`:

```json
{
  "scripts": {
    "lint:check:prelint": "ast-grep scan --config node_modules/@ranch-rig/prelint/sgconfig.strict.yml --globs '!node_modules/**'"
  }
}
```

Keep the `--globs '!node_modules/**'` argument, so the scan does not walk your
dependencies.

If your `lint` script runs every `lint:check:*` task, as Drop Calf apps do with
`run-p` from `npm-run-all2`, it picks up the new script by name:

```json
{
  "scripts": {
    "lint": "run-p --npm-path npm --print-label \"lint:check:*\""
  }
}
```

Otherwise, add `npm run lint:check:prelint` to whichever script or CI job
should fail early on findings.

## Run it in CI

Run the script as a CI step:

```sh
npm run lint:check:prelint
```

In GitHub Actions, append `--format github` to turn findings into annotations
on the pull request:

```sh
npm run lint:check:prelint -- --format github
```

The scan exits with status 1 when it reports an `error` finding, and with
status 0 when every finding is a warning, note or hint. A status greater than 1
means the scanner or its configuration failed. Don't append `|| true`, or you
will hide a broken scan as well as real findings.

## Keep a finding you have decided to accept

To keep a match in TypeScript or JavaScript, put an `ast-grep-ignore` comment
directly above it. Put the reason on its own comment line above that:

```ts
// One logger per process, configured once at startup.
// ast-grep-ignore: no-module-scope-mutable-state
let defaultLogger: ForgeLogger | undefined;
```

YAML files take the same comment with `#`. JSON files such as `package.json`
can't hold comments, so turn the rule off for the whole scan instead. Record
the reason where your team keeps such decisions, such as in the commit message:

```json
{
  "scripts": {
    "lint:check:prelint": "ast-grep scan --config node_modules/@ranch-rig/prelint/sgconfig.strict.yml --globs '!node_modules/**' --off=prefer-forge-fetch"
  }
}
```

The flag needs the `=` sign. Repeat it to turn off more than one rule.

## Scan part of a repository

In a monorepo, pass the app's directory so the package rules don't judge
library packages as if they were apps:

```sh
ast-grep scan --config node_modules/@ranch-rig/prelint/sgconfig.strict.yml \
  --globs '!node_modules/**' apps/issue-glance
```

## Upgrade

Change both version numbers in the tarball URL in `package.json`, then run
`npm install`. Read the release notes for new rules, which may report new
findings.
