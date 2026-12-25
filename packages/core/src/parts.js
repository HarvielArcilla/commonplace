// Large classes are written as parts, each in its own file: a part is a
// class whose methods are copied onto the target. A method defined twice is
// a mistake, so it throws.
import { $t } from '@commonplace/words'

export function mixParts (Target, parts) {
  for (const part of parts) {
    for (const name of Object.getOwnPropertyNames(part.prototype)) {
      if (name === 'constructor') continue
      if (name in Target.prototype) throw new Error($t('{name}.{name2} is defined twice', { name: Target.name, name2: name }))
      Object.defineProperty(Target.prototype, name, Object.getOwnPropertyDescriptor(part.prototype, name))
    }
  }
}
