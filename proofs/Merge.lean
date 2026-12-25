/-
How copies of a file come together, whatever kind of file it is.

There is one system for every kind of file. A file is a few shared pieces
(docs/CRDTS.md), and each merges by one of the rules here. For a rule to be
any good it has to be a `Join`: it doesn't matter who hears from whom first,
nor how often. That's proved once (`same_end`), and then each rule only has
to be shown to be one:

  `keepNewest`   one value, the newest counting: a name in a Map, and what an
                 organization's admins decide (packages/drive/src/choices.js)
  `each`         many things by name, each on its own: a Map, and records
                 kept as fields (packages/core/src/fields.js)
  `union`        what's only ever added to: messages, answers, the
                 statements about someone's computers (core/src/devices.js)
  `both`         two pieces in one file

`Yjs` itself (that what it calls newer is one order everybody has) is taken
as given.
-/

namespace Commonplace

open Classical

structure Join (S : Type) where
  join : S → S → S
  comm : ∀ a b, join a b = join b a
  assoc : ∀ a b c, join (join a b) c = join a (join b c)
  idem : ∀ a, join a a = a

variable {S : Type}

/-- After hearing of each of `heard`, one after another. -/
def after (j : Join S) (mine : S) (heard : List S) : S := heard.foldl j.join mine

/-- `b` has everything in `a`. -/
def within (j : Join S) (a b : S) : Prop := j.join a b = b

theorem within_refl (j : Join S) (a : S) : within j a a := j.idem a

theorem within_trans (j : Join S) {a b c : S} (h : within j a b) (k : within j b c) : within j a c := by
  unfold within at *
  rw [← k, ← j.assoc, h]

theorem within_antisymm (j : Join S) {a b : S} (h : within j a b) (k : within j b a) : a = b := by
  unfold within at *
  rw [← h, j.comm, k]

theorem within_left (j : Join S) (a b : S) : within j a (j.join a b) := by
  unfold within
  rw [← j.assoc, j.idem]

theorem within_right (j : Join S) (a b : S) : within j b (j.join a b) := by
  rw [j.comm]
  exact within_left j b a

theorem within_join (j : Join S) {a b c : S} (h : within j a c) (k : within j b c) : within j (j.join a b) c := by
  unfold within at *
  rw [j.assoc, k, h]

/-- Nothing heard is lost, and nothing is there that nobody said. -/
theorem after_spec (j : Join S) : ∀ (heard : List S) (mine : S),
    (∀ s ∈ mine :: heard, within j s (after j mine heard)) ∧
    ∀ top, (∀ s ∈ mine :: heard, within j s top) → within j (after j mine heard) top
  | [], mine => by
    refine ⟨fun s hs => ?_, fun top h => h mine (List.mem_cons_self ..)⟩
    have : s = mine := by simpa using hs
    subst this
    exact within_refl j s
  | b :: rest, mine => by
    have ih := after_spec j rest (j.join mine b)
    have step : after j mine (b :: rest) = after j (j.join mine b) rest := rfl
    rw [step]
    have first := ih.1 (j.join mine b) (List.mem_cons_self ..)
    refine ⟨fun s hs => ?_, fun top h => ih.2 top fun s hs => ?_⟩
    · rcases List.mem_cons.1 hs with e | hs
      · subst e; exact within_trans j (within_left j s b) first
      · rcases List.mem_cons.1 hs with e | hs
        · subst e; exact within_trans j (within_right j mine s) first
        · exact ih.1 s (List.mem_cons_of_mem _ hs)
    · rcases List.mem_cons.1 hs with e | hs
      · subst e
        exact within_join j (h mine (List.mem_cons_self ..)) (h b (List.mem_cons_of_mem _ (List.mem_cons_self ..)))
      · exact h s (List.mem_cons_of_mem _ (List.mem_cons_of_mem _ hs))

/-- **Everybody ends with the same file.** Two computers that have heard of the
same changes, in whatever order and however often, have the same. -/
theorem same_end (j : Join S) (a b : S) (heardA heardB : List S)
    (same : ∀ s, s ∈ a :: heardA ↔ s ∈ b :: heardB) :
    after j a heardA = after j b heardB := by
  have ha := after_spec j heardA a
  have hb := after_spec j heardB b
  exact within_antisymm j
    (ha.2 _ fun s hs => hb.1 s ((same s).1 hs))
    (hb.2 _ fun s hs => ha.1 s ((same s).2 hs))

/-- **Hearing something again changes nothing**, so a lost connection or two
relays with the same are harmless. -/
theorem again (j : Join S) (mine news : S) : j.join (j.join mine news) news = j.join mine news := by
  rw [j.assoc, j.idem]

/-- **It's enough to send what's missing.** `rest` is any part of what you have
that, with what they have, makes up all of it. -/
theorem rest_is_enough (j : Join S) (mine theirs rest : S)
    (part : within j rest mine) (enough : within j mine (j.join theirs rest)) :
    j.join theirs rest = j.join theirs mine :=
  within_antisymm j
    (within_join j (within_left j theirs mine) (within_trans j part (within_right j theirs mine)))
    (within_join j (within_left j theirs rest) enough)

