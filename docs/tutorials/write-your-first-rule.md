# Tutorial: Write your first Forge Prelint rule

In this tutorial, we add a rule to Forge Prelint and take it through
everything the repository asks of a rule: a matcher, tests, a snapshot, and the
metadata that justifies its severity. Our rule is `no-package-bin`. It notes
when a Forge app's `package.json` declares `bin`, a field for command-line
tools that nobody installs an app as. It joins the existing `no-package-main`,
`no-package-types` and `no-package-exports` rules.

We work on a throwaway branch. It takes about 45 minutes.

## Before you start

You need Node.js 24, npm, Bash, jq, and Mike Farah's yq v4. Other tools named
`yq` won't work.

Clone the repository, install its dependencies and create a branch:

```sh
git clone https://github.com/ibuchanan/ranch-rig-prelint.git
cd ranch-rig-prelint
npm install
git switch -c tutorial/no-package-bin
```

## Step 1: Read a neighbor

Rules live at `rules/<tier>/<category>/<rule-id>.yml`. Ours belongs with the
other package metadata rules in `rules/recommended/package-json/`. Open the
closest neighbor:

```sh
cat rules/recommended/package-json/no-package-main.yml
```

Notice its parts. `id`, `language`, `severity` and `message` say what is
reported. `note` explains why. `rule` is the matcher. `files` and `ignores`
say where it runs. `metadata` records the reasoning behind all of it. We'll
write ours in that order of need, starting with the matcher.

## Step 2: Write a matcher and watch it fire

Create `rules/recommended/package-json/no-package-bin.yml` with only the parts
ast-grep needs:

```yaml
id: no-package-bin
language: Json
severity: info
message: >
  package.json shouldn't declare bin. A Forge app is deployed, not installed
  as a command-line tool.
rule:
  kind: object
  inside:
    kind: document
  has:
    kind: pair
    regex: '^"bin"\s*:'
files:
  - "**/package.json"
```

The matcher finds the top-level object of the document, then a pair inside it
whose key is `"bin"`.

Make a sample package to try it on. `.scratch/` is ignored by Git:

```sh
mkdir -p .scratch/try-bin
cat > .scratch/try-bin/package.json <<'EOF'
{
  "name": "issue-glance",
  "private": true,
  "bin": "scripts/cli.js"
}
EOF
```

Run only our rule against it:

```sh
./node_modules/.bin/ast-grep scan \
  --rule rules/recommended/package-json/no-package-bin.yml \
  --report-style short .scratch/try-bin
```

```
.scratch/try-bin/package.json:1:1: note[no-package-bin]: package.json shouldn't declare bin. A Forge app is deployed, not installed as a command-line tool.
```

Our rule works. ast-grep shows the `info` severity as `note`.

## Step 3: Write tests

Every rule has a test file at the same path under `rule-tests/`. Create
`rule-tests/recommended/package-json/no-package-bin.test.yml`:

```yaml
id: no-package-bin
valid:
  - |
    {
      "private": true,
      "scripts": {
        "forge:deploy": "forge deploy"
      }
    }
  # A nested key named bin is not the package's bin field
  - |
    {
      "config": {
        "bin": "tools/run.js"
      }
    }
invalid:
  - |
    {
      "bin": "scripts/cli.js"
    }
  - |
    {
      "bin": {
        "issue-glance": "scripts/cli.js"
      }
    }
```

`valid` cases must not match. `invalid` cases must. The second valid case
checks that the matcher only looks at the top level.

Run the tests for our rule:

```sh
./node_modules/.bin/ast-grep test --test-dir rule-tests --filter no-package-bin
```

The run fails, and ends like this:

```
[Wrong] No no-package-bin baseline found.
...
FAIL no-package-bin  ..WW

Error: test failed. 0 passed; 1 failed;
Help: Test failed due to mismatching snapshots. Run with `--update-all` to update all snapshots, or `--interactive` to update selectively.
```

The two dots are the valid cases, which passed. The two `W`s are the invalid
cases, which matched, but have no recorded snapshot to compare against yet. A
snapshot records exactly what each match covers, so a later change in
behavior shows up as a diff. Read the generated snapshots above the summary:
each covers the whole object and the `"bin"` pair. That's what we want, so
accept them:

```sh
./node_modules/.bin/ast-grep test --test-dir rule-tests --filter no-package-bin --update-all
```

```
PASS no-package-bin  ..UU
```

Run the tests once more without `--update-all`:

```
PASS no-package-bin  ....

test result: ok. 1 passed; 0 failed;
```

The snapshot is saved as `rule-tests/__snapshots__/no-package-bin-snapshot.yml`.

## Step 4: Pass the authoring checks

ast-grep is satisfied, but the repository asks more of a rule. Run its
authoring check on our file:

```sh
bash scripts/check-authoring.sh rules/recommended/package-json/no-package-bin.yml
```

