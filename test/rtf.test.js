import test from 'node:test'
import assert from 'node:assert/strict'
import { importRtf } from '@commonplace/docs/convert'

test('RTF comes in as paragraphs, headings and marks', () => {
  const rtf = String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Times;}}{\colortbl;\red0\green0\blue0;}
{\*\generator WordPad;}\f0\fs48\b Garden plan\b0\fs24\par
Compost on \b Saturday\b0 , \i not\i0  Sunday. Caf\'e9 \u8220?quotes\u8221?\par
{\pict\pngblip 89504e47}\ul Under\ulnone  and \strike gone\strike0\par
}`
  const { html, warnings } = importRtf(rtf)
  assert.equal(html, '<h1>Garden plan</h1><p>Compost on <strong>Saturday</strong>, <em>not</em> Sunday. Café “quotes”</p><p><u>Under</u> and <s>gone</s></p>')
  assert.equal(warnings, 1, 'the picture was left out')
  assert.throws(() => importRtf('hello'), /isn’t an RTF/)
})
