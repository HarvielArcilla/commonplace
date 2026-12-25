/-
A clip in a song, cut in two (`splitClip` in packages/music/src/model.js).

A clip starts somewhere, lasts a while, and plays its notes from a place in
them, round and round if it repeats. Cutting it makes a second one that starts
at the cut and goes on from where the first had got to.

Proved: what's played is what was played before, whether it repeats
(`cut_repeating`) or not (`cut_once`), wherever it's cut.
-/

namespace Commonplace

structure Clip where
  start : Nat
  length : Nat
  from_ : Nat -- where in its notes it starts
  every : Nat -- how long its notes are before they come again

/-- Whether something starts at a moment, `note` being the places in a clip's
notes where one starts. -/
def plays (note : Nat → Prop) (c : Clip) (t : Nat) : Prop :=
  c.start ≤ t ∧ t < c.start + c.length ∧ note ((t - c.start + c.from_) % c.every)

def once (note : Nat → Prop) (c : Clip) (t : Nat) : Prop :=
  c.start ≤ t ∧ t < c.start + c.length ∧ note (t - c.start + c.from_)

def before (c : Clip) (into : Nat) : Clip := { c with length := into }
def after (c : Clip) (into : Nat) : Clip :=
  { c with start := c.start + into, length := c.length - into, from_ := (c.from_ + into) % c.every }
def afterOnce (c : Clip) (into : Nat) : Clip :=
  { c with start := c.start + into, length := c.length - into, from_ := c.from_ + into }

theorem cut_repeating (note : Nat → Prop) (c : Clip) (into : Nat) (inside : into ≤ c.length) (t : Nat) :
    plays note c t ↔ plays note (before c into) t ∨ plays note (after c into) t := by
  have place : c.start + into ≤ t →
      (t - (c.start + into) + (c.from_ + into) % c.every) % c.every = (t - c.start + c.from_) % c.every := by
    intro h
    rw [Nat.add_mod_mod]
    congr 1
    omega
  unfold plays before after
  simp only
  constructor
  · rintro ⟨a, b, n⟩
    by_cases h : t < c.start + into
    · exact Or.inl ⟨a, h, n⟩
    · have h' : c.start + into ≤ t := Nat.le_of_not_lt h
      exact Or.inr ⟨h', by omega, by rw [place h']; exact n⟩
  · rintro (⟨a, b, n⟩ | ⟨a, b, n⟩)
    · exact ⟨a, by omega, n⟩
    · exact ⟨by omega, by omega, by rw [← place a]; exact n⟩

theorem cut_once (note : Nat → Prop) (c : Clip) (into : Nat) (inside : into ≤ c.length) (t : Nat) :
    once note c t ↔ once note (before c into) t ∨ once note (afterOnce c into) t := by
  have place : c.start + into ≤ t → t - (c.start + into) + (c.from_ + into) = t - c.start + c.from_ := by omega
  unfold once before afterOnce
  simp only
  constructor
  · rintro ⟨a, b, n⟩
    by_cases h : t < c.start + into
    · exact Or.inl ⟨a, h, n⟩
    · have h' : c.start + into ≤ t := Nat.le_of_not_lt h
      exact Or.inr ⟨h', by omega, by rw [place h']; exact n⟩
  · rintro (⟨a, b, n⟩ | ⟨a, b, n⟩)
    · exact ⟨a, by omega, n⟩
    · exact ⟨by omega, by omega, by rw [← place a]; exact n⟩

end Commonplace
