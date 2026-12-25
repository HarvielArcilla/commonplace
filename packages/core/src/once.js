// Something worked out once for all that one change does: where the end of a
// list is, say, when thousands of things are added to it. (Asking a Y.Map its
// size, or for the largest of something in it, reads all of it: done for each
// of many, that's the square of how many there are.)
//
// The first time, make() finds it; after that whoever changes it keeps it
// true. change: what ydoc.transact hands on; key: a name for it.

export function onceIn (change, key, make) {
  if (!change.meta.has(key)) change.meta.set(key, make())
  return change.meta.get(key)
}
export const forgetIn = (change, key) => change.meta.delete(key)
