import { quotationPreviewTags } from './og.js';

// Everything is served from the static site. Only a customer's quotation link (/q/<token>) passes through here, to add the
// preview picture WhatsApp shows when the link is sent. Without API_BASE_URL set, the page is served untouched.
export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);
    if (request.method !== 'GET' || !(response.headers.get('content-type') || '').includes('text/html')) return response;
    const tags = quotationPreviewTags(request.url, env.API_BASE_URL);
    if (!tags) return response;
    return new HTMLRewriter()
      .on('head', { element(el) { el.append(tags, { html: true }); } })
      .transform(response);
  },
};
