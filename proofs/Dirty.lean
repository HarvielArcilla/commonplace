/-
Telling the window about a drive's files again after a change, without
describing all of them again (packages/drive/src/index.js, `listAgain`).

What's said of a file is worked out from the drive as it is. Changes mark the
files they may show in; the others are said again as they were. Proved: this
comes to the same as describing every file afresh (`again_afresh`), when every
file that would now be described differently is marked; that holds when a file
is marked whenever any part of the drive that its description reads has
changed (`marked_by_reads`); and marks from several changes, one after
another, can be put together and used once (`marks_add_up`).
-/

namespace Commonplace.Dirty

variable {F W D : Type}

def afresh (describe : W → F → D) (w : W) (files : List F) : List D := files.map (describe w)

/-- What's kept is what each was described as in some earlier drive `w`. -/
def Kept (describe : W → F → D) (w : W) (kept : F → Option D) : Prop :=
  ∀ f d, kept f = some d → d = describe w f

/-- Everything that differs is marked. -/
def Marks (describe : W → F → D) (before after : W) (marked : F → Bool) : Prop :=
  ∀ f, marked f = false → describe after f = describe before f

def again (describe : W → F → D) (kept : F → Option D) (marked : F → Bool) (now : W) (files : List F) : List D :=
  files.map fun f => if marked f = true then describe now f else (kept f).getD (describe now f)

theorem again_afresh {describe : W → F → D} {before now : W} {kept : F → Option D} {marked : F → Bool}
    (k : Kept describe before kept) (m : Marks describe before now marked) (files : List F) :
    again describe kept marked now files = afresh describe now files := by
  unfold again afresh
  apply List.map_congr_left
  intro f _
  cases hm : marked f with
  | true => simp
  | false =>
    simp only [Bool.false_eq_true, if_false]
    cases hk : kept f with
    | none => rfl
    | some d =>
      simp only [Option.getD_some]
      rw [k f d hk, m f hm]

theorem marks_add_up {describe : W → F → D} {a b c : W} {m n : F → Bool}
    (h : Marks describe a b m) (g : Marks describe b c n) : Marks describe a c (fun f => m f || n f) := by
  intro f e
  have e' : m f = false ∧ n f = false := by
    cases hm : m f <;> cases hn : n f <;> simp_all
  rw [g f e'.2, h f e'.1]

-- A drive as its parts, and descriptions that read some of them ---------------

variable {P X : Type}

/-- A description depends on nothing but the parts it's said to read. -/
def Reads (describe : (P → X) → F → D) (reads : F → P → Prop) : Prop :=
  ∀ (a b : P → X) (f : F), (∀ p, reads f p → a p = b p) → describe a f = describe b f

theorem marked_by_reads {describe : (P → X) → F → D} {reads : F → P → Prop} (r : Reads describe reads)
    {before after : P → X} {marked : F → Bool}
    (h : ∀ f p, reads f p → after p ≠ before p → marked f = true) : Marks describe before after marked := by
  intro f e
  apply r
  intro p hp
  by_cases same : after p = before p
  · exact same
  · have := h f p hp same
    rw [e] at this
    exact absurd this (by simp)

end Commonplace.Dirty