```
rules/recommended/package-json/no-package-bin.yml: category: category: match the containing category; preview category.yq
rules/recommended/package-json/no-package-bin.yml: metadata: metadata: declare a top-level mapping
rules/recommended/package-json/no-package-bin.yml: native-globs: native-globs: declare an explicit ignores string sequence
...
Authoring checks failed: 10 findings.
```

Every rule has to say why it exists, how sure it is, how much a violation
matters, and where it applies. Replace the whole file with this complete
version:

```yaml
id: no-package-bin
language: Json
severity: info
message: >
  package.json shouldn't declare bin. A Forge app is deployed, not installed
  as a command-line tool.
note: >
  bin tells npm which executables to link when someone installs this package.
  Nobody installs a Forge app with npm, so the field promises a command that
  never exists. Run app tooling through package.json scripts instead.
  npm package.json fields reference:
  https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#bin
metadata:
  category: package-json
  precision: medium
  precision-rationale: >
    The matcher reports a bin pair on the root package object only.
    rule-tests/recommended/package-json/no-package-bin.test.yml covers string
    and object bin values, a nested bin key that must not match, and a package
    without bin. The matcher cannot tell a deployable Forge app from an internal
    tooling package in the same repository; that distinction is an assessment gap.
  impact: low
  impact-rationale: >
    An unused bin field misleads maintainers about how the app is used, but npm
    documents it only for installed packages, so it does not break a Forge build
    or deployment.
  references:
    - https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#bin
  scope-profile: [package-json, tests]
rule:
  kind: object
  inside:
    kind: document
  has:
    kind: pair
    regex: '^"bin"\s*:'
files:
  - "**/package.json"
ignores:
  - "**/node_modules/**"
  - "**/dist/**"
  - "**/coverage/**"
  - "**/specs/**"
```

What we added:

- `note` gives the reason and a link, which every finding shows.
- `category` matches the directory, `package-json`.
- `precision` is `medium`: a match really is a `bin` field, but some packages
  in a Forge repository are tooling, not the app. The rationale cites our test
  file and says so.
- `impact` is `low`: the field misleads, but breaks nothing.
- `references` lists the source behind the policy.
- `scope-profile: [package-json, tests]` says the rule runs on package files
  anywhere, including test fixtures. The `ignores` list is the standard set
  that profile requires.

Run the authoring check again:

```
Authoring checks passed (REVIEW lines remain unvalidated).
```

## Step 5: See why the severity is `info`

We wrote `severity: info`, but we didn't get to choose it. The repository
calculates it from precision and impact. Medium precision and low impact give
`info`. Ask the severity report:

```sh
bash scripts/report-rule-severity.sh rules/recommended/package-json/no-package-bin.yml
```

```
file	id	precision	impact	current	expected	blocking
rules/recommended/package-json/no-package-bin.yml	no-package-bin	medium	low	info	info	unchanged
```

To see the check enforce this, change `severity: info` to `severity: warning`
and run the authoring check again:

```
rules/recommended/package-json/no-package-bin.yml: severity: severity: expected info; review report-rule-severity.sh before applying severity.yq
Authoring checks failed: 1 findings.
```

Change it back to `info`. Only high precision with high impact produces an
`error` that fails a consumer's scan.

## Step 6: Run the whole suite

Run every check the repository runs, and the formatter:

```sh
npm test
npm run format:check
```

`npm test` runs all rule tests, the fixture regressions, the authoring suite
and the package check, and takes a few minutes. Look for `PASS no-package-bin` in the rule-test
output. If `format:check` reports our files, run `npm run format` and check
again.

Because the tier configs include whole directories, our rule is already part of
the recommended tier and every tier above it. Scan the sample with the
recommended tier to see it alongside the other rules:

```sh
./node_modules/.bin/ast-grep scan --config sgconfig.recommended.yml \
  --report-style short .scratch/try-bin
```

```
.scratch/try-bin/package.json:1:1: note[no-package-bin]: package.json shouldn't declare bin. A Forge app is deployed, not installed as a command-line tool.
```

## What we did

We wrote a rule the way the repository expects:

1. A matcher, tried on a real file with `ast-grep scan --rule`.
2. Valid and invalid tests, with a snapshot we read before accepting.
3. Metadata that states the rule's precision, impact, sources and scope, and
   that the authoring check accepts.
4. A severity that follows from those ratings rather than from preference.

This rule was practice. To discard it, switch back and delete the branch:

```sh
git switch main
git branch -D tutorial/no-package-bin
```

If you think it, or another rule, is worth shipping, read
[CONTRIBUTING.md](../../CONTRIBUTING.md) and open a pull request. The
[rule-authoring policy](../reference/rule-authoring-policy.md) defines every
metadata field and rating anchor, and the [development guide](../../DEVELOPMENT.md)
covers the sharp edges of `ast-grep test`.
