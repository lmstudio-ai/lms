import { type SimpleLogger } from "@lmstudio/lms-common";
import {
  type DownloadableRuntimeExtensionInfo,
  type ModelFormatName,
  type RuntimeEngineInfo,
  type RuntimeHardwareSurveyEngine,
  type SelectedRuntimeEngineMap,
} from "@lmstudio/lms-shared-types";
import { type LMStudioClient } from "@lmstudio/sdk";
import { select as inquirerSelect } from "@inquirer/prompts";
import {
  downloadRuntimeExtension,
  renderRuntimeExtensionsList,
  selectRuntimeExtensionToDownload,
} from "./get.js";
import { buildLocalDisplayVersionMap } from "./helpers/displayVersion.js";
import { resolveMultipleRuntimeExtensions } from "./helpers/resolveRuntimeExtensions.js";
import { listEngines } from "./list.js";
import { removeRuntimeEngine } from "./remove.js";
import { selectLatestVersionOfSelectedEngines, selectRuntimeEngine } from "./select.js";
import { renderSurveyResult } from "./survey.js";
import { runtimeUpdateAction } from "./update.js";

jest.mock("@inquirer/prompts", () => ({ select: jest.fn() }));

function createMockLogger() {
  const messages: string[] = [];
  const formatTagged = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings
      .reduce((acc, str, idx) => acc + str + (idx < values.length ? String(values[idx]) : ""), "")
      .replace(/\s+/g, " ")
      .trim();
  const logger = {
    info: jest.fn((...args: unknown[]) => {
      messages.push(args.map(String).join(" "));
    }),
    infoText: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      messages.push(formatTagged(strings, ...values));
    }),
    warn: jest.fn((...args: unknown[]) => {
      messages.push(args.map(String).join(" "));
    }),
    warnText: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      messages.push(formatTagged(strings, ...values));
    }),
    error: jest.fn((...args: unknown[]) => {
      messages.push(args.map(String).join(" "));
    }),
    errorText: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      messages.push(formatTagged(strings, ...values));
    }),
    debug: jest.fn(),
  } as unknown as SimpleLogger;
  return { logger, messages };
}

function makeEngine(overrides: Partial<RuntimeEngineInfo> = {}): RuntimeEngineInfo {
  return {
    name: "vllm-linux-x86_64-nvidia-cuda130-avx2",
    version: "0.16.0",
    engine: "vllm",
    platform: "linux",
    cpu: { architecture: "x86_64" },
    supportedModelFormatNames: ["MLX"],
    ...overrides,
  };
}

function makeDownloadableEngine(
  overrides: Partial<Extract<DownloadableRuntimeExtensionInfo, { type: "engine" }>> = {},
): Extract<DownloadableRuntimeExtensionInfo, { type: "engine" }> {
  return {
    type: "engine",
    name: "vllm-linux-x86_64-nvidia-cuda130-avx2",
    version: "0.17.0",
    package: "vllm",
    platform: "linux",
    cpu: { architecture: "x86_64" },
    supportedModelFormatNames: ["MLX"],
    localVersions: ["0.16.0"],
    ...overrides,
  };
}

