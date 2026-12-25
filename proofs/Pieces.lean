/-
Messages over a connection, put back together from however they arrive
(packages/core/src/pieces.js): each has its length in front, and a network
cuts a stream wherever it likes. Pieces are only joined once a whole message
is there, so a big one sent slowly costs its size, not its size times the
number of pieces.

Proved: whatever the pieces, the messages are the same, and so is what's left
over (`any_pieces`). So nobody can make two computers read one stream as two
different things by how they send it.
-/

namespace Commonplace

/-- Something that takes the first whole message off a stream, if there is one:
it takes at least a byte, and what comes after changes nothing. -/
structure Cutter (Byte Message : Type) where
  cut : List Byte → Option (Message × List Byte)
  less : ∀ {b m r}, cut b = some (m, r) → r.length < b.length
  more : ∀ {b m r} (c), cut b = some (m, r) → cut (b ++ c) = some (m, r ++ c)

variable {Byte Message : Type} (k : Cutter Byte Message)

/-- Every whole message there is, and what's left. -/
def drain (b : List Byte) : List Message × List Byte :=
  match _h : k.cut b with
  | none => ([], b)
  | some (m, r) => (m :: (drain r).1, (drain r).2)
termination_by b.length
decreasing_by all_goals exact k.less _h

theorem drain_none {b : List Byte} (h : k.cut b = none) : drain k b = ([], b) := by
  rw [drain]
  split
  · rfl
  · rename_i g; rw [h] at g; cases g

theorem drain_some {b r : List Byte} {m : Message} (h : k.cut b = some (m, r)) :
    drain k b = (m :: (drain k r).1, (drain k r).2) := by
  rw [drain]
  split
  · rename_i g; rw [h] at g; cases g
  · rename_i g; rw [h] at g; cases g; rfl

theorem drain_append (n : Nat) : ∀ (b c : List Byte), b.length < n →
    drain k (b ++ c) = ((drain k b).1 ++ (drain k ((drain k b).2 ++ c)).1, (drain k ((drain k b).2 ++ c)).2) := by
  induction n with
  | zero => intro b _ h; exact absurd h (Nat.not_lt_zero _)
  | succ n ih =>
    intro b c h
    cases e : k.cut b with
    | none => rw [drain_none k e]; simp
    | some x =>
      obtain ⟨m, r⟩ := x
      have shorter : r.length < n := Nat.lt_of_lt_of_le (k.less e) (Nat.le_of_lt_succ h)
      rw [drain_some k (k.more c e), drain_some k e, ih r c shorter]
      simp

theorem quiet (n : Nat) : ∀ b : List Byte, b.length < n → drain k (drain k b).2 = ([], (drain k b).2) := by
  induction n with
  | zero => intro b h; exact absurd h (Nat.not_lt_zero _)
  | succ n ih =>
    intro b h
    cases e : k.cut b with
    | none => rw [drain_none k e]; exact drain_none k e
    | some x =>
      obtain ⟨m, r⟩ := x
      rw [drain_some k e]
      exact ih r (Nat.lt_of_lt_of_le (k.less e) (Nat.le_of_lt_succ h))

/-- What's heard as pieces arrive, one after another. -/
def hear : List Byte → List (List Byte) → List Message × List Byte
  | b, [] => ([], b)
  | b, c :: cs => ((drain k (b ++ c)).1 ++ (hear (drain k (b ++ c)).2 cs).1, (hear (drain k (b ++ c)).2 cs).2)

theorem hear_all : ∀ (cs : List (List Byte)) (b : List Byte), drain k b = ([], b) →
    hear k b cs = drain k (b ++ cs.foldr (· ++ ·) [])
  | [], b, q => by simp [hear, q]
  | c :: cs, b, _ => by
    have h := hear_all cs (drain k (b ++ c)).2 (quiet k _ _ (Nat.lt_succ_self _))
    simp only [hear, List.foldr_cons]
    rw [h, ← List.append_assoc, drain_append k _ (b ++ c) _ (Nat.lt_succ_self _)]

/-- **However a stream is cut into pieces, it says the same.** -/
theorem any_pieces (cs ds : List (List Byte)) (nothing : k.cut [] = none)
    (same : cs.foldr (· ++ ·) [] = ds.foldr (· ++ ·) []) : hear k [] cs = hear k [] ds := by
  have q := drain_none k nothing
  rw [hear_all k cs [] q, hear_all k ds [] q, same]

/-- Ours: four bytes that say how long it is, then that many. -/
def prefixed (long : List Byte → Nat) : Cutter Byte (List Byte) where
  cut b := if 4 + long (b.take 4) ≤ b.length then some ((b.drop 4).take (long (b.take 4)), b.drop (4 + long (b.take 4))) else none
  less := by
    intro b m r h
    dsimp only at h
    split at h
    · rename_i g
      simp only [Option.some.injEq, Prod.mk.injEq] at h
      rw [← h.2, List.length_drop]
      omega
    · cases h
  more := by
    intro b m r c h
    dsimp only at h ⊢
    split at h
    · rename_i g
      simp only [Option.some.injEq, Prod.mk.injEq] at h
      have four : 4 ≤ b.length := Nat.le_trans (Nat.le_add_right _ _) g
      have t : (b ++ c).take 4 = b.take 4 := List.take_append_of_le_length four
      have d : (b ++ c).drop 4 = b.drop 4 ++ c := List.drop_append_of_le_length four
      have e : (b ++ c).drop (4 + long (b.take 4)) = b.drop (4 + long (b.take 4)) ++ c := List.drop_append_of_le_length g
      have f : (b.drop 4 ++ c).take (long (b.take 4)) = (b.drop 4).take (long (b.take 4)) :=
        List.take_append_of_le_length (by rw [List.length_drop]; omega)
      have g' : 4 + long (b.take 4) ≤ (b ++ c).length := by rw [List.length_append]; omega
      rw [t, d, e, f, if_pos g', h.1, h.2]
    · cases h

end Commonplace
