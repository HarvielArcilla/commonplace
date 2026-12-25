/-
Several changes sent as one, without what they themselves replaced
(packages/core/src/batch.js).

A document is what's been made in it, each with a place and what it says, in
the order everybody has them in, and which of those have been taken out.
Changing a value makes a new one and takes the old one out. While a slider is
dragged that happens a hundred times a second, and nearly all of it is gone
again before anybody has seen it.

Proved: leaving out what the taken-out ones say changes nothing anybody can
see, now (`blank_same`) or after any later changes (`blank_later`); and
hearing of changes together is hearing of them one by one (`one_by_one`).
That where something goes never depends on what it says is how Yjs works,
and taken as given: it goes by who made it, and next to what.
-/

namespace Commonplace

structure Item (Id Name Value : Type) where
  id : Id
  name : Name
  says : Value

structure Doc (Id Name Value : Type) where
  items : List (Item Id Name Value)
  out : Id → Bool

variable {Id Name Value : Type} [DecidableEq Name]

/-- What's under a name: all that's there and hasn't been taken out. (In a Map
the last of them counts; in a Text or an Array, each.) -/
def look (d : Doc Id Name Value) (n : Name) : List Value :=
  (d.items.filter fun i => decide (i.name = n) && !d.out i.id).map Item.says

/-- What's been taken out no longer says anything. -/
def blank (nothing : Value) (gone : Id → Bool) (items : List (Item Id Name Value)) : List (Item Id Name Value) :=
  items.map fun i => if gone i.id then { i with says := nothing } else i

/-- Later changes: more is made, and more is taken out. -/
def add (d e : Doc Id Name Value) : Doc Id Name Value where
  items := d.items ++ e.items
  out := fun i => d.out i || e.out i

theorem look_blank (nothing : Value) (gone out : Id → Bool) (n : Name)
    (more : ∀ i, gone i = true → out i = true) : ∀ items : List (Item Id Name Value),
    ((blank nothing gone items).filter fun i => decide (i.name = n) && !out i.id).map Item.says =
      (items.filter fun i => decide (i.name = n) && !out i.id).map Item.says
  | [] => rfl
  | i :: rest => by
    have ih := look_blank nothing gone out n more rest
    unfold blank at ih ⊢
    simp only [List.map_cons]
    cases h : gone i.id
    · simp only [Bool.false_eq_true, if_false, List.filter_cons]
      cases k : (decide (i.name = n) && !out i.id)
      · simpa using ih
      · simpa using ih
    · have o := more _ h
      simp only [if_true, List.filter_cons, o, Bool.not_true, Bool.and_false, Bool.false_eq_true, if_false]
      exact ih

/-- **What's blanked can't be missed.** -/
theorem blank_same (nothing : Value) (d : Doc Id Name Value) (n : Name) :
    look { d with items := blank nothing d.out d.items } n = look d n :=
  look_blank nothing d.out d.out n (fun _ h => h) d.items

/-- **Nor later**, whatever anybody does next: what's been taken out never comes
back. -/
theorem blank_later (nothing : Value) (d e : Doc Id Name Value) (n : Name) :
    look (add { d with items := blank nothing d.out d.items } e) n = look (add d e) n := by
  have h := look_blank nothing d.out (fun i => d.out i || e.out i) n (fun i hi => by simp [hi]) d.items
  unfold look add
  simp only [List.filter_append, List.map_append]
  rw [h]

omit [DecidableEq Name] in
/-- **Together is one by one.** -/
theorem one_by_one (d a b : Doc Id Name Value) : add (add d a) b = add d (add a b) := by
  unfold add
  simp [List.append_assoc, Bool.or_assoc]

end Commonplace
