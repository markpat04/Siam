import { database, reconcileBooking } from "./checkout.mjs";
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
export async function proposalRoute(request, env) {
  const match = new URL(request.url).pathname.match(
    /^\/api\/proposals\/([a-f0-9-]{36})(\/checkout)?$/i,
  );
  if (!match) return null;
  if (request.method !== (match[2] ? "POST" : "GET"))
    return new Response(null, { status: 405, headers });
  try {
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer "))
      return new Response(null, { status: 401, headers });
    const auth = await fetch(new URL("/auth/v1/user", env.SIAM_SUPABASE_URL), {
      headers: { apikey: env.SIAM_SUPABASE_PUBLISHABLE_KEY, authorization },
    });
    if (!auth.ok) return new Response(null, { status: 401, headers });
    const user = await auth.json();
    if (
      !user ||
      typeof user.id !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(user.id) ||
      user.is_anonymous !== false ||
      typeof user.email !== "string" ||
      !user.email.trim() ||
      typeof user.email_confirmed_at !== "string" ||
      !Number.isFinite(Date.parse(user.email_confirmed_at))
    )
      return new Response(null, { status: 403, headers });
    const rows = await database(
      env,
      "proposals?id=eq." + match[1] + "&select=*",
    );
    const offer = rows[0];
    if (!offer || offer.recipient_email !== user.email?.toLowerCase())
      return new Response(null, { status: 404, headers });
    if (!match[2]) return Response.json(offer, { headers });
    const result = await database(env, "rpc/hold_proposal", {
      method: "POST",
      body: JSON.stringify({
        p_proposal: offer.id,
        p_customer: user.id,
        p_email: user.email,
        p_verified: true,
      }),
    });
    const b = Array.isArray(result) ? result[0] : result;
    const session = await reconcileBooking(env, b);
    return Response.json(
      {
        booking_id: b.id,
        url:
          session.status === "open" && Date.parse(b.hold_until) > Date.now()
            ? session.url
            : null,
        hold_until: b.hold_until,
      },
      { headers },
    );
  } catch {
    return Response.json(
      {
        error:
          "Proposal unavailable. Retry the same link. / ข้อเสนอไม่พร้อม กรุณาลองลิงก์เดิม",
      },
      { status: 503, headers },
    );
  }
}
