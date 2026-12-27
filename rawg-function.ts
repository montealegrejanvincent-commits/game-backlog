// Supabase Edge Function "rawg": keeps the RAWG key on the server.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: cors });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });

  // Only logged-in users may spend our RAWG requests.
  const user = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: {
      Authorization: request.headers.get("Authorization") ?? "",
      apikey: request.headers.get("apikey") ?? "",
    },
  });
  if (!user.ok) return reply({ error: "Please log in." }, 401);

  const { path, params } = await request.json();
  // Allow only game search and game details.
  if (!/^games(\/\d+)?$/.test(path)) return reply({ error: "Not allowed." }, 400);

  const query = new URLSearchParams({ ...params, key: Deno.env.get("RAWG_API_KEY") ?? "" });
  const response = await fetch(`https://api.rawg.io/api/${path}?${query}`);
  return reply(await response.json(), response.status);
});
