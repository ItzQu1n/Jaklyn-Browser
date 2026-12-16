const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const HOST_RE = /^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/;
const LOCALHOST_RE = /^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/|$)/i;

/**
 * Turn user input from the address bar into a URL. Anything that is not a
 * URL is searched with the given engine (searchUrl is the URL prefix).
 */
export function toUrl(input: string, searchUrl: string): string {
  const text = input.trim();
  if (!text) return 'about:blank';

  if (SCHEME_RE.test(text)) return text;

  if (HOST_RE.test(text) || LOCALHOST_RE.test(text)) {
    return `https://${text}`;
  }

  return searchUrl + encodeURIComponent(text);
}
