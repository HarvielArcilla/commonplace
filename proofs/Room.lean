/-
Keeping under a storage limit without losing anything
(packages/drive/src/room.js), with an always-on computer or a home server
(packages/drive/src/parts/home.js) that has the rest.

A file's contents are pieces. This computer has some, and an always-on
computer that keeps the file has some. A piece at a time goes to it, the line
can go dead between any two, and the file can be changed at any moment. This
computer moves its copy off only after the always-on computer has said, just
then, that it has every piece of the file as it is now. It says so after
reading each from its disk (parts/whether.js), so `there` is what can be read
there, not what's written down as being there.

Proved, whatever happens in whatever order:

* `never_lost`: every piece of the file as it is now is on one of the two.
* `comes_back`: so opening it brings back all of it.
* `shared_never_lost`: the same with any number of people counting on one
  computer, as in an organization. Each may move off what's there, and it can
  stop keeping the file only once whoever stops it has all of it. (That
  person has to have heard of the newest version: the app says so when the
  computer is out of reach.)
* `shared_never_lost` also covers a home server: my own computers count on it
  and let go of what it has (`letGo`), a piece on its disk can go bad while
  another computer still has it (`spoil`), it can stop being the home server,
  which deletes nothing (`stepDown`), and another can take its place
  (`stepUp`), all at any time.
* `list_isnt_enough`: had it answered from a list instead, a file could be
  lost.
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

/-! ### Many people, one always-on computer -/

/-- `here c p`: computer `c` has piece `p`. -/
structure Shared where
  now : List Nat
  here : Nat → Nat → Bool
  there : Nat → Bool

inductive Move : Shared → Shared → Prop
  /-- Changed on one of them. -/
  | change (f : Shared) (c : Nat) (next : List Nat) :
      Move f { now := next, here := fun d p => (d == c && next.contains p) || f.here d p, there := f.there }
  /-- One of them sends a piece there. -/
  | send (f : Shared) (c p : Nat) : f.here c p = true →
      Move f { f with there := fun q => q == p || f.there q }
  /-- One gets a piece, from there or from another. -/
  | fetch (f : Shared) (c p : Nat) :
      Move f { f with here := fun d q => (d == c && q == p && (f.there p || f.here d q)) || f.here d q }
  /-- One lets go of pieces, each of which it was told is there. -/
  | letGo (f : Shared) (c : Nat) (gone : Nat → Bool) : (∀ p, gone p = true → f.there p = true) →
      Move f { f with here := fun d p => f.here d p && !(d == c && gone p) }
  /-- Kept there no longer: once it's all with whoever says so. -/
  | stopKeeping (f : Shared) (a : Nat) : (∀ p ∈ f.now, f.here a p = true) →
      Move f { f with there := fun _ => false }

  /-- A piece there goes bad (its disk), while one of them still has it. -/
  | spoil (f : Shared) (p : Nat) : (∃ c, f.here c p = true) →
      Move f { f with there := fun q => !(q == p) && f.there q }
  /-- Computer `c` was the home server, and is one like the others again: it
  goes on having what it had, and nobody counts on it any more. -/
  | stepDown (f : Shared) (c : Nat) :
      Move f { f with here := fun d p => (d == c && f.there p) || f.here d p, there := fun _ => false }
  /-- Computer `c` becomes the home server (as well): what it has counts as
  there, and it lets go of nothing. -/
  | stepUp (f : Shared) (c : Nat) :
      Move f { f with here := fun d p => !(d == c) && f.here d p, there := fun p => f.here c p || f.there p }

def SharedSafe (f : Shared) : Prop := ∀ p ∈ f.now, (∃ c, f.here c p = true) ∨ f.there p = true

theorem shared_step {f g : Shared} (safe : SharedSafe f) (m : Move f g) : SharedSafe g := by
  cases m with
  | change c next =>
    intro p hp
    left
    refine ⟨c, ?_⟩
    show ((c == c && next.contains p) || _) = true
    rw [List.contains_iff_mem.mpr hp]
    simp
  | send c q _ =>
    intro p hp
    rcases safe p hp with h | h
    · exact .inl h
    · right
      show (p == q || _) = true
      rw [h, Bool.or_true]
  | fetch c q =>
    intro p hp
    rcases safe p hp with ⟨d, h⟩ | h
    · left
      refine ⟨d, ?_⟩
      show (_ || f.here d p) = true
      rw [h, Bool.or_true]
    · exact .inr h
  | letGo c gone told =>
    intro p hp
    rcases safe p hp with ⟨d, h⟩ | h
    · cases hg : gone p with
      | true => exact .inr (told p hg)
      | false =>
        left
        refine ⟨d, ?_⟩
        show (f.here d p && !(d == c && gone p)) = true
        rw [h, hg, Bool.and_false]
        rfl
    · exact .inr h
  | stopKeeping a all =>
    intro p hp
    exact .inl ⟨a, all p hp⟩
  | spoil q still =>
    intro p hp
    by_cases hq : p = q
    · subst hq
      exact .inl still
    · rcases safe p hp with h | h
      · exact .inl h
      · right
        show (!(p == q) && f.there p) = true
        simp [hq, h]
  | stepDown c =>
    intro p hp
    left
    rcases safe p hp with ⟨d, h⟩ | h
    · refine ⟨d, ?_⟩
      show (_ || f.here d p) = true
      rw [h, Bool.or_true]
    · refine ⟨c, ?_⟩
      show ((c == c && f.there p) || f.here c p) = true
      simp [h]
  | stepUp c =>
    intro p hp
    rcases safe p hp with ⟨d, h⟩ | h
    · by_cases hd : d = c
      · subst hd
        right
        show (f.here d p || f.there p) = true
        rw [h, Bool.true_or]
      · left
        refine ⟨d, ?_⟩
        show (!(d == c) && f.here d p) = true
        simp [hd, h]
    · right
      show (f.here c p || f.there p) = true
      rw [h, Bool.or_true]

inductive SharedReach : Shared → Prop
  | start (now : List Nat) (c : Nat) (there : Nat → Bool) :
      SharedReach { now, here := fun d p => d == c && now.contains p, there }
  | step {f g : Shared} : SharedReach f → Move f g → SharedReach g

theorem shared_never_lost {f : Shared} (r : SharedReach f) : SharedSafe f := by
  induction r with
  | start now c there =>
    intro p hp
    left
    refine ⟨c, ?_⟩
    show (c == c && now.contains p) = true
    rw [List.contains_iff_mem.mpr hp]
    simp
  | step _ m ih => exact shared_step ih m

/-- Letting go because of what's on a list, not what can be read: with a piece
there gone bad, the list still says yes and the file is lost. -/
theorem list_isnt_enough :
    ∃ (f : Shared) (listed : Nat → Bool), SharedSafe f ∧ (∀ p ∈ f.now, listed p = true) ∧
      ¬ SharedSafe { f with here := fun d p => f.here d p && !listed p } := by
  refine ⟨{ now := [0], here := fun _ _ => true, there := fun _ => false }, fun _ => true, ?_, ?_, ?_⟩
  · intro p _
    exact .inl ⟨0, rfl⟩
  · intro p _
    rfl
  · intro bad
    rcases bad 0 (by simp) with ⟨_, h⟩ | h
    · exact absurd h (by simp)
    · exact absurd h (by simp)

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
