/-
What this computer writes down about who has a file, and when
(packages/core/src/sync.js, `_writeState` and `_writeStateLater`).

A file's state says whether there's something in it nobody else has
(`unsent`), and how much of it others are known to have (`acked`). Both change
many times a second while somebody types, and once for each of thousands of
files when a folder arrives. Writing each time is most of the work of
syncing.

So only an edit is written at once, and only if the disk doesn't already say
there's something unsent. That others have it is written later, once for all
that came meanwhile.

Proved: whenever the power goes, what's on the disk never says a file is
further along than it is (`never_ahead`): if it says everything was sent,
everything was, and nobody is thought to have more than they do. And however
much is typed and answered between two of the later writes, that's one write
at most (`one_write`).
-/

namespace Commonplace.Later

structure State where
  unsent : Bool
  acked : Nat
deriving DecidableEq

structure Computer where
  now : State
  disk : State
  writes : Nat

inductive Event where
  /-- Something typed. -/
  | edit
  /-- Word that someone has the file up to `n`; `all`: that's all of it. -/
  | ack (n : Nat) (all : Bool)
  /-- The later write. -/
  | later

def step (c : Computer) : Event → Computer
  | .edit =>
    let now := { c.now with unsent := true }
    if c.disk.unsent = true then { c with now := now } else ⟨now, now, c.writes + 1⟩
  | .ack n all => { c with now := ⟨c.now.unsent && !all, max c.now.acked n⟩ }
  | .later => ⟨c.now, c.now, c.writes + 1⟩

def run (c : Computer) (es : List Event) : Computer := es.foldl step c

/-- The disk claims no more than what's so. -/
def Modest (c : Computer) : Prop :=
  (c.disk.unsent = false → c.now.unsent = false) ∧ c.disk.acked ≤ c.now.acked

theorem step_modest {c : Computer} (h : Modest c) (e : Event) : Modest (step c e) := by
  obtain ⟨h1, h2⟩ := h
  cases e with
  | edit =>
    by_cases d : c.disk.unsent = true
    · simp [step, d, Modest, h2]
    · simp [step, d, Modest]
  | ack n all =>
    refine ⟨fun d => ?_, ?_⟩
    · simp [step] at d ⊢
      simp [h1 d]
    · simp only [step]
      exact Nat.le_trans h2 (Nat.le_max_left _ _)
  | later => simp [step, Modest]

theorem never_ahead {c : Computer} (h : Modest c) (es : List Event) : Modest (run c es) := by
  induction es generalizing c with
  | nil => exact h
  | cons e es ih => exact ih (step_modest h e)

/-- Once the disk says something's unsent, nothing's written until the later write. -/
theorem quiet {es : List Event} (no : Event.later ∉ es) {c : Computer} (d : c.disk.unsent = true) :
    (run c es).writes = c.writes := by
  induction es generalizing c with
  | nil => rfl
  | cons e es ih =>
    have no' : Event.later ∉ es := fun m => no (List.mem_cons_of_mem _ m)
    cases e with
    | later => exact absurd (List.mem_cons_self ..) no
    | edit =>
      have s : step c .edit = { c with now := { c.now with unsent := true } } := by simp [step, d]
      show (run (step c .edit) es).writes = c.writes
      rw [s]; exact ih no' d
    | ack n all =>
      show (run (step c (.ack n all)) es).writes = c.writes
      exact ih no' d

theorem one_write {es : List Event} (no : Event.later ∉ es) (c : Computer) :
    (run c es).writes ≤ c.writes + 1 := by
  induction es generalizing c with
  | nil => exact Nat.le_succ _
  | cons e es ih =>
    have no' : Event.later ∉ es := fun m => no (List.mem_cons_of_mem _ m)
    by_cases d : c.disk.unsent = true
    · rw [quiet no d]; exact Nat.le_succ _
    · cases e with
      | later => exact absurd (List.mem_cons_self ..) no
      | ack n all =>
        show (run (step c (.ack n all)) es).writes ≤ c.writes + 1
        exact ih no' (step c (.ack n all))
      | edit =>
        have s : step c .edit = ⟨{ c.now with unsent := true }, { c.now with unsent := true }, c.writes + 1⟩ := by simp [step, d]
        show (run (step c .edit) es).writes ≤ c.writes + 1
        rw [s, quiet no' rfl]
        exact Nat.le_refl _

end Commonplace.Later
