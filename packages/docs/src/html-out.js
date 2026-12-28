// What a document says, as HTML: as the editor would write it, without
// opening one. (Needs a window's `document`.)

import { DOMSerializer } from '@tiptap/pm/model'
import { yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import { CONTENT_FIELD } from './index.js'
import { schemaOf } from './schema.js'

export function htmlOf (ydoc) {
  const schema = schemaOf()
  const box = document.createElement('div')
  box.append(DOMSerializer.fromSchema(schema).serializeFragment(yXmlFragmentToProseMirrorRootNode(ydoc.getXmlFragment(CONTENT_FIELD), schema).content))
  return box.innerHTML
}
