/** The villages beside your own: what a feed's or a friend's cabins are, from what was fetched for them. */
import type { Bookmark } from './bookmarks';
import type { Cluster } from './social';
import { proxied } from '../site/proxyUrl';

/** A cabin: a bookmark of yours, or one of another village's. */
export type Cabin = Bookmark & {
  /** False for a cabin named by where it came from, such as a feed's item, whose page isn't fetched to dress it. */
  preview?: boolean;
  /** For a cabin that isn't fetched itself: the site whose logo and colours it wears instead. */
  site?: string;
};

/** A village beside your own. */
export interface OtherVillage {
  /** Stable, such as 'feed:3' or 'friend:12', so that it keeps its place in the landscape. */
  key: string;
  kind: 'feed' | 'friend';
  title: string;
  cabins: Cabin[];
  /** A picture to float beside its name, if it has its own: a friend's. A feed's comes from its site. */
  logo?: string;
}

/** A feed's or friend's village, from what was fetched for it. */
export function villageOf(cluster: Cluster): OtherVillage {
  if (cluster.kind === 'feed') {
    return {
      key: `feed:${cluster.id}`,
      kind: 'feed',
      title: cluster.title || hostOf(cluster.siteUrl) || 'Feed',
      cabins: cluster.items.map((item) => ({ url: item.url, title: item.title || hostOf(item.url) || item.url, preview: false, ...siteOf(cluster.siteUrl, item.url) })),
    };
  }
  return {
    key: `friend:${cluster.id}`,
    kind: 'friend',
    title: `${cluster.name}'s links`,
    ...(cluster.picture ? { logo: proxied(cluster.picture) } : {}),
    cabins: cluster.bookmarks.map(({ url, title, custom }) => ({ url, title, ...(custom ? { custom } : {}) })),
  };
}

/** The feed's own site, or failing that the item's, as the place to take a look from. */
function siteOf(siteUrl: string | undefined, itemUrl: string): { site?: string } {
  // The feed's own page for its site, as it gives it, since a site may live below its host's root.
  try {
    if (siteUrl && /^https?:$/.test(new URL(siteUrl).protocol)) return { site: new URL(siteUrl).href };
  } catch {
    // Not an address: fall back to the item's.
  }
  try {
    return { site: new URL(itemUrl).origin + '/' };
  } catch {
    return {};
  }
}

function hostOf(url: string | undefined): string {
  try {
    return url ? new URL(url).hostname : '';
  } catch {
    return '';
  }
}
