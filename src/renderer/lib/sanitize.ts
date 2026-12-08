// Nettoyage strict du HTML provenant des boutiques avant affichage.
import { img } from './util';

const ALLOWED = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'IMG', 'A', 'SPAN', 'DIV', 'BLOCKQUOTE', 'HR', 'TABLE', 'TBODY', 'TR', 'TD', 'TH', 'SUP', 'SUB']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'LINK', 'META', 'VIDEO', 'AUDIO', 'SOURCE', 'SVG']);

export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement;
  const walk = (el: Element) => {
    for (const child of [...el.children]) {
      if (DROP.has(child.tagName)) {
        child.remove();
        continue;
      }
      walk(child);
      if (!ALLOWED.has(child.tagName)) {
        child.replaceWith(...child.childNodes);
        continue;
      }
      const keep: Record<string, string> = {};
      if (child.tagName === 'IMG') {
        const src = child.getAttribute('src') ?? '';
        if (/^https?:\/\//.test(src) || src.startsWith('//')) keep.src = img(src.startsWith('//') ? 'https:' + src : src)!;
        else {
          child.remove();
          continue;
        }
        keep.loading = 'lazy';
        keep.alt = '';
      }
      if (child.tagName === 'A') {
        const href = child.getAttribute('href') ?? '';
        if (/^https?:\/\//.test(href)) keep['data-href'] = href;
      }
      for (const a of [...child.attributes]) child.removeAttribute(a.name);
      for (const [k, v] of Object.entries(keep)) child.setAttribute(k, v);
    }
  };
  walk(root);
  return root.innerHTML;
}

/** Décode les liens « linkfilter » de Steam vers leur destination réelle. */
export function realHref(href: string) {
  const m = href.match(/linkfilter\/\?(?:u|url)=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : href;
}