/-! ### The rules -/

/-- What makes one thing newer than another: an order in which any two
different things are one before the other. -/
structure Newer (W : Type) where
  le : W → W → Prop
  total : ∀ a b, le a b ∨ le b a
  antisymm : ∀ a b, le a b → le b a → a = b
  trans : ∀ a b c, le a b → le b c → le a c

noncomputable def keepNewest {W : Type} (n : Newer W) : Join W where
  join a b := if n.le a b then b else a
  comm a b := by
    by_cases h : n.le a b <;> by_cases k : n.le b a <;> simp [h, k]
    · exact n.antisymm b a k h
    · exact absurd ((n.total a b).resolve_left h) k
  assoc a b c := by
    by_cases h : n.le a b <;> by_cases k : n.le b c <;> by_cases l : n.le a c <;> simp [h, k, l]
    · exact absurd (n.trans a b c h k) l
    · exact n.antisymm c a (n.trans c b a ((n.total b c).resolve_left k) ((n.total a b).resolve_left h)) l
  idem a := by simp

noncomputable def each (K : Type) (j : Join S) : Join (K → S) where
  join a b := fun k => j.join (a k) (b k)
  comm a b := funext fun k => j.comm (a k) (b k)
  assoc a b c := funext fun k => j.assoc (a k) (b k) (c k)
  idem a := funext fun k => j.idem (a k)

def union (A : Type) : Join (A → Prop) where
  join a b := fun x => a x ∨ b x
  comm _ _ := funext fun _ => propext or_comm
  assoc _ _ _ := funext fun _ => propext or_assoc
  idem _ := funext fun _ => propext or_self_iff

def both {T : Type} (j : Join S) (k : Join T) : Join (S × T) where
  join a b := (j.join a.1 b.1, k.join a.2 b.2)
  comm _ _ := Prod.ext (j.comm _ _) (k.comm _ _)
  assoc _ _ _ := Prod.ext (j.assoc _ _ _) (k.assoc _ _ _)
  idem _ := Prod.ext (j.idem _) (k.idem _)

/-! ### Records kept as fields

A field is named by the record and which of its fields it is. -/

variable {Id Name Value : Type}

/-- **Two people changing different things both get them.** If you left a field
as it was, what I made of it stands. -/
theorem apart (j : Join S) (was mine yours : Id × Name → S) (f : Id × Name)
    (on : within j (was f) (mine f)) (left : yours f = was f) :
    ((each (Id × Name) j).join mine yours) f = mine f := by
  show j.join (mine f) (yours f) = mine f
  rw [left, j.comm]
  exact on

/-- **What somebody took out stays out**, though somebody else was changing it:
its mark is the one that took it out, whatever the other did to other fields. -/
theorem gone_stays (j : Join S) (there : S → Prop) (was mine yours : Id × Name → S) (r : Id) (mark : Name)
    (on : within j (was (r, mark)) (mine (r, mark))) (gone : ¬ there (mine (r, mark)))
    (left : yours (r, mark) = was (r, mark)) :
    ¬ there (((each (Id × Name) j).join mine yours) (r, mark)) := by
  rw [apart j was mine yours (r, mark) on left]
  exact gone

/-! ### Choices, by their times (packages/drive/src/choices.js) -/

/-- A choice: whether its time is still to come, its time, and who made it. -/
structure Choice where
  early : Bool
  at_ : Nat
  by_ : Nat

/-- The one that counts less: one still to come, then the older, then by who. -/
def Choice.le (a b : Choice) : Prop :=
  (a.early = true ∧ b.early = false) ∨
  (a.early = b.early ∧ (a.at_ < b.at_ ∨ (a.at_ = b.at_ ∧ a.by_ ≤ b.by_)))

def byTime : Newer Choice where
  le := Choice.le
  total a b := by
    unfold Choice.le
    cases ha : a.early <;> cases hb : b.early <;> simp <;> omega
  antisymm a b h k := by
    obtain ⟨ea, ta, wa⟩ := a
    obtain ⟨eb, tb, wb⟩ := b
    unfold Choice.le at h k
    cases ea <;> cases eb <;> simp at h k ⊢ <;> omega
  trans a b c h k := by
    unfold Choice.le at *
    cases ha : a.early <;> cases hb : b.early <;> cases hc : c.early <;> simp [ha, hb, hc] at * <;> omega

/-- **A choice made knowing of another always counts over it**: it's given a
time after every one it knows of that isn't still to come. -/
theorem chosen_counts (known mine : Choice) (now : mine.early = false)
    (later : known.early = false → known.at_ < mine.at_) :
    (keepNewest byTime).join known mine = mine := by
  have : byTime.le known mine := by
    show Choice.le known mine
    unfold Choice.le
    cases h : known.early
    · exact Or.inr ⟨by rw [now], Or.inl (later h)⟩
    · exact Or.inl ⟨rfl, now⟩
  show (if byTime.le known mine then mine else known) = mine
  rw [if_pos this]

end Commonplace
