/-
A model built in steps, doing again only what changed
(packages/solids/src/build.js).

Each step makes something from its own settings and from what the steps before
it made. Making things takes long, so what a step made is kept in a table
under a key that says everything the step read. Proved: whatever's in the
table from before, as long as it was put there this way, building with it
gives exactly what doing every step would (`build_plain`), and leaves it fit
for next time; and forgetting any part of it is always safe (`forget_sound`),
so the table can be kept as small as you like. The one thing that has to hold
is that a key leaves out nothing its step reads (`Covers`).
-/

namespace Commonplace.Steps

variable {S K V : Type} [DecidableEq K]

/-- Every step done, one after another. `made`: what those before made. -/
def plain (make : S → List V → V) : List S → List V → List V
  | [], made => made
  | s :: ss, made => plain make ss (made ++ [make s made])

/-- Two steps with the same key make the same. -/
def Covers (key : S → List V → K) (make : S → List V → V) : Prop :=
  ∀ s m s' m', key s m = key s' m' → make s m = make s' m'

abbrev Table (K V : Type) := K → Option V

/-- Only what a step made is kept, under that step's key. -/
def Sound (key : S → List V → K) (make : S → List V → V) (t : Table K V) : Prop :=
  ∀ s m v, t (key s m) = some v → v = make s m

def keep (t : Table K V) (k : K) (v : V) : Table K V := fun j => if j = k then some v else t j

def build (key : S → List V → K) (make : S → List V → V) : List S → List V → Table K V → List V × Table K V
  | [], made, t => (made, t)
  | s :: ss, made, t =>
    match t (key s made) with
    | some v => build key make ss (made ++ [v]) t
    | none => build key make ss (made ++ [make s made]) (keep t (key s made) (make s made))

omit [DecidableEq K] in
theorem empty_sound (key : S → List V → K) (make : S → List V → V) : Sound key make (fun _ => none) := by
  intro s m v h
  simp at h

theorem keep_sound {key : S → List V → K} {make : S → List V → V} (c : Covers key make) {t : Table K V}
    (ht : Sound key make t) (s : S) (m : List V) : Sound key make (keep t (key s m) (make s m)) := by
  intro s' m' v h
  unfold keep at h
  by_cases e : key s' m' = key s m
  · rw [if_pos e] at h
    injection h with h
    rw [← h]
    exact (c s' m' s m e).symm
  · rw [if_neg e] at h
    exact ht s' m' v h

omit [DecidableEq K] in
theorem forget_sound {key : S → List V → K} {make : S → List V → V} {t less : Table K V}
    (ht : Sound key make t) (h : ∀ k v, less k = some v → t k = some v) : Sound key make less :=
  fun s m v e => ht s m v (h _ _ e)

theorem build_plain {key : S → List V → K} {make : S → List V → V} (c : Covers key make) :
    ∀ (ss : List S) (made : List V) (t : Table K V), Sound key make t →
      (build key make ss made t).1 = plain make ss made ∧ Sound key make (build key make ss made t).2
  | [], _, _, ht => ⟨rfl, ht⟩
  | s :: ss, made, t, ht => by
    unfold build plain
    cases e : t (key s made) with
    | some v =>
      have hv := ht s made v e
      simp only []
      rw [hv]
      exact build_plain c ss _ t ht
    | none =>
      simp only []
      exact build_plain c ss _ _ (keep_sound c ht s made)

end Commonplace.Steps
