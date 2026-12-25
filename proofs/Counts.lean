/-
Counting things that happen on several computers (packages/drive/src/notes.js,
`reading`), and adding up rows a piece at a time
(packages/dashboard/src/query.js, `runSlowly`).

Every computer keeps its own count, which only it adds to, and copies take the
larger of two when they meet. Proved: what they come to doesn't depend on the
order they meet in, nor on meeting twice (`merge_comm`, `merge_assoc`,
`merge_same`); a copy that has seen some of each computer's log and meets one
that has seen others has seen exactly the further of the two (`merge_seen`);
and once everything's arrived, each thing is counted once (`all_once`). And a
sum, or a largest, over rows is the same however they're cut into pieces
(`sum_pieces`, `most_pieces`), so a dashboard can add up a large table a bit
at a time while the window stays free.
-/

namespace Commonplace

variable {C : Type}

def total : List Nat → Nat
  | [] => 0
  | x :: xs => x + total xs

theorem total_append : ∀ a b : List Nat, total (a ++ b) = total a + total b
  | [], b => by simp [total]
  | x :: xs, b => by
    have e : (x :: xs) ++ b = x :: (xs ++ b) := rfl
    rw [e]
    simp only [total, total_append xs b]
    omega

/-- Two copies meet: the larger count of each computer. -/
def merge (a b : C → Nat) : C → Nat := fun c => max (a c) (b c)

theorem merge_comm (a b : C → Nat) : merge a b = merge b a := funext fun c => Nat.max_comm (a c) (b c)
theorem merge_assoc (a b d : C → Nat) : merge (merge a b) d = merge a (merge b d) := funext fun c => Nat.max_assoc (a c) (b c) (d c)
theorem merge_same (a : C → Nat) : merge a a = a := funext fun c => Nat.max_self (a c)

/-- A computer's first `k` entries. -/
def firsts : Nat → List Nat → List Nat
  | 0, _ => []
  | _ + 1, [] => []
  | k + 1, x :: xs => x :: firsts k xs

theorem firsts_le : ∀ (l : List Nat) (j k : Nat), j ≤ k → total (firsts j l) ≤ total (firsts k l)
  | l, 0, k, _ => by simp [firsts, total]
  | [], j + 1, k, _ => by simp [firsts, total]
  | _ :: _, j + 1, 0, h => by omega
  | x :: xs, j + 1, k + 1, h => by
    have ih := firsts_le xs j k (by omega)
    simp only [firsts, total]
    omega

theorem firsts_all : ∀ (l : List Nat) (k : Nat), l.length ≤ k → firsts k l = l
  | [], 0, _ => rfl
  | [], _ + 1, _ => rfl
  | _ :: _, 0, h => by simp at h
  | x :: xs, k + 1, h => by
    have ih := firsts_all xs k (by simpa using h)
    simp only [firsts, ih]

/-- What a copy counts that has seen `k c` entries of each computer's log. -/
def seen (log : C → List Nat) (k : C → Nat) : C → Nat := fun c => total (firsts (k c) (log c))

theorem merge_seen (log : C → List Nat) (j k : C → Nat) :
    merge (seen log j) (seen log k) = seen log fun c => max (j c) (k c) := by
  funext c
  simp only [merge, seen]
  by_cases h : j c ≤ k c
  · have := firsts_le (log c) (j c) (k c) h
    rw [Nat.max_eq_right h, Nat.max_eq_right this]
  · have h' : k c ≤ j c := by omega
    have := firsts_le (log c) (k c) (j c) h'
    rw [Nat.max_eq_left h', Nat.max_eq_left this]

/-- When everything's arrived, each computer's count is all of its log, once. -/
theorem all_once (log : C → List Nat) (k : C → Nat) (h : ∀ c, (log c).length ≤ k c) :
    seen log k = fun c => total (log c) := by
  funext c
  simp only [seen, firsts_all (log c) (k c) (h c)]

-- Rows, a piece at a time ----------------------------------------------------

variable {K : Type} [DecidableEq K]

/-- What the rows of one group add up to. -/
def sumOf (g : K) : List (K × Nat) → Nat
  | [] => 0
  | (k, n) :: rows => (if k = g then n else 0) + sumOf g rows

/-- And the largest among them. -/
def mostOf (g : K) : List (K × Nat) → Nat
  | [] => 0
  | (k, n) :: rows => max (if k = g then n else 0) (mostOf g rows)

theorem sum_pieces (g : K) : ∀ a b : List (K × Nat), sumOf g (a ++ b) = sumOf g a + sumOf g b
  | [], b => by simp [sumOf]
  | (k, n) :: a, b => by
    have e : ((k, n) :: a) ++ b = (k, n) :: (a ++ b) := rfl
    rw [e]
    simp only [sumOf, sum_pieces g a b]
    omega

theorem most_pieces (g : K) : ∀ a b : List (K × Nat), mostOf g (a ++ b) = max (mostOf g a) (mostOf g b)
  | [], b => by simp [mostOf]
  | (k, n) :: a, b => by
    have e : ((k, n) :: a) ++ b = (k, n) :: (a ++ b) := rfl
    rw [e]
    simp only [mostOf, most_pieces g a b, Nat.max_assoc]

end Commonplace
