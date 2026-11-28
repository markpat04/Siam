const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const supabaseUrl = env.SIAM_SUPABASE_URL;
    const publishableKey = env.SIAM_SUPABASE_PUBLISHABLE_KEY;
    if (pathname === '/api/admin/config' && request.method === 'GET') {
      if (!supabaseUrl || !publishableKey) return new Response(null, { status: 503, headers: noStore });
      return Response.json({ url: supabaseUrl, key: publishableKey }, { headers: noStore });
    }
    if (pathname === '/api/admin/tour-release' && request.method === 'POST') {
      const authorization = request.headers.get('authorization');
      if (!authorization?.startsWith('Bearer ')) return new Response(null, { status: 401, headers: noStore });
      if (!supabaseUrl || !publishableKey || !env.SIAM_RELEASE_TOKEN || !env.SIAM_RELEASE_REF) {
        return new Response(null, { status: 503, headers: noStore });
      }
      try {
        const access = await fetch(new URL('/rest/v1/rpc/can_manage_tours', supabaseUrl), {
          method: 'POST',
          headers: { apikey: publishableKey, authorization, 'Content-Type': 'application/json' },
          body: '{}',
        });
        if (access.status >= 500) return new Response(null, { status: 502, headers: noStore });
        if (!access.ok || await access.json() !== true) return new Response(null, { status: 403, headers: noStore });
        const dispatch = await fetch('https://api.github.com/repos/markpat04/Siam/actions/workflows/tour-staging.yml/dispatches', {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${env.SIAM_RELEASE_TOKEN}`,
            'Content-Type': 'application/json',
            'User-Agent': 'Siam-Tour-Admin',
          },
          body: JSON.stringify({ ref: env.SIAM_RELEASE_REF }),
        });
        return new Response(null, { status: dispatch.ok ? 202 : 502, headers: noStore });
      } catch {
        return new Response(null, { status: 502, headers: noStore });
      }
    }
    if (pathname.startsWith('/api/admin/')) return new Response(null, { status: 404, headers: noStore });
    return env.ASSETS.fetch(request);
  },
};
