import { type CattleDrive, cattleDrive } from "@dagger.io/cattle-drive";
import {
  type Container,
  dag as core,
  type Directory,
  type File,
  type Secret,
  type Workspace,
} from "@dagger.io/core";
import { check, func, object } from "@dagger.io/module";

/** Where the repository sits in every container, checks and releases alike. */
const SRC = "/src";

const NPM_CI = ["npm", "ci", "--no-audit", "--no-fund"];
// CHANGELOG.md is in .prettierignore, so this only touches package metadata.
const FORMAT = ["npm", "run", "format"];
const GIT_CLIFF = "node_modules/.bin/git-cliff";

// mikefarah/yq:4.54.3
const YQ_IMAGE =
  "mikefarah/yq@sha256:7834187596ad56fd5a81436114e0b0b9dd54c91bb43946d1f7145b2be5f9c3d2";
// ghcr.io/jqlang/jq:1.7.1
const JQ_IMAGE =
  "ghcr.io/jqlang/jq@sha256:096b83865ad59b5b02841f103f83f45c51318394331bf1995e187ea3be937432";
const RULE_TEST = [
  "node_modules/.bin/ast-grep",
  "test",
  "--test-dir",
  "rule-tests",
];

/** The package.json scripts a release must pass, besides the rule tests. */
const VERIFY = [
  "format:check",
  "test:fixtures",
  "test:authoring",
  "test:package",
  "test:file-targeting",
];

/**
 * CI and continuous delivery for tool-forge-prelint-ast-grep. Checks run the
 * package.json scripts, so the scripts stay the single definition of how the
 * library is verified; packaging exists only here. Every Git and GitHub step
 * of a release is Cattle Drive's, called through its generated client.
 */
@object()
export class Ci {
  /** Node.js image everything runs on. Keep its major in step with .nvmrc. */
  @func()
  baseImageAddress: string;

  /** Git remote that releases are cut from and pushed to. */
  @func()
  repository: string;

  /** package.json, package-lock.json and .npmrc: all that `npm ci` reads. */
  manifest: Directory;

  /** The repository as Git sees it, without local-only state. */
  source: Directory;

  constructor(
    ws: Workspace,
    baseImageAddress = "node:24-bookworm",
    repository = "https://github.com/ibuchanan/tool-forge-prelint-ast-grep.git",
  ) {
    this.baseImageAddress = baseImageAddress;
    this.repository = repository;
    this.manifest = ws.directory("/", {
      include: ["package.json", "package-lock.json", ".npmrc"],
    });
    this.source = ws.directory("/", {
      gitignore: true,
      exclude: [".git", ".claude"],
    });
  }

  /** The workspace with locked dependencies installed, ready to run scripts. */
  @func()
  container(): Container {
    return (
      this.toolchain()
        // Install from the manifest alone so source edits reuse this layer.
        .withDirectory(SRC, this.manifest)
        .withExec(NPM_CI)
        .withDirectory(SRC, this.source)
    );
  }

  /** The npm tarball built from the workspace, as `npm publish` would upload it. */
  @func()
  async tarball(): Promise<File> {
    return packTarball(this.container());
  }

  /** Prettier formatting, without writing changes. */
  @func()
  @check()
  async format(): Promise<void> {
    await run(this.container(), "format:check");
  }

  /** ast-grep rule tests and snapshots. */
  @func()
  @check()
  async rules(): Promise<void> {
    await this.container().withExec(RULE_TEST).sync();
  }

  /** Fixture regressions for the shipped tiers. */
  @func()
  @check()
  async fixtures(): Promise<void> {
    await run(this.container(), "test:fixtures");
  }

  /** Repository rule-authoring checks. */
  @func()
  @check()
  async authoring(): Promise<void> {
    await run(this.container(), "test:authoring");
  }

  /** Package contents and consumer configuration loading. */
  @func()
  @check()
  async pack(): Promise<void> {
    await run(this.container(), "test:package");
  }

  /** Full rule file-targeting and tier routing matrix. */
  @func()
  @check()
  async fileTargeting(): Promise<void> {
    await run(this.container(), "test:file-targeting");
  }

  /**
   * Release everything on the remote main branch that is not released yet.
   * Cattle Drive prepares the version and changelog from the remote head; every
   * check runs on the prepared tree; and only then does Cattle Drive commit,
   * tag, push and publish, with the npm tarball attached.
   *
   * Safe to run on every push: when main has nothing releasable, or moves on
   * while a release is being prepared, it changes nothing and says so.
   */
  @func({ cache: "never" })
  async release(
    /** Token that can read the repository, push to main and tags, and create releases. */
    githubToken: Secret,
    /** Commit and tag in a container, and report them, without pushing. */
    dryRun = false,
  ): Promise<string> {
    const drive = this.cattleDrive(githubToken).prepare(
      this.toolchain(),
      NPM_CI,
      { format: FORMAT, gitCliff: GIT_CLIFF },
    );
    if (!(await drive.releasable())) return drive.reason();
    const prepared = drive.container();
    await Promise.all([
      prepared.withExec(RULE_TEST).sync(),
      ...VERIFY.map((script) => run(prepared, script)),
    ]);
    return drive.ship({ assets: [await packTarball(prepared)], dryRun });
  }

  /**
   * Create, or complete, the GitHub Release for a tag that was already pushed,
   * with the npm tarball rebuilt from that tag. Assets already attached are kept.
   */
  @func({ cache: "never" })
  async publish(
    /** Token that can read the repository and create releases. */
    githubToken: Secret,
    /** The pushed release tag, such as v1.2.3. */
    tag: string,
    /** Release notes, only for lightweight tags, which carry no message. */
    notes = "",
  ): Promise<string> {
    const cattle = this.cattleDrive(githubToken);
    const tarball = await packTarball(
      cattle.checkout(tag, this.toolchain(), NPM_CI),
    );
    return cattle.publish(tag, { assets: [tarball], notes });
  }

  private cattleDrive(githubToken: Secret): CattleDrive {
    // The defaults fit: main, npm package metadata, the Actions bot, github.com.
    return cattleDrive(this.repository, githubToken);
  }

  /** Node.js with the yq and jq that the repository's scripts call. */
  private toolchain(): Container {
    return (
      core
        .container()
        .from(this.baseImageAddress)
        .withFile(
          "/usr/local/bin/yq",
          core.container().from(YQ_IMAGE).file("/usr/bin/yq"),
        )
        .withFile(
          "/usr/local/bin/jq",
          core.container().from(JQ_IMAGE).file("/jq"),
        )
        // CI=true also stops Lefthook's postinstall from installing Git hooks.
        .withEnvVariable("CI", "true")
        .withMountedCache("/root/.npm", core.cacheVolume("npm"))
        .withWorkdir(SRC)
    );
  }
}

/** Pack the consumer files from an installed repository. */
async function packTarball(installed: Container): Promise<File> {
  const out = installed
    .withExec(["mkdir", "-p", "/pack"])
    .withExec([
      "npm",
      "pack",
      "--ignore-scripts",
      "--pack-destination",
      "/pack",
    ])
    .directory("/pack");
  const [name] = await out.glob("*.tgz");
  if (name === undefined) {
    throw new Error("npm pack did not produce a tarball");
  }
  return out.file(name);
}

async function run(installed: Container, script: string): Promise<void> {
  await installed.withExec(["npm", "run", script]).sync();
}
