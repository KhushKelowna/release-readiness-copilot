/** File I/O shared by the scripts. */
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { checkPolicy, type Policy } from "../src/lib/policy.ts";

export async function loadPolicy(): Promise<Policy> {
  const { policy, problems } = checkPolicy(parse(await readFile("release-policy.yaml", "utf8")));
  if (!policy) throw new Error(`release-policy.yaml is not valid:\n${problems.join("\n")}`);
  return policy;
}
