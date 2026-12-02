const API_BASE_URL = "/api/orchestrator";

export type ControlAction = "start" | "stop" | "pause" | "resume";
export type LocalFileType = "bulk_http" | "web_api" | "abr_video" | "volumetric_tiles" | "interactive_xr_ws" | "robotics_mqtt" | "live_rtmp_ingest";
export type TimingParams = { test_duration?: number | null; repeat?: number | null; align_to_rop?: boolean; idle_rops?: number };
export type InfluxParams = { url?: string | null; token?: string | null; org?: string | null; bucket?: string | null; measurement?: string | null };
export type NetworkParams = { source_ip?: string | null; port?: number | null; interface?: string | null };
export type SliceRequest = { CID?: number | null; SST?: number | null; SD?: number | null; DNN?: string | null };
export type ConfigRequest = {
  mode: "default" | "custom";
  traffic: { type: "local_file" | "docker_image"; local_file?: LocalFileType | null; docker_image?: string | null };
  kpis: ("latency" | "goodput" | "CE")[];
  kpi_parameters?: { network: NetworkParams; influx: InfluxParams; timing: TimingParams } | null;
  debug?: boolean;
};
export type SKpiConfigRequest = { clients: Record<string, {
  kpis: ("latency" | "retransmissions")[];
  network?: { interface?: string | null; destination_ip?: string | null; port?: number | null } | null;
  influxdb?: InfluxParams | null;
  experiment?: TimingParams | null;
  debug?: boolean;
}> };
export type ExperimentRequest = { action: ControlAction; clients?: string[] | null };
export type EricssonThresholdsRequest = { high: number; low: number };

export class OrchestratorApiError extends Error {
  constructor(public readonly status: number, public readonly response: unknown, path: string, message: string) {
    super(`API error ${status} (${path}): ${message}`);
    this.name = "OrchestratorApiError";
  }
}

async function apiRequest(path: string, method: "GET" | "POST" | "DELETE" = "GET", payload?: unknown): Promise<unknown> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method, cache: "no-store", headers: { Accept: "application/json", ...(payload === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  const text = await response.text();
  let data: unknown = text;
  try { data = JSON.parse(text); } catch { /* Preserve non-JSON responses. */ }
  if (!response.ok) throw new OrchestratorApiError(response.status, data, path, text);
  return data;
}
function clientPath(ctrlId: string, suffix: string) {
  if (!ctrlId.trim() || ctrlId === "." || ctrlId === ".." || /[/\\]/.test(ctrlId)) throw new Error("Invalid controller ID");
  return `/client_ctrl/${encodeURIComponent(ctrlId)}${suffix}`;
}
export function getControllers() { return apiRequest("/controllers"); }
export function removeController(ctrlId: string) {
  clientPath(ctrlId, "");
  return apiRequest(`/controllers/${encodeURIComponent(ctrlId)}`, "DELETE");
}
export function getClientCapabilities(ctrlId: string) { return apiRequest(clientPath(ctrlId, "/capabilities")); }
export function getClientSlices(ctrlId: string) { return apiRequest(clientPath(ctrlId, "/network/get_slices")); }
export function getClientNetworkStatus(ctrlId: string) { return apiRequest(clientPath(ctrlId, "/network/get_status")); }
export function selectClientSlice(ctrlId: string, payload: SliceRequest) { return apiRequest(clientPath(ctrlId, "/network/select_slice"), "POST", payload); }
export function disconnectClientNetwork(ctrlId: string) { return apiRequest(clientPath(ctrlId, "/network/disconnect"), "POST"); }
export function sendClientConfig(ctrlId: string, payload: ConfigRequest) { return apiRequest(clientPath(ctrlId, "/config"), "POST", payload); }
export function sendClientControl(ctrlId: string, action: ControlAction) { return apiRequest(clientPath(ctrlId, "/control_test"), "POST", { action }); }
export function sendSKpiConfig(payload: SKpiConfigRequest) { return apiRequest("/s_kpi_ctrl/config", "POST", payload); }
export function sendSKpiControl(action: ControlAction, clientId: string) { return apiRequest("/s_kpi_ctrl/control", "POST", { action, client_id: clientId }); }
export function sendEricssonThresholds(payload: EricssonThresholdsRequest) {
  if (!Number.isInteger(payload.high) || payload.high < 5 || payload.high > 100 || !Number.isInteger(payload.low) || payload.low < 1 || payload.low > 50) throw new Error("Thresholds outside OpenAPI limits");
  return apiRequest("/eric_ctrl/set_thresholds", "POST", payload);
}
export function sendEricssonLiveMetrics(action: ControlAction) { return apiRequest("/eric_ctrl/live_metrics", "POST", { action }); }
export function sendExperimentControl(payload: ExperimentRequest) { return apiRequest("/experiment/control", "POST", payload); }
export function getExperiment() { return apiRequest("/experiment"); }
