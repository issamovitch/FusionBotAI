import { fetchPublic } from "./ssrf";

/**
 * Minimal robots.txt support: enough for a crawler that fetches public sites.
 * Understands `User-agent`, `Allow`, `Disallow`, `*` wildcards and `$` anchors.
 * On any error the policy is "allow", matching common crawler behaviour.
 */

type CompiledRule = { allow: boolean; specificity: number; pattern: RegExp };

export type RobotsPolicy = { isAllowed: (path: string) => boolean };

const ALLOW_ALL: RobotsPolicy = { isAllowed: () => true };

function normalizePath(path: string): string {
  if (!path) return "/";
  return path.startsWith("/") ? path : `/${path}`;
}

function compileRule(allow: boolean, rawPattern: string): CompiledRule {
  let pattern = rawPattern.trim();
  let anchored = false;
  if (pattern.endsWith("$")) {
    anchored = true;
    pattern = pattern.slice(0, -1);
  }
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");

  return {
    allow,
    specificity: pattern.replace(/\*/g, "").length,
    pattern: new RegExp(`^${escaped}${anchored ? "$" : ""}`),
  };
}

export function parseRobots(text: string): RobotsPolicy {
  type Group = { agents: string[]; rules: { allow: boolean; pattern: string }[] };
  const groups: Group[] = [];
  let agents: string[] = [];
  let rules: { allow: boolean; pattern: string }[] = [];
  let inRules = false;

  const flush = () => {
    if (agents.length && rules.length) groups.push({ agents, rules });
    agents = [];
    rules = [];
    inRules = false;
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;

    const separator = line.indexOf(":");
    if (separator === -1) continue;

    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (key === "user-agent") {
      if (inRules) flush();
      if (value) agents.push(value.toLowerCase());
    } else if (key === "allow" || key === "disallow") {
      if (!agents.length) continue;
      inRules = true;
      if (!value) continue; // "Disallow:" with no value means allow all
      rules.push({ allow: key === "allow", pattern: value });
    }
  }
  flush();

  // A group naming us overrides the wildcard group.
  const us = groups.filter((group) =>
    group.agents.some((agent) => agent !== "*" && agent.includes("fusionbot")),
  );
  const chosen = us.length
    ? us
    : groups.filter((group) => group.agents.includes("*"));

  const compiled = chosen.flatMap((group) =>
    group.rules.map((rule) => compileRule(rule.allow, rule.pattern)),
  );

  if (!compiled.length) return ALLOW_ALL;

  return {
    isAllowed(path: string): boolean {
      const target = normalizePath(path);
      let best: CompiledRule | null = null;
      for (const rule of compiled) {
        if (!rule.pattern.test(target)) continue;
        if (
          !best ||
          rule.specificity > best.specificity ||
          (rule.specificity === best.specificity && rule.allow)
        ) {
          best = rule;
        }
      }
      return best ? best.allow : true;
    },
  };
}

export async function loadRobots(start: URL): Promise<RobotsPolicy> {
  try {
    const response = await fetchPublic(
      new URL("/robots.txt", start.origin),
      {},
      { timeoutMs: 10_000, maxRedirects: 3, accept: "text/plain,*/*" },
    );

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return ALLOW_ALL;
    }

    const text = (await response.text()).slice(0, 200_000);
    return parseRobots(text);
  } catch {
    return ALLOW_ALL;
  }
}
