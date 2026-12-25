// The order of things with ids (slides, sheets, lists, questions): a Y.Array
// of the ids. A Y.Array can't move something, only take it out and put it in
// again, so two people moving the same thing at once leave it in there twice.
// The first counts, everywhere, and the next move or removal clears the rest.
// (Things kept as fields have a number for their place instead: fields.js.)

export const idsIn = (order) => [...new Set(order.toArray())]

export function takeOut (order, id) {
  for (let i = order.length - 1; i >= 0; i--) if (order.get(i) === id) order.delete(i, 1)
}

// Puts something at a place in the order as it's shown without it.
export function placeAt (order, id, to) {
  const change = () => {
    takeOut(order, id)
    const before = idsIn(order)[Math.max(0, to)]
    order.insert(before === undefined ? order.length : order.toArray().indexOf(before), [id])
  }
  order.doc ? order.doc.transact(change) : change()
}
