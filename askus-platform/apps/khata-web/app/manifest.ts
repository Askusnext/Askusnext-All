import type { MetadataRoute } from 'next';
import { APP_NAME } from '@/lib/format';
import { at } from '@/lib/site';
export const dynamic = 'force-static';
/** Lets people add the site to their home screen. An iPhone shows notifications only for a site added this way. */
export default function manifest(): MetadataRoute.Manifest {
  return { name: APP_NAME, short_name: 'Khata', start_url: at('/app'), scope: at('/'), display: 'standalone', background_color: '#f4f2ed', theme_color: '#f4f2ed', icons: [192, 512].map((n) => ({ src: at(`/icon-${n}.png`), sizes: `${n}x${n}`, type: 'image/png' })) };
}
