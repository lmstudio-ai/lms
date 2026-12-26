import { type RuntimeEngineInfo } from "@lmstudio/sdk";
import { isDisplayVersionSpecifier } from "./displayVersion.js";

/**
 * Given a specifier string, determines if it specifies a version.
 */
export function doesSpecifierStringSpecifyVersion(specifierString: string): boolean {
  return specifierString.includes("@");
}

/**
 * Supported syntax:
 *
 * - `name@version` to specify a specific pack version (or display version when it contains `+lms.`)
 * - `name` to specify all versions with that name
 */
export function resolveMultipleRuntimeExtensions(
  runtimeExtensions: Array<RuntimeEngineInfo>,
  specifierString: string,
): Array<RuntimeEngineInfo> {
  const atIndex = specifierString.indexOf("@");
  if (atIndex !== -1) {
    const namePart = specifierString.slice(0, atIndex);
    const versionPart = specifierString.slice(atIndex + 1);
    if (isDisplayVersionSpecifier(versionPart)) {
      return runtimeExtensions.filter(
        ext => ext.name === namePart && ext.displayVersion === versionPart,
      );
    }
    return runtimeExtensions.filter(ext => ext.name === namePart && ext.version === versionPart);
  } else {
    return runtimeExtensions.filter(ext => ext.name === specifierString);
  }
}
