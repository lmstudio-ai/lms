import { type SimpleLogger } from "@lmstudio/lms-common";
import { type ArtifactDownloadPlan } from "@lmstudio/lms-shared-types";
import { type LMStudioClient } from "@lmstudio/sdk";
import { downloadArtifact, formatCompatibilityTypeSuffix } from "./get.js";

jest.mock("@inquirer/prompts", () => ({ search: jest.fn(), select: jest.fn() }));

afterEach(() => jest.restoreAllMocks());

it("rejects a missing target quantization even when the drafter has that quantization", async () => {
  const selected = {
    displayName: "Target",
    sizeBytes: 1,
    quantName: "Q4_K_M",
    compatibilityType: "gguf" as const,
  };
  const plan: ArtifactDownloadPlan = {
    nodes: [
      {
        type: "artifact",
        owner: "owner",
        name: "model",
        state: "completed",
        artifactType: "model",
        dependencyNodes: [1, 2],
      },
      {
        type: "model",
        purpose: "baseModel",
        state: "completed",
        dependencyLabel: "Target",
        selected,
      },
      {
        type: "model",
        purpose: "draftModel",
        state: "completed",
        dependencyLabel: "Drafter",
        selected: { ...selected, displayName: "Drafter", quantName: "Q8_0" },
      },
    ],
    downloadSizeBytes: 2,
    downloadAction: "startNewDownload",
    version: 0,
  };
  const planner = {
    untilReady: async () => {},
    getPlan: () => plan,
    download: jest.fn(async () => {}),
    [Symbol.dispose]: () => {},
  };
  const client = {
    repository: { createArtifactDownloadPlanner: () => planner },
  } as unknown as LMStudioClient;
  const logger = { error: jest.fn(), info: jest.fn() } as unknown as SimpleLogger;
  jest.spyOn(process.stdout, "write").mockImplementation(() => true);
  jest.spyOn(process, "exit").mockImplementation(code => {
    throw new Error(`process.exit(${code})`);
  });

  await expect(
    downloadArtifact(client, logger, "owner", "model", {
      yes: true,
      requestedQuantName: "Q8_0",
    }),
  ).rejects.toThrow("process.exit(1)");
  expect(logger.error).toHaveBeenCalledWith("Cannot find variant Q8_0.");
  expect(planner.download).not.toHaveBeenCalled();
});

describe("formatCompatibilityTypeSuffix", () => {
  it.each([
    ["gguf", "[GGUF]"],
    ["safetensors", "[MLX]"],
    ["torch_safetensors", "[PT]"],
    ["onnx", ""],
  ] as const)("labels %s as %s", (compatibilityType, expected) => {
    expect(formatCompatibilityTypeSuffix(compatibilityType)).toBe(expected);
  });
});
