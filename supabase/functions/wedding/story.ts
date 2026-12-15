import sanitizeHtml from 'npm:sanitize-html@2.18.2'

const color = /^(?:#[0-9a-f]{3,8}|rgba?\([0-9.,% ]+\))$/i
const layout = ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre']

export function sanitizeStory(html: string) {
  return sanitizeHtml(html, {
    allowedTags: [...layout, 'br', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
      'ul', 'ol', 'sub', 'sup', 'code', 'a', 'img'],
    allowedAttributes: {
      '*': ['class', 'style'],
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
      li: ['data-list'],
    },
    allowedClasses: {
      '*': ['ql-align-center', 'ql-align-right', 'ql-align-justify', 'ql-direction-rtl',
        'ql-font-serif', 'ql-font-monospace', 'ql-size-small', 'ql-size-large', 'ql-size-huge',
        /^ql-indent-[1-8]$/],
    },
    allowedStyles: {
      '*': {
        color: [color],
        'background-color': [color],
        'text-align': [/^(left|center|right|justify)$/],
      },
    },
    allowedSchemes: ['https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['https'] },
    allowProtocolRelative: false,
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }),
    },
    exclusiveFilter: (frame) => frame.tag === 'img' &&
      (!/^https:\/\//i.test(frame.attribs.src ?? '')),
  })
}
