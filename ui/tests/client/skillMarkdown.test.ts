import { describe, expect, it } from 'vitest'
import { renderSkillMarkdown } from '../../app/utils/skillMarkdown'

describe('Skill Markdown reader', () => {
  it('renders legitimate structure and preserves escaped fenced code', () => {
    const html = renderSkillMarkdown('# Instructions\n\n## Steps\n\n- **Read** first\n- Use `safe()`\n\n1. Continue\n\n```html\n<script>alert("test")</script>\n<form>literal code</form>\n```')
    expect(html).toContain('<h1>Instructions</h1>')
    expect(html).toContain('<h2>Steps</h2>')
    expect(html).toContain('<ul>')
    expect(html).toContain('<ol>')
    expect(html).toContain('<strong>Read</strong>')
    expect(html).toContain('<code>safe()</code>')
    expect(html).toContain('<pre><code class="language-html">&lt;script&gt;')
    expect(html).toContain('&lt;form&gt;literal code&lt;/form&gt;')
    expect(html).not.toMatch(/<(script|form)\b/i)
  })

  it('escapes raw active HTML and attribute injection', () => {
    const html = renderSkillMarkdown('<script>alert(1)</script>\n<iframe src="https://example.com"></iframe>\n<form><input autofocus onfocus="alert(1)"></form>\n<img src="https://example.com/tracker" onerror="alert(1)">\n<a href="javascript:alert(1)">raw</a>')
    expect(html).not.toMatch(/<(script|iframe|form|input|img|a)\b/i)
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&lt;iframe')
  })

  it.each([
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,test',
    'vbscript:alert(1)', '//example.com/tracker', '/\\example.com/tracker',
    'https:\\example.com', 'https:/example.com', '%2f%2fexample.com',
    '%5c%5cexample.com', 'java%0ascript:alert(1)', 'javascript%3Aalert(1)',
    '%252f%252fexample.com', 'file:///etc/passwd', 'javascript&#58;alert(1)',
    '&#47;&#47;example.com', 'https://example.com/%0dtest',
  ])('does not make unsafe destination clickable: %s', destination => {
    const html = renderSkillMarkdown(`[Label](<${destination}>)`)
    expect(html).not.toContain('<a ')
    expect(html).toContain('Label')
  })

  it('applies the same URL policy to references and autolinks', () => {
    const html = renderSkillMarkdown('[Label][unsafe]\n\n[unsafe]: //example.com\n\n<javascript:alert(1)>\n\n<https://example.com/docs>')
    expect(html.match(/<a /g)).toHaveLength(1)
    expect(html).toContain('href="https://example.com/docs" rel="noopener noreferrer nofollow"')
  })

  it('keeps supported links and escapes link attributes', () => {
    const html = renderSkillMarkdown('[Web](https://example.com/?a=1&b=2 "a &quot; title") [Email](mailto:reader@example.com) [Relative](./guide.md) [Root](/guide) [Section](#steps)')
    expect(html.match(/<a /g)).toHaveLength(5)
    expect(html).toContain('href="https://example.com/?a=1&amp;b=2"')
    expect(html.match(/rel="noopener noreferrer nofollow"/g)).toHaveLength(2)
    expect(html).toContain('title="a &quot; title"')
    expect(html).toContain('href="./guide.md"')
    expect(html.match(/target="_blank"/g)).toHaveLength(1)
    expect(html).toContain('rel="noopener noreferrer nofollow" target="_blank"')
    expect(renderSkillMarkdown('[Guide](references/my%20guide.md)')).toContain('href="references/my%20guide.md"')
  })

  it('never emits media-fetching elements for remote, local or reference images', () => {
    const html = renderSkillMarkdown('![Remote <img onerror=alert(1)>](https://example.com/tracker.svg)\n\n![Local](./diagram.png)\n\n![Reference][image]\n\n[image]: https://example.com/other.png\n\n![Data](data:image/png;base64,AAAA)')
    expect(html).toContain('[Image: Remote &lt;img onerror=alert(1)&gt;]')
    expect(html).toContain('[Image: Local]')
    expect(html).toContain('[Image: Reference]')
    expect(html).not.toMatch(/<(img|video|audio|source|iframe|object|embed)\b|\bsrc=/i)
  })
})
