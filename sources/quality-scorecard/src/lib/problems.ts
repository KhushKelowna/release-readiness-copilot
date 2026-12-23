import type { z } from "zod";

/** Turns zod issues into `path: message` lines, with `(root)` for the whole file. */
export function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    return `${path === "" ? "(root)" : path}: ${issue.message}`;
  });
}
