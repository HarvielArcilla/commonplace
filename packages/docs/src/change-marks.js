// Marks beside the paragraphs that changed, by their place in the document.
// Only here on this screen: nothing in the document says so.

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const key = new PluginKey('changeMarks')

export const ChangeMarks = Extension.create({
  name: 'changeMarks',
  addProseMirrorPlugins () {
    return [new Plugin({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply (tr, set) {
          const places = tr.getMeta(key)
          if (!places) return set.map(tr.mapping, tr.doc)
          const marks = []
          tr.doc.forEach((node, pos, i) => { if (places.has(i)) marks.push(Decoration.node(pos, pos + node.nodeSize, { class: `cp-since cp-since-${places.get(i)}` })) })
          return DecorationSet.create(tr.doc, marks)
        }
      },
      props: { decorations: (state) => key.getState(state) }
    })]
  }
})

// places: Map of index -> 'added' | 'changed'; an empty one takes them away.
export const markChanges = (editor, places) => editor.view.dispatch(editor.state.tr.setMeta(key, places))