function makeSurveyEngine(
  overrides: Partial<RuntimeHardwareSurveyEngine> = {},
): RuntimeHardwareSurveyEngine {
  return {
    name: "llama.cpp-mac-arm64-apple-metal-advsimd",
    version: "1.2.3",
    engine: "llama.cpp",
    platform: "darwin",
    compatibility: { status: "compatible" },
    supportedModelFormatNames: ["GGUF"],
    hardwareSurvey: {
      gpuSurveyResult: {
        result: { code: "success", message: "" },
        gpuInfo: [],
      },
      cpuSurveyResult: {
        result: { code: "success", message: "" },
      },
    },
    memoryInfo: {
      ramCapacity: 16 * 1024 * 1024 * 1024,
      vramCapacity: 8 * 1024 * 1024 * 1024,
      totalMemory: 16 * 1024 * 1024 * 1024,
    },
    ...overrides,
  };
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe("resolveMultipleRuntimeExtensions", () => {
  const splashOld = makeEngine({
    name: "splash-mac-arm64",
    version: "1.9.1",
    displayVersion: "1.9.0+lms.1",
    engine: "splash",
  });
  const splashNew = makeEngine({
    name: "splash-mac-arm64",
    version: "1.9.2",
    displayVersion: "1.9.1+lms.1",
    engine: "splash",
  });
  const mlx = makeEngine({
    name: "mlx-mac-arm64",
    version: "0.5.0",
    engine: "mlx",
  });
  const installed = [splashOld, splashNew, mlx];

  it("matches displayVersion when requested version contains +lms.", () => {
    expect(resolveMultipleRuntimeExtensions(installed, "splash-mac-arm64@1.9.1+lms.1")).toEqual([
      splashNew,
    ]);
    expect(resolveMultipleRuntimeExtensions(installed, "splash-mac-arm64@1.9.9+lms.1")).toEqual([]);
    expect(resolveMultipleRuntimeExtensions(installed, "mlx-mac-arm64@0.5.0+lms.1")).toEqual([]);
  });

  it("matches pack version when requested version does not contain +lms.", () => {
    expect(resolveMultipleRuntimeExtensions(installed, "splash-mac-arm64@1.9.1")).toEqual([
      splashOld,
    ]);
    expect(resolveMultipleRuntimeExtensions(installed, "splash-mac-arm64@1.9.0")).toEqual([]);
    expect(resolveMultipleRuntimeExtensions(installed, "mlx-mac-arm64@0.5.0")).toEqual([mlx]);
  });

  it("returns all installed versions when no version is specified", () => {
    expect(resolveMultipleRuntimeExtensions(installed, "splash-mac-arm64")).toEqual([
      splashOld,
      splashNew,
    ]);
  });
});

describe("listEngines", () => {
  it("prints displayVersion when present, falls back to pack version, and sorts by pack version", async () => {
    const engines: RuntimeEngineInfo[] = [
      makeEngine({
        name: "vllm-linux",
        version: "0.16.0",
        displayVersion: "0.33.0+lms.1",
      }),
      makeEngine({
        name: "vllm-linux",
        version: "0.17.0",
        // Deliberately lower lex/semver upstream string to verify sorting uses pack version.
        displayVersion: "0.10.0+lms.1",
      }),
      makeEngine({
        name: "mlx-mac",
        version: "0.5.0",
      }),
    ];
    const selections: SelectedRuntimeEngineMap = new Map<ModelFormatName, { name: string; version: string }>([
      ["MLX", { name: "vllm-linux", version: "0.17.0" }],
    ]);
    const client = {
      runtime: {
        engine: {
          list: jest.fn(async () => engines),
          getSelections: jest.fn(async () => selections),
        },
      },
    } as unknown as LMStudioClient;
    const { logger } = createMockLogger();
    const consoleSpy = jest.spyOn(console, "info").mockImplementation(() => {});

    await listEngines(logger, client, {});

    expect(consoleSpy).toHaveBeenCalledTimes(1);
    const output = String(consoleSpy.mock.calls[0][0]);
    expect(output).toContain("mlx-mac@0.5.0");
    expect(output).toContain("vllm-linux@0.10.0+lms.1");
    expect(output).toContain("vllm-linux@0.33.0+lms.1");
    expect(output).not.toContain("vllm-linux@0.16.0");
    expect(output).not.toContain("vllm-linux@0.17.0");
    expect(output.indexOf("vllm-linux@0.10.0+lms.1")).toBeLessThan(
      output.indexOf("vllm-linux@0.33.0+lms.1"),
    );
    const selectedLine = output.split("\n").find(line => line.includes("vllm-linux@0.10.0+lms.1"));
    expect(selectedLine).toContain("✓");
  });
});

describe("select", () => {
  it("selects by +lms. displayVersion, sends pack version to RPC, and prints displayVersion", async () => {
    const engine = makeEngine({
      name: "vllm-linux",
      version: "0.16.0",
      displayVersion: "0.33.0+lms.1",
      supportedModelFormatNames: ["MLX"],
    });
    const selectMock = jest.fn(async () => {});
    const client = {
      runtime: {
        engine: {
          list: jest.fn(async () => [engine]),
          getSelections: jest.fn(async () => new Map()),
          select: selectMock,
        },
      },
    } as unknown as LMStudioClient;
    const { logger, messages } = createMockLogger();

    await selectRuntimeEngine(logger, client, "vllm-linux@0.33.0+lms.1", false);

    expect(selectMock).toHaveBeenCalledWith(expect.objectContaining({ name: "vllm-linux", version: "0.16.0" }), "MLX");
    expect(messages.join("\n")).toContain("Selected vllm-linux@0.33.0+lms.1 for MLX");
  });

  it("prints displayVersion in disambiguation output when multiple versions match", async () => {
    const engines = [
      makeEngine({ name: "vllm-linux", version: "0.16.0", displayVersion: "0.33.0+lms.1" }),
      makeEngine({ name: "vllm-linux", version: "0.16.1", displayVersion: "0.33.0+lms.2" }),
    ];
    const client = {
      runtime: {
        engine: {
          list: jest.fn(async () => engines),
        },
      },
    } as unknown as LMStudioClient;
    const { logger, messages } = createMockLogger();
    jest.spyOn(process, "exit").mockImplementation(code => {
      throw new Error(`process.exit(${code})`);
    });

    await expect(selectRuntimeEngine(logger, client, "vllm-linux", false)).rejects.toThrow(
      "process.exit(1)",
    );
    const out = messages.join("\n");
    expect(out).toContain("  - vllm-linux@0.33.0+lms.1");
    expect(out).toContain("  - vllm-linux@0.33.0+lms.2");
  });

  it("selectLatestVersionOfSelectedEngines compares pack versions and prints displayVersion", async () => {
    const engines = [
      makeEngine({ name: "vllm-linux", version: "0.16.0", displayVersion: "0.33.0+lms.1" }),
      makeEngine({ name: "vllm-linux", version: "0.17.0", displayVersion: "0.10.0+lms.1" }),
    ];
    const selections: SelectedRuntimeEngineMap = new Map([
      ["MLX", { name: "vllm-linux", version: "0.16.0" }],
    ]);
    const selectMock = jest.fn(async () => {});
    const client = {
      runtime: {
        engine: {
          list: jest.fn(async () => engines),
          getSelections: jest.fn(async () => selections),
          select: selectMock,
        },
      },
    } as unknown as LMStudioClient;
    const { logger, messages } = createMockLogger();

    await selectLatestVersionOfSelectedEngines(logger, client);

    expect(selectMock).toHaveBeenCalledWith(expect.objectContaining({ name: "vllm-linux", version: "0.17.0" }), "MLX");
    expect(messages.join("\n")).toContain("Selected vllm-linux@0.10.0+lms.1 for MLX");
  });
});

describe("removeRuntimeEngine", () => {
  it("matches +lms. displayVersion, removes by pack version, and prints displayVersion", async () => {
    const engines = [
      makeEngine({ name: "vllm-linux", version: "0.16.0", displayVersion: "0.33.0+lms.1" }),
      makeEngine({ name: "vllm-linux", version: "0.16.1", displayVersion: "0.33.0+lms.2" }),
    ];
    const removeMock = jest.fn(async () => {});
    const client = {
      runtime: {
        engine: {
          list: jest.fn(async () => engines),
          remove: removeMock,
        },
      },
    } as unknown as LMStudioClient;
    const { logger, messages } = createMockLogger();

    await removeRuntimeEngine(logger, client, "vllm-linux@0.33.0+lms.2", true, false);

    expect(removeMock).toHaveBeenCalledTimes(1);
    expect(removeMock).toHaveBeenCalledWith({ name: "vllm-linux", version: "0.16.1" });
    const out = messages.join("\n");
    expect(out).toContain("About to remove vllm-linux@0.33.0+lms.2");
    expect(out).toContain("Removed vllm-linux@0.33.0+lms.2");
  });
});

describe("get", () => {
  it("renderRuntimeExtensionsList prints displayVersion and compares/sorts by pack version", () => {
    const extensions: Array<DownloadableRuntimeExtensionInfo> = [
      makeDownloadableEngine({
        name: "vllm-linux",
        version: "0.16.0",
        displayVersion: "0.33.0+lms.1",
        localVersions: ["0.15.0"],
      }),
      makeDownloadableEngine({
        name: "vllm-linux",
        version: "0.17.0",
        displayVersion: "0.10.0+lms.1",
        localVersions: ["0.16.0"],
      }),
    ];
    const localMap = buildLocalDisplayVersionMap([
      makeEngine({ name: "vllm-linux", version: "0.16.0", displayVersion: "0.33.0+lms.1" }),
    ]);
    const { logger, messages } = createMockLogger();

    renderRuntimeExtensionsList(logger, extensions, localMap);

    const lines = messages.join("\n").split("\n");
    // Row 1 is pack 0.17.0 (sorted first by pack version): latest local 0.33.0+lms.1, available 0.10.0+lms.1
    expect(lines[1]).toContain("0.33.0+lms.1");
    expect(lines[1]).toContain("0.10.0+lms.1");
    expect(lines[1]).toContain("update available");
    // Row 2 is pack 0.16.0: latest local 0.15.0 (no displayVersion), available 0.33.0+lms.1
    expect(lines[2]).toContain("0.15.0");
    expect(lines[2]).toContain("0.33.0+lms.1");
    expect(lines[2]).toContain("update available");
  });

  it("selectRuntimeExtensionToDownload shows displayVersion in interactive prompt choices", async () => {
    const ext1 = makeDownloadableEngine({
      name: "vllm-linux",
      version: "0.17.0",
      displayVersion: "0.34.0+lms.1",
      localVersions: ["0.16.0"],
    });
    const ext2 = makeDownloadableEngine({
      name: "vllm-linux",
      version: "0.15.0",
      localVersions: ["0.16.0"],
    });
    const client = {
      runtime: {
        engine: {
          list: jest.fn(async () => [
            makeEngine({ name: "vllm-linux", version: "0.16.0", displayVersion: "0.33.0+lms.1" }),
          ]),
        },
      },
    } as unknown as LMStudioClient;
    const { logger } = createMockLogger();
    const stdoutTTY = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
    const stdinTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
    Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
    const selectMock = inquirerSelect as jest.MockedFunction<typeof inquirerSelect>;
    selectMock.mockResolvedValueOnce(ext1);

    try {
      const chosen = await selectRuntimeExtensionToDownload(logger, client, [ext1, ext2], {
        allowIncompatible: false,
        list: false,
        yes: false,
      });
      expect(chosen).toBe(ext1);
      const choices = (
        selectMock.mock.calls[0][0] as unknown as { choices: Array<{ name: string }> }
      ).choices;
      expect(choices[0].name).toBe(
        "vllm-linux@0.34.0+lms.1 (Update available: 0.33.0+lms.1 -> 0.34.0+lms.1)",
      );
      expect(choices[1].name).toBe(
        "vllm-linux@0.15.0 (Downgrade available: 0.33.0+lms.1 -> 0.15.0)",
      );
    } finally {
      if (stdoutTTY !== undefined) {
        Object.defineProperty(process.stdout, "isTTY", stdoutTTY);
      } else {
        delete (process.stdout as { isTTY?: boolean }).isTTY;
      }
      if (stdinTTY !== undefined) {
        Object.defineProperty(process.stdin, "isTTY", stdinTTY);
      } else {
        delete (process.stdin as { isTTY?: boolean }).isTTY;
      }
    }
  });

  it("downloadRuntimeExtension downloads by pack version and logs displayVersion", async () => {
    const ext = makeDownloadableEngine({
      name: "vllm-linux",
      version: "0.17.0",
      displayVersion: "0.34.0+lms.1",
    });
    const downloadMock = jest.fn(async () => {});
    const client = {
      runtime: {
        extensions: {
          download: downloadMock,
        },
      },
    } as unknown as LMStudioClient;
    const { logger, messages } = createMockLogger();

    await downloadRuntimeExtension(logger, client, ext);

    expect(downloadMock).toHaveBeenCalledWith(
      { name: "vllm-linux", version: "0.17.0" },
      expect.objectContaining({ updateSelections: true }),
    );
    const out = messages.join("\n");
    expect(out).toContain("Download vllm-linux@0.34.0+lms.1...");
    expect(out).toContain("lms runtime select vllm-linux@0.34.0+lms.1");
  });
});

describe("runtimeUpdateAction", () => {
  it("compares pack versions for updates, prints displayVersion, and downloads pack version", async () => {
    const remote = makeDownloadableEngine({
      name: "vllm-linux",
      version: "0.17.0",
      // Lower upstream-looking string to prove update check uses pack version 0.17.0 > 0.16.0
      displayVersion: "0.10.0+lms.1",
      localVersions: ["0.16.0"],
    });
    const downloadMock = jest.fn(async () => {});
    const client = {
      runtime: {
        extensions: {
          search: jest.fn(async () => [remote]),
          download: downloadMock,
        },
        engine: {
          list: jest.fn(async () => [
            makeEngine({ name: "vllm-linux", version: "0.16.0", displayVersion: "0.33.0+lms.1" }),
          ]),
          getSelections: jest.fn(async () => new Map([["MLX", { name: "vllm-linux", version: "0.16.0" }]])),
        },
      },
    } as unknown as LMStudioClient;
    const { logger, messages } = createMockLogger();

    await runtimeUpdateAction(logger, client, undefined, {
      all: false,
      allowIncompatible: false,
      dryRun: false,
      yes: true,
    });

    expect(downloadMock).toHaveBeenCalledWith(
      { name: "vllm-linux", version: "0.17.0" },
      expect.objectContaining({ updateSelections: true }),
    );
    const out = messages.join("\n");
    expect(out).toContain("0.33.0+lms.1 →");
    expect(out).toContain("0.10.0+lms.1");
    expect(out).toContain("Updating vllm-linux from 0.33.0+lms.1 to 0.10.0+lms.1...");
    expect(out).toContain("Updated vllm-linux to version 0.10.0+lms.1.");
  });
});

describe("renderSurveyResult", () => {
  it("prints displayVersion when present and falls back to pack version", () => {
    const consoleSpy = jest.spyOn(console, "info").mockImplementation(() => {});

    renderSurveyResult({
      status: "ok",
      engines: [makeSurveyEngine({ version: "1.2.3", displayVersion: "b13489+lms.1" })],
    });
    expect(String(consoleSpy.mock.calls[0][0])).toContain(
      "Survey by llama.cpp-mac-arm64-apple-metal-advsimd (b13489+lms.1)",
    );

    consoleSpy.mockClear();
    renderSurveyResult({
      status: "ok",
      engines: [
        makeSurveyEngine({
          name: "mlx-mac-arm64",
          engine: "mlx",
          version: "0.5.0",
        }),
      ],
    });
    expect(String(consoleSpy.mock.calls[0][0])).toContain("Survey by mlx-mac-arm64 (0.5.0)");
  });
});
