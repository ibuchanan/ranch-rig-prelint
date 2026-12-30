# Why Forge Prelint exists

Forge Prelint is a set of [ast-grep](https://ast-grep.github.io/) rules that
check a Forge app's source, manifest and package metadata before anything else
runs. This page explains the gap it fills, why it is built the way it is, and
where its limits are. For steps, see the
[tutorials](../tutorials/) and [how-to guides](../how-to/).

## The gap between `forge lint` and review

`forge lint` is the Forge CLI's own validation. It checks platform facts, such
as manifest semantics and the checks the Forge tooling maintains, and it gates
deployment. It is deliberately strict and deliberately narrow: it reports what
Forge will not accept, not what a team would prefer.

Much of what goes wrong in a Forge app is valid Forge. A manifest can allow
egress to every host. A resolver can keep a value in a module-scope `let`,
which a warm runtime may carry from one tenant's invocation into another's. A
loop can make one product API request per item. A frontend file can import a
backend-only package. An app can still import `@forge/ui`, which is
deprecated. `forge lint` and the type checker accept all of this. A reviewer
might catch it, but late, and only if they know to look.

Forge Prelint covers that middle ground: patterns that are legal, cheap to
detect from one file's syntax, and worth fixing before they reach review or
production.

## Why coding agents make the gap matter more

The README puts it plainly: AI coding agents, "and maybe people too", can use
guardrails that are open to developer preference, quick to implement, and less
strict than a deployment gate.

An agent writes plausible Forge code quickly, and plausible is not the same as
current or safe. It may reach for an API it has seen in older examples, or put
state where Forge's runtime model makes it dangerous. What corrects an agent
best is immediate, specific feedback in its own loop. Every Forge Prelint
finding carries a `message` that states the problem and a `note` that explains
the reasoning, usually with a link to the Forge documentation. An agent or a
person reading the finding gets the fix and the reason together, at the moment
they need them.

The name follows from where the check sits: before `forge lint`, type checking
and tests, as the cheapest and fastest thing to run.

## Why rules are YAML for ast-grep

Each rule is a YAML file that ast-grep reads directly. There is no plugin
runtime and no build step, so the package is the rules. That keeps the tool
fast enough for pre-commit hooks and agent loops, and it keeps every rule
readable by the people and agents who need to understand a finding. A rule's
tests are code snippets with recorded snapshots, so a change in behavior shows
up as a diff.

The trade-off is that every rule sees one file's syntax tree and nothing more.
Prelint cannot follow a manifest handler to the function it names, check that
an `invoke()` key has a resolver, use type information, or trace data from
input to a dangerous call. Those checks are listed in the README's
[scope boundaries](../../README.md#scope-boundaries) and stay with `forge lint`,
the type checker, tests and review. Syntactic patterns also have blind spots,
so a clean scan shows that no rule matched. It does not prove that the app is
correct or secure.

## Why there are tiers

Teams disagree about what to enforce, so the rules are grouped into tiers that
build on each other:

- **recommended** is for any Forge developer. At v0.16.0 none of its rules
  blocks; every finding is advice.
- **strict** adds production-oriented checks for API usage, imports,
  performance and runtime boundaries. It holds the rules that fail a scan.
- **atlassian** adds Atlassian's open-source requirements.
- **ecosol** adds one team's template conventions for sample and demo apps.

An app adopts the first tier and moves up when it is ready, rather than facing
every opinion at once.

The **library** tier is a separate selection, not a step on that ladder.
Libraries legitimately do things that apps should not, such as declaring
`main` or `exports`, so the app-only package rules would be wrong for them.
But library code runs inside the Forge functions of the apps that use it,
sharing their runtime. The strict security and import checks therefore still
apply, and the library tier keeps them.

## Why severity is calculated, not chosen

A lint gate is only useful while people trust it. A gate that fails on noise
gets wrapped in `|| true` and stops protecting anyone. Forge Prelint therefore
rates each rule on two separate scales:

- **precision**: how confident a match is that the policy was broken.
- **impact**: how serious a genuine violation would be.

A fixed [matrix](../reference/rule-authoring-policy.md#severity-matrix) turns
those two ratings into the severity. Only a rule with high precision and high
impact is an `error` and fails the scan. Everything else is a warning, a note
or a hint: a prompt for review, not a verdict. A noisy check can still matter.
A rule that often matches harmless strings can point at a leaked credential,
so it stays as a warning rather than being dropped.

Each rule records the reasons for its ratings in its own metadata, along with
the tests and sources behind them. Anyone can inspect a rating and argue with
it. AI may propose ratings, but a maintainer reviews them, and the repository's
own checks reject a rule whose severity disagrees with its ratings.

## Why it ships as a release tarball

Each release attaches an npm tarball to a GitHub Release, and consumers install
that file by URL. The package is not on the npm registry. Installing the
archive avoids cloning the repository or running its `prepare` script, works
over plain HTTPS without a Git or SSH setup, and pins the exact version in the
URL.

## What it is not

Forge Prelint does not replace `forge lint`, type checking, tests or human
review, and it is not a security audit. It is one fast, opinionated layer that
catches known patterns early and explains them, so that the slower layers can
spend their attention on what single-file syntax cannot see.
