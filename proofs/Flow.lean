/-
Words running through frames (packages/design/src/story.js, `setStory`), and
pages onto sheets that fold into a book (apps/desktop/src/pdf-print.js,
`foldedOrder`).

A story keeps only its words. Which line, column and page each is on is
worked out by filling one line after another with as many as fit. Proved:
every word is set once and in order, and what there's no room for is exactly
what's left (`nothing_lost`); no line is wider than there's room for
(`all_fit`); and what's in the first frames doesn't depend on those after
them (`first_frames_stay`), so when only a later frame changes, the lines
before it can be kept.

And for a booklet of 4k pages: the two sides of each folded sheet hold, as
its leaves are turned, the pages in order (`reads_in_order`), and every page
is on exactly one side (`on_a_side`, `on_one_side`).
-/

namespace Commonplace

def wide : List Nat → Nat
  | [] => 0
  | w :: ws => w + wide ws

/-- As many words as fit in what's left of a line, and the rest. -/
def line (room : Nat) : Nat → List Nat → List Nat × List Nat
  | _, [] => ([], [])
  | used, w :: ws =>
    if used + w ≤ room then (w :: (line room (used + w) ws).1, (line room (used + w) ws).2) else ([], w :: ws)

/-- Line after line, each with its own room. -/
def setAll : List Nat → List Nat → List (List Nat) × List Nat
  | [], ws => ([], ws)
  | room :: rooms, ws => ((line room 0 ws).1 :: (setAll rooms (line room 0 ws).2).1, (setAll rooms (line room 0 ws).2).2)

def joined : List (List Nat) → List Nat
  | [] => []
  | l :: ls => l ++ joined ls

theorem line_all (room : Nat) : ∀ (ws : List Nat) (used : Nat), (line room used ws).1 ++ (line room used ws).2 = ws
  | [], _ => rfl
  | w :: ws, used => by
    simp only [line]
    by_cases h : used + w ≤ room
    · simp only [if_pos h, List.cons_append, line_all room ws (used + w)]
    · simp only [if_neg h, List.nil_append]

theorem nothing_lost : ∀ (rooms ws : List Nat), joined (setAll rooms ws).1 ++ (setAll rooms ws).2 = ws
  | [], ws => rfl
  | room :: rooms, ws => by
    simp only [setAll, joined, List.append_assoc, nothing_lost rooms (line room 0 ws).2, line_all room ws 0]

theorem line_fits (room : Nat) : ∀ (ws : List Nat) (used : Nat), used ≤ room → used + wide (line room used ws).1 ≤ room
  | [], used, h => by simpa [line, wide] using h
  | w :: ws, used, h => by
    simp only [line]
    by_cases g : used + w ≤ room
    · have := line_fits room ws (used + w) g
      simp only [if_pos g, wide]
      omega
    · simp only [if_neg g, wide]
      omega

theorem all_fit : ∀ (rooms ws : List Nat) (l : List Nat), l ∈ (setAll rooms ws).1 → ∃ room ∈ rooms, wide l ≤ room
  | [], _, _, m => by simp [setAll] at m
  | room :: rooms, ws, l, m => by
    simp only [setAll, List.mem_cons] at m
    cases m with
    | inl e =>
      have := line_fits room ws 0 (Nat.zero_le _)
      exact ⟨room, List.mem_cons_self .., by rw [e]; omega⟩
    | inr m =>
      obtain ⟨r, i, f⟩ := all_fit rooms _ l m
      exact ⟨r, List.mem_cons_of_mem _ i, f⟩

theorem first_frames_stay : ∀ (a b ws : List Nat),
    setAll (a ++ b) ws = ((setAll a ws).1 ++ (setAll b (setAll a ws).2).1, (setAll b (setAll a ws).2).2)
  | [], b, ws => rfl
  | room :: a, b, ws => by
    have e : (room :: a) ++ b = room :: (a ++ b) := rfl
    rw [e]
    simp only [setAll, first_frames_stay a b (line room 0 ws).2]
    rfl

-- A booklet ---------------------------------------------------------------------

/-- Side `s` of the sheets (front, back, front...): its left and right page,
from 0, of `n`. -/
def side (n s : Nat) : Nat × Nat := if s % 2 = 0 then (n - 1 - s, s) else (s, n - 1 - s)

theorem reads_in_order (k j : Nat) :
    (side (4 * k) (2 * j)).2 = 2 * j ∧ (side (4 * k) (2 * j + 1)).1 = 2 * j + 1 ∧
    (side (4 * k) (2 * j + 1)).2 = 4 * k - 1 - (2 * j + 1) ∧ (side (4 * k) (2 * j)).1 = 4 * k - 1 - 2 * j := by
  have a : 2 * j % 2 = 0 := by omega
  have b : ¬ (2 * j + 1) % 2 = 0 := by omega
  refine ⟨?_, ?_, ?_, ?_⟩ <;> simp only [side, if_pos a, if_neg b]

theorem on_a_side (k i : Nat) (h : i < 4 * k) : ∃ s, s < 2 * k ∧ ((side (4 * k) s).1 = i ∨ (side (4 * k) s).2 = i) := by
  by_cases g : i < 2 * k
  · refine ⟨i, g, ?_⟩
    by_cases e : i % 2 = 0
    · right; simp only [side, if_pos e]
    · left; simp only [side, if_neg e]
  · refine ⟨4 * k - 1 - i, by omega, ?_⟩
    by_cases e : (4 * k - 1 - i) % 2 = 0
    · left; simp only [side, if_pos e]; omega
    · right; simp only [side, if_neg e]; omega

theorem on_one_side (k s t : Nat) (a : s < 2 * k) (b : t < 2 * k)
    (h : (side (4 * k) s).1 = (side (4 * k) t).1 ∨ (side (4 * k) s).2 = (side (4 * k) t).2 ∨ (side (4 * k) s).1 = (side (4 * k) t).2) : s = t := by
  by_cases e : s % 2 = 0 <;> by_cases g : t % 2 = 0 <;> simp only [side, e, g, if_true, if_false] at h <;> omega

end Commonplace
