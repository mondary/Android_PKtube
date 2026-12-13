import { describe, expect, test } from 'bun:test'
import { parseReleaseFeed } from './changelog'

const entry = (tag: string, content: string) => `<entry>
  <id>tag:github.com,2008:Repository/1/${tag}</id>
  <updated>2026-12-13T21:26:19Z</updated>
  <link rel="alternate" type="text/html" href="https://github.com/mondary/Android_PKtube/releases/tag/${tag}"/>
  <title>${tag}</title>
  <content type="html">${content}</content>
</entry>`

describe('parseReleaseFeed', () => {
  test('reads bullets as release notes', () => {
    const xml = `<feed>${entry('v2026.12.155', '&lt;ul&gt;\n&lt;li&gt;PapaduStream joins the home.&lt;/li&gt;\n&lt;/ul&gt;')}</feed>`

    expect(parseReleaseFeed(xml)[0].items).toEqual(['PapaduStream joins the home.'])
  })

  test('still shows a release written as a plain paragraph', () => {
    const xml = `<feed>${entry('v2026.12.156', '&lt;p&gt;Playing tabs are now marked.&lt;/p&gt;')}</feed>`

    expect(parseReleaseFeed(xml)[0].items).toEqual(['Playing tabs are now marked.'])
  })

  test('splits several paragraphs and line breaks, dropping empty ones', () => {
    const xml = `<feed>${entry(
      'v2026.12.158',
      '&lt;p&gt;First note.&lt;/p&gt;&lt;p&gt;&lt;/p&gt;Second note.&lt;br&gt;Third note.',
    )}</feed>`

    expect(parseReleaseFeed(xml)[0].items).toEqual(['First note.', 'Second note.', 'Third note.'])
  })

  test('keeps the release even when its body is empty', () => {
    const xml = `<feed>${entry('v2026.12.1', '')}</feed>`

    expect(parseReleaseFeed(xml)[0]).toMatchObject({ tag: 'v2026.12.1', items: [] })
  })
})
