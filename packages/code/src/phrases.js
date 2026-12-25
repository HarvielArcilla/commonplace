// What CodeMirror says itself, in the reader's language.

import { $t } from '@commonplace/words'
import { EditorState } from '@codemirror/state'

export const phrases = EditorState.phrases.of({
  Find: $t('Find'),
  Replace: $t('Replace'),
  next: $t('next'),
  previous: $t('previous'),
  all: $t('all'),
  'match case': $t('match case'),
  'by word': $t('by word'),
  regexp: $t('regular expression'),
  replace: $t('replace'),
  'replace all': $t('replace all'),
  close: $t('close'),
  'current match': $t('current match'),
  'on line': $t('on line'),
  'replaced $ matches': $t('replaced $ matches'),
  'replaced match on line $': $t('replaced match on line $'),
  'Go to line': $t('Go to line'),
  go: $t('go'),
  'Fold line': $t('Fold line'),
  'Unfold line': $t('Unfold line'),
  'Folded lines': $t('Folded lines'),
  'Unfolded lines': $t('Unfolded lines'),
  to: $t('to'),
  'folded code': $t('folded code'),
  unfold: $t('unfold'),
  Completions: $t('Completions'),
  'Control character': $t('Control character'),
  'Selection deleted': $t('Selection deleted')
})
