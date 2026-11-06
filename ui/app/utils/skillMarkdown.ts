import MarkdownIt from 'markdown-it'

// Validate both the source destination and percent-decoded form before MarkdownIt
// normalizes it (normalization can hide backslashes). No plugin may emit raw HTML.
function isSafeLink(href: string): boolean {
  if (/%25/i.test(href)) return false
  let decoded: string
  try { decoded = decodeURIComponent(href) } catch { return false }
  for (const [index, value] of [href, decoded].entries()) {
    // Control characters are intentionally rejected at this URL trust boundary.
    // eslint-disable-next-line no-control-regex
    if ((index === 0 && /\s/u.test(value)) || /[\u0000-\u001f\u007f\\]/u.test(value) || value.startsWith('//')) return false
    const scheme = value.match(/^([^/?#]*):/)
    if (scheme && !/^(https?|mailto)$/i.test(scheme[1] || '')) return false
    if (/^https?:/i.test(value)) {
      if (!/^https?:\/\//i.test(value)) return false
      try { if (!new URL(value).hostname) return false } catch { return false }
    }
  }
  return true
}

const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false })
const normalizeLink = markdown.normalizeLink.bind(markdown)
markdown.normalizeLink = href => isSafeLink(href) ? normalizeLink(href) : ''
markdown.validateLink = href => Boolean(href) && isSafeLink(href)
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  const token = tokens[index]!
  if (/^(https?:|mailto:)/i.test(String(token.attrGet('href') || ''))) {
    token.attrSet('rel', 'noopener noreferrer nofollow')
    if (/^https?:/i.test(String(token.attrGet('href')))) token.attrSet('target', '_blank')
  }
  return renderer.renderToken(tokens, index, options)
}
// Images are labels only, including local images: there is no src or media request.
markdown.renderer.rules.image = (tokens, index) =>
  `<span class="skill-markdown-image">${markdown.utils.escapeHtml(`[Image: ${tokens[index]!.content || 'no description'}]`)}</span>`

/** The sole HTML-producing boundary for the Skill reader; source HTML stays text. */
export function renderSkillMarkdown(source: string): string {
  return markdown.render(source)
}

/** Inline findings share the reader's escaped HTML, link and inert-image policy. */
export function renderSkillInlineMarkdown(source: string): string {
  return markdown.renderInline(source)
}
