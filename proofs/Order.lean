/-
Things in an order, by a list of their ids (packages/core/src/order.js):
slides, sheets, lists, questions.

A list can't move something, only take it out and put it in again, so when
two people move the same thing at once it's in there twice. The first counts.
Proved: whatever's in the list, each thing shows once (`once`); and putting
something at a place puts it there, exactly, however many times it was in the
list before (`placed`). (An earlier version took out only one of them, and
the next move went to the wrong place.)
-/

namespace Commonplace

variable {A : Type} [DecidableEq A]

def without (x : A) : List A → List A
  | [] => []
  | y :: ys => if y = x then without x ys else y :: without x ys

/-- The order as it's shown: the first of each (`idsIn`). -/
def shown : List A → List A
  | [] => []
  | x :: xs => x :: without x (shown xs)

/-- `x` just before `b`, or at the end when `b` isn't there. -/
def before (b x : A) : List A → List A
  | [] => [x]
  | y :: ys => if y = b then x :: y :: ys else y :: before b x ys

theorem mem_without (x y : A) : ∀ l : List A, y ∈ without x l ↔ y ∈ l ∧ y ≠ x
  | [] => by simp [without]
  | z :: zs => by
    have ih := mem_without x y zs
    by_cases h : z = x
    · subst h
      simp only [without, if_true, ih, List.mem_cons]
      constructor
      · rintro ⟨a, b⟩; exact ⟨Or.inr a, b⟩
      · rintro ⟨a | a, b⟩
        · exact absurd a b
        · exact ⟨a, b⟩
    · simp only [without, if_neg h, List.mem_cons, ih]
      constructor
      · rintro (a | ⟨a, b⟩)
        · subst a; exact ⟨Or.inl rfl, h⟩
        · exact ⟨Or.inr a, b⟩
      · rintro ⟨a | a, b⟩
        · exact Or.inl a
        · exact Or.inr ⟨a, b⟩

theorem without_none (x : A) : ∀ l : List A, x ∉ l → without x l = l
  | [], _ => rfl
  | y :: ys, h => by
    have hy : y ≠ x := fun e => h (by rw [e]; exact List.mem_cons_self ..)
    have ih := without_none x ys fun m => h (List.mem_cons_of_mem _ m)
    simp only [without, if_neg hy, ih]

theorem without_swap (x y : A) : ∀ l : List A, without x (without y l) = without y (without x l)
  | [] => rfl
  | z :: zs => by
    have ih := without_swap x y zs
    by_cases hx : z = x <;> by_cases hy : z = y <;> simp [without, hx, hy, ih]
    all_goals
      subst_vars
      simp_all [without]

theorem mem_shown (y : A) : ∀ l : List A, y ∈ shown l ↔ y ∈ l
  | [] => by simp [shown]
  | x :: xs => by
    simp only [shown, List.mem_cons, mem_without, mem_shown y xs]
    by_cases h : y = x <;> simp [h]

/-- **Each thing shows once.** -/
theorem once : ∀ l : List A, (shown l).Nodup
  | [] => by simp [shown]
  | x :: xs => by
    have ih := once xs
    have sub : ∀ m : List A, m.Nodup → (without x m).Nodup := by
      intro m
      induction m with
      | nil => intro _; simp [without]
      | cons z zs hz =>
        intro nd
        rw [List.nodup_cons] at nd
        by_cases h : z = x
        · simp only [without, if_pos h]; exact hz nd.2
        · simp only [without, if_neg h, List.nodup_cons]
          exact ⟨fun hm => nd.1 ((mem_without x z zs).1 hm).1, hz nd.2⟩
    simp only [shown, List.nodup_cons]
    exact ⟨fun hm => ((mem_without x x _).1 hm).2 rfl, sub _ ih⟩

/-- Taking something out of the list takes it out of what's shown. -/
theorem shown_without (x : A) : ∀ l : List A, shown (without x l) = without x (shown l)
  | [] => rfl
  | y :: ys => by
    have ih := shown_without x ys
    by_cases h : y = x
    · subst h
      have : y ∉ without y (shown ys) := fun m => ((mem_without y y _).1 m).2 rfl
      simp only [without, shown, if_true, ih, without_none y _ this]
    · simp only [without, shown, if_neg h, ih]
      rw [without_swap]

theorem without_before (y b x : A) (hb : y ≠ b) (hx : y ≠ x) : ∀ l : List A,
    without y (before b x l) = before b x (without y l)
  | [] => by simp [before, without, Ne.symm hx]
  | z :: zs => by
    have ih := without_before y b x hb hx zs
    by_cases h : z = b
    · subst h
      simp [before, without, Ne.symm hx, Ne.symm hb]
    · by_cases k : z = y
      · subst k
        simp only [before, if_neg h, without, if_true, ih]
      · simp only [before, if_neg h, without, if_neg k, ih]

theorem shown_before (b x : A) : ∀ l : List A, x ∉ l →
    shown (before b x l) = before b x (shown l)
  | [], _ => by simp [before, shown, without]
  | y :: ys, hx => by
    have xy : y ≠ x := fun e => hx (by rw [e]; exact List.mem_cons_self ..)
    have xs : x ∉ ys := fun m => hx (List.mem_cons_of_mem _ m)
    have ih := shown_before b x ys xs
    by_cases h : y = b
    · have notin : x ∉ shown (y :: ys) := fun m => hx ((mem_shown x _).1 m)
      simp only [before, if_pos h]
      show x :: without x (shown (y :: ys)) = _
      rw [without_none x _ notin]
      simp only [shown, before, if_pos h]
    · simp only [before, if_neg h, shown, ih]
      rw [without_before y b x h xy]

/-- **A move goes where it was put**: what's shown after it is what was shown
without the thing, with the thing in its place. -/
theorem placed (b x : A) (l : List A) :
    shown (before b x (without x l)) = before b x (without x (shown l)) := by
  rw [shown_before b x _ (fun m => ((mem_without x x l).1 m).2 rfl), shown_without]

end Commonplace
