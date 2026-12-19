import type { CloudflareClient } from './client.ts';
import type { SiteRouteKvWrite } from './site-route.ts';

type KvValueWriter = Pick<CloudflareClient, 'putKvValue' | 'deleteKvValue'>;

/**
 * Adapts the server-side Cloudflare KV REST client (bound to one namespace) to
 * the `SiteRouteKvWrite` contract used by `syncSiteRoute`.
 *
 * The namespace id is an identifier from validated server env, never a secret.
 * Values and keys are passed through to the client, which never logs them.
 */
export function createCloudflareSiteRouteKv(
  client: KvValueWriter,
  namespaceId: string,
): SiteRouteKvWrite {
  return {
    put: async (key, value) => {
      await client.putKvValue(namespaceId, key, value);
    },
    delete: async (key) => {
      await client.deleteKvValue(namespaceId, key);
    },
  };
}
