import {
  getControllers,
  getExperiment,
  type ConfigRequest,
  type SKpiConfigRequest,
  type SliceRequest,
  getClientCapabilities,
  getClientSlices,
  getClientNetworkStatus,
  selectClientSlice,
  sendClientConfig,
  sendClientControl,
  sendSKpiConfig,
  sendSKpiControl,
  sendEricssonThresholds,
  sendEricssonLiveMetrics,
} from "./orchestratorApi";

type TestStatus = "passed" | "failed";

type ControlAction = "start" | "stop" | "pause" | "resume";

export interface OrchestratorEndpointTestResult {
  name: string;
  method: "GET" | "POST" | "DELETE";
  path: string;
  status: TestStatus;
  response?: unknown;
  error?: string;
  note?: string;
}

interface RunEndpointTestsOptions {
  clientId: string;
  clientConfigPayload: ConfigRequest;
  skpiConfigPayload: SKpiConfigRequest;
  ericssonThresholdsPayload: {
    high: number;
    low: number;
  };
  slicePayload?: SliceRequest;
  allowMutations?: boolean;
  controlAction?: ControlAction;
}

async function runTest(
  test: Omit<OrchestratorEndpointTestResult, "status" | "response" | "error">,
  callback: () => Promise<unknown>,
): Promise<OrchestratorEndpointTestResult> {
  try {
    const response = await callback();

    return {
      ...test,
      status: "passed",
      response,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return {
      ...test,
      status: "failed",
      error: message,
    };
  }
}
export async function runOrchestratorEndpointTests({
  clientId,
  clientConfigPayload,
  skpiConfigPayload,
  ericssonThresholdsPayload,
  slicePayload = {
    SST: 1,
    SD: 82,
  },
  controlAction = "pause",
  allowMutations = false,
}: RunEndpointTestsOptions): Promise<OrchestratorEndpointTestResult[]> {
  const results = await runReadOnlyEndpointTests(clientId);
  if (!allowMutations || results.some(result => result.status === "failed")) return results;
  // Mutating tests are explicitly opt-in. Run one at a time; stop on first failure.
  const tests: (() => Promise<OrchestratorEndpointTestResult>)[] = [
    () => runTest(
      {
        name: "Client select slice",
        method: "POST",
        path: `/client_ctrl/${clientId}/network/select_slice`,
        note: "Validates SliceRequest body. Needs a registered client controller.",
      },
      () => selectClientSlice(clientId, slicePayload),
    ),
    () => runTest(
      {
        name: "Client configuration",
        method: "POST",
        path: `/client_ctrl/${clientId}/config`,
        note: "Validates ConfigRequest body. Needs a registered client controller.",
      },
      () => sendClientConfig(clientId, clientConfigPayload),
    ),
    () => runTest(
      {
        name: "Client control test",
        method: "POST",
        path: `/client_ctrl/${clientId}/control_test`,
        note: "Uses action='pause' by default to avoid starting traffic during schema tests.",
      },
      () => sendClientControl(clientId, controlAction),
    ),
    () => runTest(
      {
        name: "Server-side KPI configuration",
        method: "POST",
        path: "/s_kpi_ctrl/config",
        note: "Validates SKpiConfigRequest body.",
      },
      () => sendSKpiConfig(skpiConfigPayload),
    ),
    () => runTest(
      {
        name: "Server-side KPI control",
        method: "POST",
        path: "/s_kpi_ctrl/control",
        note: "Uses action='pause' by default. Needs matching registered/known client_id.",
      },
      () => sendSKpiControl(controlAction, clientId),
    ),
    () => runTest(
      {
        name: "Ericsson set thresholds",
        method: "POST",
        path: "/eric_ctrl/set_thresholds",
        note: "Validates Ericsson thresholds body.",
      },
      () => sendEricssonThresholds(ericssonThresholdsPayload),
    ),
    () => runTest(
      {
        name: "Ericsson live metrics control",
        method: "POST",
        path: "/eric_ctrl/live_metrics",
        note: "Uses action='pause' by default to avoid starting collection during schema tests.",
      },
      () => sendEricssonLiveMetrics(controlAction),
    ),
  ];

  for (const test of tests) {
    const result = await test();
    results.push(result);
    if (result.status === "failed") break;
  }
  return results;
}

// Safe first-stage checks: no configurations, traffic or controller removal.
export async function runReadOnlyEndpointTests(clientId?: string): Promise<OrchestratorEndpointTestResult[]> {
  const results = [
    await runTest({ name: "List registered controllers", method: "GET", path: "/controllers" }, getControllers),
    await runTest({ name: "Get experiment", method: "GET", path: "/experiment" }, getExperiment),
  ];
  if (clientId) {
    for (const [suffix, fn] of [["/capabilities", getClientCapabilities], ["/network/get_slices", getClientSlices], ["/network/get_status", getClientNetworkStatus]] as const) {
      results.push(await runTest({ name: suffix, method: "GET", path: `/client_ctrl/${clientId}${suffix}` }, () => fn(clientId)));
    }
  }
  return results;
}
