// Pages Function: everything under /api goes to the Worker of the editor (the pictures API, /photos/*) through the service binding API
// of wrangler.toml. The page and the API share an address, so the sign-in cookie of the domain goes along without any cross-origin calls.
// The request is passed on unchanged; the Worker ignores the /api in front of the path.

interface Env {
  API: { fetch(request: Request): Promise<Response> }
}

export const onRequest = ({ request, env }: { request: Request; env: Env }): Promise<Response> => env.API.fetch(request)
