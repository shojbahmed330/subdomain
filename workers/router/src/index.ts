import { handleRouterRequest, type RouterEnv } from './router';

/**
 * Cloudflare Worker entry point for the Router Worker.
 *
 * `SITES_ROOT_DOMAIN` is a plain server-side configuration value set per
 * environment; no account id, zone id or API token belongs in this Worker.
 */
export default {
  fetch(request: Request, env: RouterEnv): Response {
    return handleRouterRequest(request, { rootDomain: env.SITES_ROOT_DOMAIN });
  },
};
