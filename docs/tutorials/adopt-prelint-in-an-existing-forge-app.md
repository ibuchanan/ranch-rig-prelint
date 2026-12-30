# Tutorial: Bring Forge Prelint into an app that was never linted

In this tutorial, we take a small Forge app that grew up without lint rules
and bring it up to Forge Prelint's `strict` tier. We won't switch every rule on
at once. We start with advice that can't fail a build, then gate on the few
findings that matter most, and only then take on the rest.

The app is called Issue Glance. It shows an issue's summary and a weather
forecast in a Jira issue panel. We never deploy it, so you don't need a Forge
account. You need Node.js 22 or later, npm, and a terminal with access to npm
and GitHub. It takes about 30 minutes.

## Step 1: Create the app

Make a directory for the app and move into it:

```sh
mkdir issue-glance && cd issue-glance
mkdir -p src/resolvers src/frontend
```

Create `package.json`:

```json
{
  "name": "issue-glance",
  "version": "1.0.0",
  "main": "src/index.ts",
  "dependencies": {
    "@forge/api": "^8.6.0",
    "@forge/bridge": "^7.5.0",
    "@forge/react": "^12.6.0",
    "@forge/resolver": "^2.0.0",
    "axios": "^1.7.0",
    "react": "^18.3.0"
  },
  "devDependencies": {
    "typescript": "^5.9.0"
  }
}
```

Create `manifest.yml`:

```yaml
modules:
  jira:issuePanel:
    - key: issue-glance-panel
      resource: main
      resolver:
        function: resolver
      render: native
      title: Issue Glance
  scheduledTrigger:
    - key: refresh-forecast
      function: refresh
      interval: hour
  function:
    - key: resolver
      handler: index.handler
    - key: refresh
      handler: index.refresh
resources:
  - key: main
    path: src/frontend/index.tsx
permissions:
  scopes:
    - read:jira-work
    - storage:app
  external:
    fetch:
      backend:
        - "*"
app:
  runtime:
    name: nodejs22.x
  id: ari:cloud:ecosystem::app/00000000-0000-0000-0000-000000000000
```

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "Node",
    "target": "ES2022",
    "lib": ["ES2022"],
    "rootDir": "src",
    "outDir": "dist",
    "jsx": "react-jsx",
    "sourceMap": true,
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src"]
}
```

Create `src/index.ts`:

```ts
export { handler, refresh } from "./resolvers";
```

Create `src/resolvers/index.ts`:

```ts
import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";

let lastForecast = "unknown";

const resolver = new Resolver();

