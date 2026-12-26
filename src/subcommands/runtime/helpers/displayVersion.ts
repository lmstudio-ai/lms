import { type RuntimeEngineInfo } from "@lmstudio/sdk";

const DISPLAY_VERSION_MARKER = "+lms.";

export function getDisplayVersion(runtime: { version: string; displayVersion?: string }): string {
  return runtime.displayVersion ?? runtime.version;
}

export function isDisplayVersionSpecifier(version: string): boolean {
  return version.includes(DISPLAY_VERSION_MARKER);
}

export function buildLocalDisplayVersionMap(
  engines: Array<Pick<RuntimeEngineInfo, "name" | "version" | "displayVersion">>,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const engine of engines) {
    if (engine.displayVersion !== undefined) {
      map.set(`${engine.name}:${engine.version}`, engine.displayVersion);
    }
  }
  return map;
}

export function getLocalDisplayVersion(
  localDisplayVersionMap: ReadonlyMap<string, string>,
  name: string,
  version: string | undefined,
): string | undefined {
  if (version === undefined) {
    return undefined;
  }
  return localDisplayVersionMap.get(`${name}:${version}`) ?? version;
}
