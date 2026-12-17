import { marked } from 'marked'

marked.setOptions({ breaks: true })

export const md = (s?: string) => (s ? (marked.parse(s, { async: false }) as string) : '')
export const mdInline = (s?: string) => (s ? (marked.parseInline(s, { async: false }) as string) : '')
