import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const allowed: Record<string, RegExp[]> = {
  GET: [/^controllers$/, /^experiment$/, /^client_ctrl\/[^/]+\/(capabilities|network\/(get_slices|get_status))$/],
  POST: [/^client_ctrl\/[^/]+\/(config|control_test|network\/(select_slice|disconnect))$/, /^s_kpi_ctrl\/(config|control)$/, /^eric_ctrl\/(live_metrics|set_thresholds)$/, /^experiment\/control$/],
  DELETE: [/^controllers\/[^/]+$/],
};
async function proxyRequest(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const base = process.env.ORCHESTRATOR_URL || process.env.NEXT_PUBLIC_ORCHESTRATOR_URL;
  if (!base) return NextResponse.json({ error: "ORCHESTRATOR_URL is not configured" }, { status: 500 });
  const { path } = await context.params;
  if (path.some(part => !part || part === "." || part === ".." || /[/\\]/.test(part)) || !allowed[request.method]?.some(pattern => pattern.test(path.join("/")))) {
    return NextResponse.json({ error: "Unsupported Orchestrator endpoint" }, { status: 404 });
  }
  try {
    const target = `${base.replace(/\/+$/, "")}/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`;
    const text = request.method === "POST" ? await request.text() : "";
    const response = await fetch(target, {
      method: request.method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { Accept: "application/json", ...(text ? { "Content-Type": "application/json" } : {}) },
      ...(text ? { body: text } : {}),
    });
    const body = await response.text();
    return new NextResponse([204, 205, 304].includes(response.status) ? null : body, { status: response.status, headers: { "Content-Type": response.headers.get("content-type") || "application/json", "Cache-Control": "no-store" } });
  } catch (error) {
    const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json({ error: timeout ? "Orchestrator request timed out; execution outcome unknown" : "Cannot complete request to Orchestrator; execution outcome unknown" }, { status: timeout ? 504 : 502 });
  }
}
export const GET = proxyRequest;
export const POST = proxyRequest;
export const DELETE = proxyRequest;
