# Dagger delivery module comparison

The GitHub Actions workflow is identical. The module differs in its defaults,
container tools, check commands and direct packing of a package with no build
step. The release commit, tag, push and GitHub API calls use the same flow.

```diff
--- forge-ahead-errors/.dagger/modules/ci/src/index.ts
+++ tool-forge-prelint-ast-grep/.dagger/modules/ci/src/index.ts
@@ -41,16 +41,21 @@
 node -p 'require("/release/response.json").html_url'
 `;

-/** The fixtures in test/packed, each run by node from the packed consumer. */
-const PACKED_FIXTURES = [
-  "root.mjs",
-  "root.cjs",
-  "testing.mjs",
-  "testing-require.cjs",
+// mikefarah/yq:4.54.3
+const YQ_IMAGE =
+  "mikefarah/yq@sha256:7834187596ad56fd5a81436114e0b0b9dd54c91bb43946d1f7145b2be5f9c3d2";
+// ghcr.io/jqlang/jq:1.7.1
+const JQ_IMAGE =
+  "ghcr.io/jqlang/jq@sha256:096b83865ad59b5b02841f103f83f45c51318394331bf1995e187ea3be937432";
+const RULE_TEST = [
+  "node_modules/.bin/ast-grep",
+  "test",
+  "--test-dir",
+  "rule-tests",
 ];

 /**
- * CI and continuous delivery for @forge-ahead/errors. Checks run the
+ * CI and continuous delivery for tool-forge-prelint-ast-grep. Checks run the
  * package.json scripts, so the scripts stay the single definition of how the
  * library is verified; packaging and releasing exist only here.
  */
@@ -72,8 +77,8 @@

   constructor(
     ws: Workspace,
-    baseImageAddress = "node:22-bookworm",
-    repository = "https://github.com/ibuchanan/forge-ahead-errors.git",
+    baseImageAddress = "node:24-bookworm",
+    repository = "https://github.com/ibuchanan/tool-forge-prelint-ast-grep.git",
   ) {
     this.baseImageAddress = baseImageAddress;
     this.repository = repository;
@@ -101,46 +106,49 @@
   /** The npm tarball built from the workspace, as `npm publish` would upload it. */
   @func()
   async tarball(): Promise<File> {
-    return this.packTarball(this.container().withExec(["npm", "run", "build"]));
-  }
-
-  /** Biome lint and the prelint ast-grep library rules. */
-  @func()
-  @check()
-  async lint(): Promise<void> {
-    await this.npmRun(this.container(), "lint:check");
-  }
-
-  /** Biome formatting, without writing changes. */
+    return this.packTarball(this.container());
+  }
+
+  /** Prettier formatting, without writing changes. */
   @func()
   @check()
   async format(): Promise<void> {
     await this.npmRun(this.container(), "format:check");
   }

-  /** TypeScript typechecking of src and test. */
-  @func()
-  @check()
-  async typecheck(): Promise<void> {
-    await this.npmRun(this.container(), "typecheck");
-  }
-
-  /** The Vitest suite. */
-  @func()
-  @check()
-  async test(): Promise<void> {
-    await this.npmRun(this.container(), "test");
-  }
-
-  /**
-   * Build, type-test the public exports, and load the packed tarball from a
-   * clean consumer: the root entry through ESM and CommonJS, the testing
-   * subpath through ESM, and a rejected CommonJS require of the testing subpath.
-   */
+  /** ast-grep rule tests and snapshots. */
+  @func()
+  @check()
+  async rules(): Promise<void> {
+    await this.container().withExec(RULE_TEST).sync();
+  }
+
+  /** Fixture regressions for the shipped tiers. */
+  @func()
+  @check()
+  async fixtures(): Promise<void> {
+    await this.npmRun(this.container(), "test:fixtures");
+  }
+
+  /** Repository rule-authoring checks. */
+  @func()
+  @check()
+  async authoring(): Promise<void> {
+    await this.npmRun(this.container(), "test:authoring");
+  }
+
+  /** Package contents and consumer configuration loading. */
   @func()
   @check()
   async pack(): Promise<void> {
-    await this.verifyPackage(this.container());
+    await this.npmRun(this.container(), "test:package");
+  }
+
+  /** Full rule file-targeting and tier routing matrix. */
+  @func()
+  @check()
+  async fileTargeting(): Promise<void> {
+    await this.npmRun(this.container(), "test:file-targeting");
   }

   /**
@@ -321,9 +329,7 @@
     githubToken: Secret,
     tag: string,
   ): Promise<string> {
-    const tarball = await this.packTarball(
-      tagged.withExec(["npm", "run", "build"]),
-    );
+    const tarball = await this.packTarball(tagged);
     const asset = await tarball.name();
     const notes = await tagged
       .withExec([GIT_CLIFF, "--offline", "--current", "--strip", "header"])
@@ -352,10 +358,17 @@
       core
         .container()
         .from(this.baseImageAddress)
+        .withFile(
+          "/usr/local/bin/yq",
+          core.container().from(YQ_IMAGE).file("/usr/bin/yq"),
+        )
+        .withFile(
+          "/usr/local/bin/jq",
+          core.container().from(JQ_IMAGE).file("/jq"),
+        )
         // CI=true also stops Lefthook's postinstall from installing Git hooks.
         .withEnvVariable("CI", "true")
-        // package-lock.json resolves @forge-ahead/prelint over git+ssh; the
-        // repository is public, so fetch it over HTTPS without an SSH key.
+        // Fetch public GitHub npm dependencies over HTTPS without an SSH key.
         .withExec([
           "git",
           "config",
@@ -371,52 +384,18 @@
   /** Every check, against a container that has the repository installed. */
   private async verify(installed: Container): Promise<void> {
     await Promise.all([
-      this.npmRun(installed, "lint:check"),
       this.npmRun(installed, "format:check"),
-      this.npmRun(installed, "typecheck"),
-      this.npmRun(installed, "test"),
-      this.verifyPackage(installed),
+      installed.withExec(RULE_TEST).sync(),
+      this.npmRun(installed, "test:fixtures"),
+      this.npmRun(installed, "test:authoring"),
+      this.npmRun(installed, "test:package"),
+      this.npmRun(installed, "test:file-targeting"),
     ]);
   }

-  private async verifyPackage(installed: Container): Promise<void> {
-    const built = installed.withExec(["npm", "run", "build"]);
-    const tarball = await this.packTarball(built);
-    let consumer = built
-      .withDirectory("/consumer", built.directory(`${SRC}/test/packed`))
-      .withNewFile(
-        "/consumer/package.json",
-        '{"name":"packed-export-consumer","private":true,"type":"module"}\n',
-      )
-      .withFile("/consumer/package.tgz", tarball)
-      .withWorkdir("/consumer")
-      .withExec([
-        "npm",
-        "install",
-        "--ignore-scripts",
-        "--no-save",
-        "--no-package-lock",
-        "--no-audit",
-        "--no-fund",
-        "--prefer-offline",
-        "./package.tgz",
-      ])
-      // The testing helpers need Vitest, an optional peer; reuse the install.
-      .withExec([
-        "ln",
-        "-s",
-        `${SRC}/node_modules/vitest`,
-        "node_modules/vitest",
-      ]);
-    for (const fixture of PACKED_FIXTURES) {
-      consumer = consumer.withExec(["node", fixture]);
-    }
-    await Promise.all([this.npmRun(built, "test:types"), consumer.sync()]);
-  }
-
-  /** Pack a container whose dist/ is already built. */
-  private async packTarball(built: Container): Promise<File> {
-    const out = built
+  /** Pack the consumer files from the installed repository. */
+  private async packTarball(installed: Container): Promise<File> {
+    const out = installed
       .withExec(["mkdir", "-p", "/pack"])
       .withExec([
         "npm",
```
