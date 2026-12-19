// The social-preview tags for a customer's quotation link (/q/<token>). Pure, so it can be tested without the Workers runtime.
const TOKEN = /^[\w-]+\.\d+\.[\w-]+$/;

/** The <meta> tags to add to the page head, or null when this is not a quotation link or no API address is configured. */
export function quotationPreviewTags(pageUrl, apiBase) {
  const url = new URL(pageUrl);
  const m = url.pathname.match(/^\/q\/([^/]+)\/?$/);
  const base = (apiBase || '').trim().replace(/\/+$/, '');
  if (!m || !base || !TOKEN.test(m[1])) return null;
  const image = `${base}/public/quotations/${m[1]}/preview.png`;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return [
    ['og:type', 'website'],
    ['og:site_name', 'Askus Next Global Solutions'],
    ['og:title', 'Your motor insurance quotation'],
    ['og:description', 'See every company\u2019s amount and pay online.'],
    ['og:url', `${url.origin}${url.pathname}`],
    ['og:image', image],
    ['og:image:width', '1200'],
    ['og:image:height', '630'],
    ['twitter:card', 'summary_large_image'],
    ['twitter:image', image],
  ].map(([k, v]) => `<meta ${k.startsWith('twitter') ? 'name' : 'property'}="${k}" content="${esc(v)}">`).join('');
}
