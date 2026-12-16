import { beforeAll, describe, expect, it } from "vitest";
import { nodeCliInvocation } from "../scripts/lib/node-cli.mjs";
import { parsePackManifest } from "../scripts/lib/pack-ui-checks.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let packPaths;

function basename(p) {
  const parts = p.split("/");
  return parts[parts.length - 1];
}

const built=fs.existsSync(path.join(root,"ui/.output/server/index.mjs"));
if(!built)console.warn("npm-pack contract skipped: build the UI first; the publish gate always builds it.");
describe.skipIf(!built)("npm pack preview (v0.1 files allowlist)", () => {
  beforeAll(() => {
    const args = ["pack", "--dry-run", "--ignore-scripts", "--json"];
    const invocation = nodeCliInvocation("npm", args);
    const result = spawnSync(invocation.file, invocation.args, { cwd: root, encoding: "utf8", timeout: 180_000, maxBuffer: 16 * 1024 * 1024 });
    expect(result.status,result.stderr).toBe(0);
    const out = result.stdout;
    const packed = parsePackManifest(out);
    packPaths = packed.files.map((f) => f.path);
    expect(packed.size).toBeLessThan(6000000);
    expect(packed.unpackedSize).toBeLessThan(6000000);
  }, 200_000);

  it("ships both marketplaces and every native plugin resource", () => {
    for (const file of [".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json"]) {
      expect(packPaths).toContain(file);
      const marketplace = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
      for (const plugin of marketplace.plugins) {
        const prefix = (typeof plugin.source === "string" ? plugin.source : plugin.source.path).replace(/^\.\//, "");
        for (const resource of fs.readdirSync(path.join(root, prefix), { recursive: true })) {
          const relative = `${prefix}/${resource.replaceAll(path.sep, "/")}`;
          if (fs.statSync(path.join(root, relative)).isFile()) expect(packPaths).toContain(relative);
        }
      }
    }
    for (const file of ["plugins/claude-code/.claude-plugin/plugin.json", "plugins/codex/.codex-plugin/plugin.json",
      "plugins/claude-code/hooks/hooks.json", "plugins/codex/hooks/hooks.json", "plugins/claude-code/.mcp.json",
      "plugins/claude-code/scripts/start-mcp.mjs", "plugins/codex/mcp.json"]) expect(packPaths).toContain(file);
  });

  it("contains no L2 instance leaks", () => {
    const forbidden = packPaths.filter(
      (p) =>
        p.startsWith("skills/") ||
        p.startsWith("private/") ||
        (p.startsWith("ingest/") && p !== "ingest/README.md") ||
        p.startsWith("registry/_requests/"),
    );
    expect(forbidden).toEqual([]);
  });

  it("does not leak private registry projections", () => {
    const forbidden = packPaths.filter(
      (p) =>
        p === "registry/operations.jsonl" ||
        p === "registry/install-status.json" ||
        p === "registry/harness-audit.json" ||
        p === "registry/pitbox.settings.json" ||
        p === "registry/skills.yaml" ||
        p === "registry/packs.yaml" ||
        p === "registry/scan-state.json",
    );
    expect(forbidden).toEqual([]);
  });

  it("ships built UI only, no bridges, Skill Lab, Python, planning, tests, docs or env/logs", () => {
    const forbidden = packPaths.filter(
      (p) =>
        (p.startsWith("ui/") && !p.startsWith("ui/.output/")) ||
        p === "scripts/mcp-bridge.mjs" ||
        p.startsWith("scripts/bridges/") ||
        p.startsWith("planning/") ||
        p.startsWith("tests/") ||
        p.startsWith("docs/") ||
        p.startsWith("ingest/") ||
        p.startsWith("scripts/skill-lab/") ||
        p.endsWith(".py") ||
        p.endsWith(".pyc") ||
        basename(p).startsWith(".env"),
    );
    expect(forbidden).toEqual([]);
  });

  it("includes the CLI, stdio MCP server and package defaults", () => {
    expect(packPaths).toContain("LICENSE");
    expect(packPaths).toContain("README.md");
    expect(packPaths).toContain("package.json");
    expect(packPaths).toContain("scripts/skillctl.mjs");
    expect(packPaths).toContain("scripts/mcp-server.mjs");
    expect(packPaths).toContain("ui/.output/server/index.mjs");
    expect(packPaths).toContain("scripts/templates/skill.yaml.template");
    expect(packPaths.some((p) => p.startsWith("scripts/commands/"))).toBe(true);
    expect(packPaths.some((p) => p.startsWith("scripts/lib/cli/"))).toBe(true);
    expect(packPaths).toContain("registry/harnesses.yaml");
    expect(packPaths).not.toContain("registry/libraries.yaml");
    expect(packPaths).toContain("examples/skills/pitbox/SKILL.md");
    expect(packPaths).toContain("examples/skills/pitbox/skill.yaml");
  });
});
