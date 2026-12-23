const BACKEND = "https://uth-seatsense-api.onrender.com";
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const target = new URL(BACKEND);
      target.pathname = url.pathname === "/api/auth-ready" && request.method === "GET"
        ? "/health" : url.pathname;
      target.search = url.search;
      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.delete("cookie");
      try {
        const upstream = await fetch(new Request(target, {
          method: request.method,
          headers,
          body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
          redirect: "manual",
        }));
        const response = new Response(upstream.body, upstream);
        response.headers.set("Cache-Control", "no-store");
        response.headers.set("X-Content-Type-Options", "nosniff");
        return response;
      } catch {
        return Response.json({error:{code:"upstream_unavailable",message:"Backend temporarily unavailable"}}, {status:502});
      }
    }
    if (url.pathname.startsWith("/cv/")) {
      const room = url.pathname.replace(/\/$/, "").split("/").pop();
      if (!["B301A-L1", "B301A-L2", "CS3-TK1"].includes(room) || url.pathname.replace(/\/$/, "") !== "/cv/"+room) {
        return new Response("Unknown webcam room", {status:404});
      }
      const page = new URL(request.url);
      page.pathname = "/cv-webcam";
      page.search = "";
      const webcamAsset = await env.ASSETS.fetch(new Request(page, request));
      const response = new Response(webcamAsset.body, webcamAsset);
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("X-Frame-Options", "DENY");
      response.headers.set("Permissions-Policy", "camera=(self), microphone=()");
      response.headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; media-src 'self' blob:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      return response;
    }
    const asset = await env.ASSETS.fetch(request);
    if (asset.status === 404 && request.method === "GET" && request.headers.get("Accept")?.includes("text/html")) {
      const index = new URL(request.url);
      index.pathname = "/index.html";
      return env.ASSETS.fetch(new Request(index, request));
    }
    return asset;
  }
};