resolver.define("getSummary", async ({ context }) => {
  const issueKey = context.extension.issue.key;
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`);
  const issue = await response.json();
  return `${issue.fields.summary} (forecast: ${lastForecast})`;
});

export const handler = resolver.getDefinitions();

export const refresh = async () => {
  const response = await fetch("https://weather.example.com/today");
  lastForecast = await response.text();
};
```

Create `src/frontend/index.tsx`:

```tsx
import React, { useEffect, useState } from "react";
import ForgeReconciler, { Text } from "@forge/react";
import { invoke } from "@forge/bridge";

const App = () => {
  const [summary, setSummary] = useState("Loading...");
  useEffect(() => {
    invoke("getSummary").then((result) => setSummary(result as string));
  });
  return <Text>{summary}</Text>;
};

ForgeReconciler.render(<App />);
```

That's our app. It works, but nobody has ever linted it.

## Step 2: Install Forge Prelint

Install ast-grep and the Forge Prelint release as dev dependencies:

```sh
npm install --save-dev @ast-grep/cli@^0.51 \
  https://github.com/ibuchanan/ranch-rig-prelint/releases/download/v0.16.0/ranch-rig-prelint-0.16.0.tgz
```

npm installs the app's other dependencies too, so this takes a minute. When it
finishes, `package.json` lists `@ranch-rig/prelint` under `devDependencies`,
and the rules are in `node_modules/@ranch-rig/prelint`.

## Step 3: Take a first look with the recommended tier

Run the `recommended` tier, the gentlest one:

```sh
./node_modules/.bin/ast-grep scan \
  --config node_modules/@ranch-rig/prelint/sgconfig.recommended.yml \
  --globs '!node_modules/**' --report-style short
echo "exit status: $?"
```

You should see seven findings, though not necessarily in this order:

```
src/frontend/index.tsx:13:1: note[require-strict-mode]: ForgeReconciler.render() should wrap the root component in <React.StrictMode>. ...
src/frontend/index.tsx:7:3: warning[no-invoke-without-effect-deps]: invoke() in useEffect should have an explicit dependency array.
package.json:1:1: warning[require-package-private-true]: package.json's private field should be true, since this app isn't published to npm.
package.json:1:1: note[no-package-main]: package.json shouldn't declare main. ...
manifest.yml:12:7: note[no-excessive-scheduled-trigger]: Avoid five-minute or hourly scheduled triggers for slow-changing data.
manifest.yml:28:11: warning[no-wildcard-egress]: Wildcard fetch or script egress permits every destination. Prefer an explicit domain allowlist.
manifest.yml:23:5: note[no-classic-product-scopes]: Prefer granular Forge scopes over classic product scopes when available.
exit status: 0
```

Notice two things. Each finding names its rule in brackets, such as
`[no-wildcard-egress]`. And the exit status is 0: three warnings and four
notes, but nothing that fails the scan. The recommended tier only gives advice.

## Step 4: Fix the warnings

Let's fix the three warnings, and two of the notes while we're there.

In `package.json`, replace the `"main"` line with `"private": true`:

```json
  "version": "1.0.0",
  "private": true,
```

In `manifest.yml`, replace the wildcard with the one host the app calls, so the
`permissions` section reads:

```yaml
permissions:
  scopes:
    - read:jira-work
    - storage:app
  external:
    fetch:
      backend:
        - weather.example.com
```

In `src/frontend/index.tsx`, give the effect an empty dependency array, so it
calls the resolver once rather than after every render. Then wrap the app in
`React.StrictMode`:

```tsx
  useEffect(() => {
    invoke("getSummary").then((result) => setSummary(result as string));
  }, []);
  return <Text>{summary}</Text>;
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

Run the same scan again. Two notes remain:

```
manifest.yml:23:5: note[no-classic-product-scopes]: Prefer granular Forge scopes over classic product scopes when available.
manifest.yml:12:7: note[no-excessive-scheduled-trigger]: Avoid five-minute or hourly scheduled triggers for slow-changing data.
exit status: 0
```

We'll leave those. Notes are suggestions, and choosing scopes and a trigger
interval is a decision for the app's owners.

Now make the scan part of the project. In `package.json`, add a `scripts`
section after the `"private"` line:

```json
  "private": true,
  "scripts": {
    "lint:check:prelint": "ast-grep scan --config node_modules/@ranch-rig/prelint/sgconfig.recommended.yml --globs '!node_modules/**'"
  },
```

Run `npm run lint:check:prelint` to check that it works.

## Step 5: Gate on the strict tier's blocking rules

The `strict` tier adds production-oriented checks, including the rules that
fail a scan. Rather than taking all of them on now, look only at the blocking
ones. `--min-severity error` skips everything below `error`:

```sh
./node_modules/.bin/ast-grep scan \
  --config node_modules/@ranch-rig/prelint/sgconfig.strict.yml \
  --globs '!node_modules/**' --min-severity error --report-style short
echo "exit status: $?"
```

```
src/resolvers/index.ts:4:1: error[no-module-scope-mutable-state]: Avoid module-scope `let` or `var`. Keep tenant data per invocation or use Forge Storage.

Error: 1 error(s) found in code.
Help: Scan succeeded and found error level diagnostics in the codebase.
exit status: 1
```

This time the exit status is 1. Run the command again without
`--report-style short` to read the rule's full note. Forge can reuse a warm
runtime for another tenant's invocation, so `lastForecast` could show one
customer's data to another. The note suggests Forge Storage.

Install the key-value store:

```sh
npm install @forge/kvs
```

Replace `src/resolvers/index.ts` with a version that keeps the forecast in
storage:

```ts
import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";

const resolver = new Resolver();

resolver.define("getSummary", async ({ context }) => {
  const issueKey = context.extension.issue.key;
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`);
  const issue = await response.json();
  const forecast = (await kvs.get<string>("forecast")) ?? "unknown";
  return `${issue.fields.summary} (forecast: ${forecast})`;
});

export const handler = resolver.getDefinitions();

export const refresh = async () => {
  const response = await fetch("https://weather.example.com/today");
  await kvs.set("forecast", await response.text());
};
```

Run the blocking-only scan again. It prints nothing, and the exit status is 0.

Now make this the gate. Change the script to the strict tier, still with
`--min-severity error`:

```json
    "lint:check:prelint": "ast-grep scan --config node_modules/@ranch-rig/prelint/sgconfig.strict.yml --globs '!node_modules/**' --min-severity error"
```

From here on, nobody can add a blocking problem without the script failing,
even though we haven't looked at strict's warnings yet.

## Step 6: Take on the rest of the strict tier

Run the strict tier with every severity:

```sh
./node_modules/.bin/ast-grep scan \
  --config node_modules/@ranch-rig/prelint/sgconfig.strict.yml \
  --globs '!node_modules/**' --report-style short
echo "exit status: $?"
```

```
package.json:14:6: warning[prefer-forge-fetch]: Prefer Forge platform fetch over third-party HTTP client libraries.
manifest.yml:12:7: note[no-excessive-scheduled-trigger]: Avoid five-minute or hourly scheduled triggers for slow-changing data.
manifest.yml:23:5: note[no-classic-product-scopes]: Prefer granular Forge scopes over classic product scopes when available.
src/resolvers/index.ts:20:26: warning[no-native-fetch-in-resolvers]: Do not use native fetch() in Forge backend code. Use api.fetch() from '@forge/api' instead.
exit status: 0
```

Two new warnings, both about HTTP clients. The app depends on `axios` but
never uses it, and the backend calls the global `fetch` instead of Forge's.

Remove the unused dependency:

```sh
npm uninstall axios
```

In `src/resolvers/index.ts`, use Forge's fetch:

```ts
const response = await api.fetch("https://weather.example.com/today");
```

Run the full strict scan again. Only the two notes we chose to keep remain,
and the exit status is 0.

Finally, remove `--min-severity error` from the script, so it reports the full
strict tier:

```json
    "lint:check:prelint": "ast-grep scan --config node_modules/@ranch-rig/prelint/sgconfig.strict.yml --globs '!node_modules/**'"
```

## What we did

We brought an unlinted app up to the strict tier in three stages, and the app
was never left with an unmanageable list:

1. The recommended tier gave advice that couldn't fail a build.
2. The strict tier's blocking rules became the gate as soon as they passed.
3. The remaining strict warnings were fixed while the gate stayed in place.

Along the way, we saw that each finding names its rule and explains itself,
that only `error` findings change the exit status, and that notes are ours to
keep or fix.

To wire the script into a lint aggregate and CI, follow
[How to add Forge Prelint to a Forge app](../how-to/add-prelint-to-a-forge-app.md).
To understand why the tiers and severities work this way, read
[Why Forge Prelint exists](../explanation/why-forge-prelint.md).
