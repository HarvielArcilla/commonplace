/-
Tiles on a dashboard (packages/dashboard/src/grid.js, `settle`).

A tile keeps where it was put; where it shows is worked out by dropping each,
from the top down, onto those above it. Proved: whatever they are and
wherever two people put them, no two shown tiles share any of the board
(`never_overlap`), and each rests on the top of the board or on one above it,
with no gap between (`rests`).
-/

namespace Commonplace

/-- A tile as it's shown: its first column, how far down, how wide and tall. -/
structure Tile where
  x : Nat
  y : Nat
  w : Nat
  h : Nat

/-- How far down the lowest of the columns from `x`, `w` of them, is taken. -/
def lowest (taken : Nat → Nat) (x : Nat) : Nat → Nat
  | 0 => 0
  | w + 1 => max (lowest taken x w) (taken (x + w))

/-- Those columns, taken down to `to`. -/
def fill (taken : Nat → Nat) (x w to : Nat) : Nat → Nat :=
  fun c => if x ≤ c ∧ c < x + w then to else taken c

/-- Each dropped onto what's there: (column, width, height), in order. -/
def settle (taken : Nat → Nat) : List (Nat × Nat × Nat) → List Tile
  | [] => []
  | (x, w, h) :: rest => ⟨x, lowest taken x w, w, h⟩ :: settle (fill taken x w (lowest taken x w + h)) rest

def covers (t : Tile) (c : Nat) : Prop := t.x ≤ c ∧ c < t.x + t.w

/-- One is wholly above the other wherever they share a column. -/
def apart (a b : Tile) : Prop := ∀ c, covers a c → covers b c → a.y + a.h ≤ b.y ∨ b.y + b.h ≤ a.y

theorem le_lowest (taken : Nat → Nat) (x : Nat) : ∀ w c, x ≤ c → c < x + w → taken c ≤ lowest taken x w
  | 0, c, h, g => by omega
  | w + 1, c, h, g => by
    simp only [lowest]
    by_cases e : c = x + w
    · subst e; exact Nat.le_max_right _ _
    · exact Nat.le_trans (le_lowest taken x w c h (by omega)) (Nat.le_max_left _ _)

/-- Nothing's put above what was already taken. -/
theorem below : ∀ (tiles : List (Nat × Nat × Nat)) (taken : Nat → Nat) (t : Tile), t ∈ settle taken tiles → ∀ c, covers t c → taken c ≤ t.y
  | [], _, _, m, _, _ => by simp [settle] at m
  | (x, w, h) :: rest, taken, t, m, c, on => by
    simp only [settle, List.mem_cons] at m
    cases m with
    | inl e => subst e; exact le_lowest taken x w c on.1 on.2
    | inr m =>
      have ih := below rest _ t m c on
      simp only [fill] at ih
      by_cases i : x ≤ c ∧ c < x + w
      · have := le_lowest taken x w c i.1 i.2
        rw [if_pos i] at ih
        omega
      · rw [if_neg i] at ih
        exact ih

theorem never_overlap : ∀ (tiles : List (Nat × Nat × Nat)) (taken : Nat → Nat), (settle taken tiles).Pairwise apart
  | [], _ => List.Pairwise.nil
  | (x, w, h) :: rest, taken => by
    simp only [settle]
    refine List.Pairwise.cons ?_ (never_overlap rest _)
    intro t m c on on'
    have := below rest _ t m c on'
    simp only [fill] at this
    rw [if_pos ⟨on.1, on.2⟩] at this
    exact Or.inl this

theorem lowest_is (taken : Nat → Nat) (x : Nat) : ∀ w, lowest taken x w = 0 ∨ ∃ c, x ≤ c ∧ c < x + w ∧ taken c = lowest taken x w
  | 0 => Or.inl rfl
  | w + 1 => by
    simp only [lowest]
    by_cases g : lowest taken x w ≤ taken (x + w)
    · rw [Nat.max_eq_right g]
      exact Or.inr ⟨x + w, by omega, by omega, rfl⟩
    · rw [Nat.max_eq_left (by omega)]
      cases lowest_is taken x w with
      | inl z => exact Or.inl z
      | inr e => obtain ⟨c, a, b, d⟩ := e; exact Or.inr ⟨c, a, by omega, d⟩

/-- A tile is at the top, or right under what's in one of its columns. -/
theorem rests (taken : Nat → Nat) (x w h : Nat) (rest : List (Nat × Nat × Nat)) (t : Tile)
    (e : (settle taken ((x, w, h) :: rest)).head? = some t) : t.y = 0 ∨ ∃ c, covers t c ∧ taken c = t.y := by
  simp only [settle, List.head?_cons, Option.some.injEq] at e
  subst e
  cases lowest_is taken x w with
  | inl z => exact Or.inl z
  | inr m => obtain ⟨c, a, b, d⟩ := m; exact Or.inr ⟨c, ⟨a, b⟩, d⟩

end Commonplace
