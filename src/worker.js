// Public API only. No booking writes or private information are exposed.
function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}

async function health(db) {
  // Query actual schema instead of treating a binding alone as proof of readiness.
  const result = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('business_settings','services','weekly_hours','appointments','availability_blocks')"
  ).all();
  const state = await db.prepare("SELECT id FROM business_settings WHERE id = 1").first();
  const count = result.results.length;
  return count === 5 && state
    ? json({ status: "ready", database: "connected" })
    : json({ status: "initializing" }, 503);
}

async function getServices(db) {
  const result = await db.prepare(
    "SELECT id, name, category, description, duration_minutes, price_cop FROM services WHERE active=1 ORDER BY display_order, name"
  ).all();
  return json({ services: result.results });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (pathname !== "/api/health" && pathname !== "/api/services") {
      return json({ error: "Ruta no encontrada" }, 404);
    }
    if (request.method !== "GET") {
      return json({ error: "Método no permitido" }, 405, { Allow: "GET" });
    }
    if (!env.DB) return json({ status: "initializing" }, 503);

    try {
      if (pathname === "/api/health") return await health(env.DB);
      return await getServices(env.DB);
    } catch (error) {
      // Do not expose SQL errors, IDs, configuration or personal data publicly.
      console.error("D1 read failed", error?.name || "Error");
      return json({ status: "initializing" }, 503);
    }
  },
};
