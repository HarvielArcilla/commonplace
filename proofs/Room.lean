/-
Keeping under a storage limit without losing anything
(packages/drive/src/room.js).

A file's contents are pieces. This computer has some, and an always-on
computer that keeps the file has some. A piece at a time goes to it, the line
can go dead between any two, and the file can be changed at any moment. This
computer moves its copy off only after the always-on computer has said, just
then, that it has every piece of the file as it is now.

Proved, whatever happens in whatever order:

* `never_lost`: every piece of the file as it is now is on one of the two.
* `comes_back`: so opening it brings back all of it.
* `within`: what's taken in is taken in only if it fits, so what's kept never
  goes over the limit, and making room never takes it over either.
* `cannot_skip`: without an always-on computer that has a piece, a file with
  that piece never moves by itself.
-/

namespace Commonplace.Room

/-- The file as it is now needs the pieces `now`. -/
structure File where
  now : List Nat
  here : Nat → Bool
  there : Nat → Bool

/-- Whether the always-on computer has all of it, as it is now. -/
def hasAll (f : File) : Bool := f.now.all f.there

inductive Step : File → File → Prop
  /-- Changed here (a new version): all its pieces are here to begin with. -/
  | change (f : File) (next : List Nat) :
      Step f { now := next, here := fun p => next.contains p || f.here p, there := f.there }
  /-- One piece that's here gets there. The line may go dead after it. -/
  | send (f : File) (p : Nat) : f.here p = true →
      Step f { f with there := fun q => q == p || f.there q }
  /-- One piece comes back. -/
  | fetch (f : File) (p : Nat) : f.there p = true →
      Step f { f with here := fun q => q == p || f.here q }
  /-- The copy here goes: all at once or, if the app is closed in the middle,
  only the pieces `gone`. Only when the other has everything. -/
  | moveOff (f : File) (gone : Nat → Bool) : hasAll f = true →
      Step f { f with here := fun p => f.here p && !gone p }
  /-- Kept there no longer: only once everything is back here. -/
  | stopKeeping (f : File) : (∀ p ∈ f.now, f.here p = true) →
      Step f { f with there := fun _ => false }

inductive Reach : File → Prop
  | start (now : List Nat) (there : Nat → Bool) : Reach { now, here := fun p => now.contains p, there }
  | step {f g : File} : Reach f → Step f g → Reach g

def Safe (f : File) : Prop := ∀ p ∈ f.now, f.here p = true ∨ f.there p = true

theorem never_lost {f : File} (r : Reach f) : Safe f := by
  induction r with
  | start now there =>
    intro p hp
    exact .inl (List.contains_iff_mem.mpr hp)
  | step _ s ih =>
    cases s with
    | change next =>
      intro p hp
      left
      show (next.contains p || _) = true
      rw [List.contains_iff_mem.mpr hp]
      rfl
    | send q _ =>
      intro p hp
      rcases ih p hp with h | h
      · exact .inl h
      · right
        show (p == q || _) = true
        rw [h, Bool.or_true]
    | fetch q _ =>
      intro p hp
      rcases ih p hp with h | h
      · left
        show (p == q || _) = true
        rw [h, Bool.or_true]
      · exact .inr h
    | moveOff gone all =>
      intro p hp
      exact .inr (List.all_eq_true.mp all p hp)
    | stopKeeping back =>
      intro p hp
      exact .inl (back p hp)

/-- Every piece that isn't here can be fetched. -/
theorem comes_back {f : File} (r : Reach f) {p : Nat} (hp : p ∈ f.now) (h : f.here p = false) :
    f.there p = true := by
  rcases never_lost r p hp with h' | h'
  · rw [h] at h'
    exact absurd h' (by decide)
  · exact h'

theorem cannot_skip {f : File} {p : Nat} (hp : p ∈ f.now) (h : f.there p = false) :
    hasAll f = false := by
  cases hall : hasAll f with
  | false => rfl
  | true =>
    have := List.all_eq_true.mp hall p hp
    rw [h] at this
    exact absurd this (by decide)

/-! ### The limit -/

/-- What's kept, in bytes. Something is taken in if it fits, after making
room if need be, and otherwise waits. -/
inductive Kept (limit : Nat) : Nat → Prop
  | none : Kept limit 0
  | takeIn {used : Nat} (bytes : Nat) : Kept limit used → used + bytes ≤ limit → Kept limit (used + bytes)
  | makeRoom {used : Nat} (freed : Nat) : Kept limit used → Kept limit (used - freed)

theorem within {limit used : Nat} (k : Kept limit used) : used ≤ limit := by
  induction k with
  | none => omega
  | takeIn _ _ h _ => exact h
  | makeRoom _ _ ih => omega

end Commonplace.Room
