// Pure gate. The coordinator supplies the trusted destination configuration and
// the provider's actual route, never authority from a flag or PR description.
export type MergePolicy = "manual" | "after_acceptance";
export type DeliveryGrant = {
  version: 1;
  policy: "after_acceptance";
  repository: string;
  main: string;
  epicBranch: string;
  source: string;
  target: string;
  action: "release" | "correction";
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readPolicy(config: unknown): MergePolicy {
  if (!record(config)) throw Error("merge_policy requires a project configuration object");
  if (!Object.hasOwn(config, "merge_policy")) return "manual";
  const mode = config.merge_policy;
  if (mode !== "manual" && mode !== "after_acceptance")
    throw Error("merge_policy must be manual or after_acceptance");
  return mode;
}

function branch(name: unknown): name is string {
  return typeof name === "string" && name.length <= 255 &&
    name.split("/").every(part => /^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/.test(part)
      && !part.includes("..") && !part.endsWith(".") && !part.endsWith(".lock"));
}

export function authorizeDelivery(
  trusted: unknown, proposed: unknown, mandate: unknown, request: unknown,
): Readonly<DeliveryGrant> {
  if (readPolicy(trusted) !== "after_acceptance" || readPolicy(proposed) !== "after_acceptance")
    throw Error("Automatic delivery disabled by project policy");
  const fields = ["version", "policy", "repository", "main", "epicBranch", "source", "target", "action"];
  if (!record(mandate) || !record(request) ||
      Object.keys(mandate).length !== fields.length || Object.keys(request).length !== fields.length ||
      !fields.every(k => Object.hasOwn(mandate, k) && Object.hasOwn(request, k) && request[k] === mandate[k]))
    throw Error("Missing or mismatched delivery authority");

  const { version, policy, repository, main, epicBranch, source, target, action } = mandate;
  if (version !== 1 || policy !== "after_acceptance" || typeof repository !== "string" ||
      !/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(repository) ||
      !branch(main) || !branch(epicBranch) || !branch(source) || !branch(target) ||
      main === epicBranch || source === target ||
      !(action === "release" && source === epicBranch && target === main ||
        action === "correction" && source !== main && target === epicBranch))
    throw Error("Invalid delivery scope");
  return Object.freeze({ version, policy, repository, main, epicBranch, source, target, action } as DeliveryGrant);
}
