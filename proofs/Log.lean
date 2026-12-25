/-
The merge rule of access logs (packages/core/src/chain.js), proved.

An access log is a list of signed entries. Each entry names the one before it
by its hash, so an entry stands for everything before it too: two logs that
have the same entry anywhere are the same up to there. That's why what a
signer's standing was when they signed (`standing`) and the entry's hash
(`hash`) can be functions of the entry alone.

When two computers have signed at once, their logs part, and every computer
has to keep the same one without asking anybody. `keeps a b` is the rule: of
`a` and `b`, a computer that knows both has `a`.

  1. From any logs, heard of in any order and any number of times, every
     computer ends with the same one (`same_end`).
  2. A log never loses for having gone on (`goes_on`).
  3. Whoever had less standing than someone who signed after the logs parted
     can't undo it, however much they sign (`cannot_undo`).
  4. What a log says can be worked out from where two logs part, without
     going through what they share again (`state_append`).

What isn't proved here: the signatures and hashes themselves (that nobody can
sign as somebody else, and that no two entries hash the same), which the
proofs take as given, and that the JavaScript says what this says, which
test/order.test.js tries with real logs.
-/

namespace Commonplace

open Classical

variable {Entry : Type}

/-- How long a signer has been in charge as they signed (lower is longer), and
the entry's hash. -/
structure Rule (Entry : Type) where
  standing : Entry → Nat
  hash : Entry → Nat
  hash_inj : ∀ x y, hash x = hash y → x = y

/-- The best standing among `x` and the entries after it. -/
def best (r : Rule Entry) (x : Entry) : List Entry → Nat
  | [] => r.standing x
  | y :: ys => min (r.standing x) (best r y ys)

/-- Whether a computer that knows both logs keeps the first. -/
def keeps (r : Rule Entry) : List Entry → List Entry → Prop
  | _, [] => True
  | [], _ :: _ => False
  | x :: xs, y :: ys =>
    if x = y then keeps r xs ys
    else best r x xs < best r y ys ∨ (best r x xs = best r y ys ∧ r.hash x < r.hash y)

theorem keeps_nil (r : Rule Entry) (a : List Entry) : keeps r a [] := by
  cases a <;> simp [keeps]

theorem keeps_same (r : Rule Entry) (x : Entry) (xs ys : List Entry) :
    keeps r (x :: xs) (x :: ys) ↔ keeps r xs ys := by
  simp [keeps]

theorem keeps_apart (r : Rule Entry) {x y : Entry} (h : x ≠ y) (xs ys : List Entry) :
    keeps r (x :: xs) (y :: ys) ↔
      best r x xs < best r y ys ∨ (best r x xs = best r y ys ∧ r.hash x < r.hash y) := by
  simp [keeps, h]

theorem hash_apart (r : Rule Entry) {x y : Entry} (h : x ≠ y) : r.hash x ≠ r.hash y :=
  fun e => h (r.hash_inj x y e)

/-- The log that's kept has at least as good a signer in it, from anywhere the
two still agree. -/
theorem best_le (r : Rule Entry) : ∀ (xs ys : List Entry) (x : Entry),
    keeps r xs ys → best r x xs ≤ best r x ys
  | xs, [], x, _ => by
    cases xs with
    | nil => exact Nat.le_refl _
    | cons a as => simp only [best]; exact Nat.min_le_left _ _
  | [], _ :: _, _, h => by simp [keeps] at h
  | a :: as, b :: bs, x, h => by
    have key : best r a as ≤ best r b bs := by
      by_cases e : a = b
      · subst e
        exact best_le r as bs a ((keeps_same r a as bs).1 h)
      · have := (keeps_apart r e as bs).1 h
        omega
    simp only [best]
    omega

theorem keeps_refl (r : Rule Entry) : ∀ a : List Entry, keeps r a a
  | [] => keeps_nil r []
  | x :: xs => (keeps_same r x xs xs).2 (keeps_refl r xs)

/-- Of any two logs, one is kept. -/
theorem keeps_total (r : Rule Entry) : ∀ a b : List Entry, keeps r a b ∨ keeps r b a
  | a, [] => Or.inl (keeps_nil r a)
  | [], b => Or.inr (keeps_nil r b)
  | x :: xs, y :: ys => by
    by_cases e : x = y
    · subst e
      rw [keeps_same, keeps_same]
      exact keeps_total r xs ys
    · have h := hash_apart r e
      rw [keeps_apart r e, keeps_apart r (Ne.symm e)]
      omega

/-- Two different logs can't each be kept over the other. -/
theorem keeps_antisymm (r : Rule Entry) : ∀ a b : List Entry, keeps r a b → keeps r b a → a = b
  | [], [], _, _ => rfl
  | _ :: _, [], _, h => by simp [keeps] at h
  | [], _ :: _, h, _ => by simp [keeps] at h
  | x :: xs, y :: ys, h₁, h₂ => by
    by_cases e : x = y
    · subst e
      rw [keeps_antisymm r xs ys ((keeps_same r x xs ys).1 h₁) ((keeps_same r x ys xs).1 h₂)]
    · have a := (keeps_apart r e xs ys).1 h₁
      have b := (keeps_apart r (Ne.symm e) ys xs).1 h₂
      omega

/-- No going round in a circle. This is what an earlier rule got wrong: it
took a signer's standing from where the two logs part, so it wasn't a function
of the entry, and three logs could each lose to the next. -/
theorem keeps_trans (r : Rule Entry) : ∀ a b c : List Entry,
    keeps r a b → keeps r b c → keeps r a c
  | a, _, [], _, _ => keeps_nil r a
  | _, [], _ :: _, _, h => by simp [keeps] at h
  | [], _ :: _, _ :: _, h, _ => by simp [keeps] at h
  | x :: xs, y :: ys, z :: zs, h₁, h₂ => by
    by_cases xy : x = y
    · subst xy
      have h₁ := (keeps_same r x xs ys).1 h₁
      by_cases xz : x = z
      · subst xz
        exact (keeps_same r x xs zs).2 (keeps_trans r xs ys zs h₁ ((keeps_same r x ys zs).1 h₂))
      · have := best_le r xs ys x h₁
        have h₂ := (keeps_apart r xz ys zs).1 h₂
        rw [keeps_apart r xz]
        omega
    · have h₁ := (keeps_apart r xy xs ys).1 h₁
      by_cases yz : y = z
      · subst yz
        have := best_le r ys zs y ((keeps_same r y ys zs).1 h₂)
        rw [keeps_apart r xy]
        omega
      · have h₂ := (keeps_apart r yz ys zs).1 h₂
        by_cases xz : x = z
        · subst xz
          rw [keeps_same]
          rcases keeps_total r xs zs with h | h
          · exact h
          · have := best_le r zs xs x h
            omega
        · rw [keeps_apart r xz]
          omega

/-! ### Hearing about other copies -/

/-- What a computer that has `a` has after hearing of `b`. -/
noncomputable def merge (r : Rule Entry) (a b : List Entry) : List Entry :=
  if keeps r a b then a else b

/-- After hearing of each of `heard`, one after another. -/
noncomputable def after (r : Rule Entry) (mine : List Entry) (heard : List (List Entry)) : List Entry :=
  heard.foldl (merge r) mine

/-- It ends with one of the logs there are, and with the one that's kept over
every other. -/
theorem after_spec (r : Rule Entry) : ∀ (heard : List (List Entry)) (mine : List Entry),
    after r mine heard ∈ mine :: heard ∧ ∀ l ∈ mine :: heard, keeps r (after r mine heard) l
  | [], mine => by
    refine ⟨List.mem_cons_self .., ?_⟩
    intro l hl
    have : l = mine := by simpa using hl
    subst this
    exact keeps_refl r l
  | b :: rest, mine => by
    have ih := after_spec r rest (merge r mine b)
    have step : after r mine (b :: rest) = after r (merge r mine b) rest := rfl
    rw [step]
    have over : keeps r (merge r mine b) mine ∧ keeps r (merge r mine b) b := by
      unfold merge
      by_cases h : keeps r mine b
      · rw [if_pos h]; exact ⟨keeps_refl r mine, h⟩
      · rw [if_neg h]
        exact ⟨(keeps_total r mine b).resolve_left h, keeps_refl r b⟩
    have one : merge r mine b = mine ∨ merge r mine b = b := by
      unfold merge
      by_cases h : keeps r mine b
      · exact Or.inl (if_pos h)
      · exact Or.inr (if_neg h)
    have top := ih.2 (merge r mine b) (List.mem_cons_self ..)
    constructor
    · rcases List.mem_cons.1 ih.1 with h | h
      · rw [h]
        rcases one with e | e <;> rw [e] <;> simp
      · exact List.mem_cons_of_mem _ (List.mem_cons_of_mem _ h)
    · intro l hl
      rcases List.mem_cons.1 hl with e | hl
      · subst e; exact keeps_trans r _ _ _ top over.1
      · rcases List.mem_cons.1 hl with e | hl
        · subst e; exact keeps_trans r _ _ _ top over.2
        · exact ih.2 l (List.mem_cons_of_mem _ hl)

/-- **Everybody ends with the same log.** Two computers that between their own
copy and what they've heard know the same logs, in whatever order and however
often, have the same one. -/
theorem same_end (r : Rule Entry) (a b : List Entry) (heardA heardB : List (List Entry))
    (same : ∀ l, l ∈ a :: heardA ↔ l ∈ b :: heardB) :
    after r a heardA = after r b heardB := by
  have ha := after_spec r heardA a
  have hb := after_spec r heardB b
  exact keeps_antisymm r _ _ (ha.2 _ ((same _).2 hb.1)) (hb.2 _ ((same _).1 ha.1))

/-- **A log never loses for having gone on**: it's kept over what it was. -/
theorem goes_on (r : Rule Entry) : ∀ (log more : List Entry), keeps r (log ++ more) log
  | [], more => keeps_nil r more
  | x :: xs, more => (keeps_same r x _ xs).2 (goes_on r xs more)

/-- ...and so what it was kept over, it stays kept over. -/
theorem still_kept (r : Rule Entry) (a b more : List Entry) (h : keeps r a b) :
    keeps r (a ++ more) b :=
  keeps_trans r _ _ _ (goes_on r a more) h

theorem best_le_of_mem (r : Rule Entry) : ∀ (xs : List Entry) (x e : Entry),
    e ∈ x :: xs → best r x xs ≤ r.standing e
  | [], x, e, h => by
    have : e = x := by simpa using h
    subst this
    exact Nat.le_refl _
  | y :: ys, x, e, h => by
    simp only [best]
    rcases List.mem_cons.1 h with rfl | h
    · exact Nat.min_le_left _ _
    · exact Nat.le_trans (Nat.min_le_right _ _) (best_le_of_mem r ys y e h)

theorem lt_best (r : Rule Entry) (n : Nat) : ∀ (xs : List Entry) (x : Entry),
    (∀ e ∈ x :: xs, n < r.standing e) → n < best r x xs
  | [], x, h => h x (List.mem_cons_self ..)
  | y :: ys, x, h => by
    have a := h x (List.mem_cons_self ..)
    have b := lt_best r n ys y (fun e he => h e (List.mem_cons_of_mem _ he))
    simp only [best]
    omega

/-- Where two logs part, a better signer in one of them decides it. -/
theorem better_kept (r : Rule Entry) (e : Entry) : ∀ (ours theirs : List Entry),
    e ∈ ours → (∀ t ∈ theirs, r.standing e < r.standing t) → keeps r ours theirs
  | ours, [], _, _ => keeps_nil r ours
  | [], _ :: _, he, _ => by cases he
  | o :: os, t :: ts, he, less => by
    by_cases ot : o = t
    · subst ot
      have on : e ∈ os := by
        rcases List.mem_cons.1 he with h | h
        · subst h; exact absurd (less e (List.mem_cons_self ..)) (Nat.lt_irrefl _)
        · exact h
      exact (keeps_same r o os ts).2
        (better_kept r e os ts on (fun u hu => less u (List.mem_cons_of_mem _ hu)))
    · have a := best_le_of_mem r os o e he
      have b := lt_best r _ ts t less
      rw [keeps_apart r ot]
      omega

/-- **Nobody undoes what someone of better standing decided.** Two logs share
`log`, then part. If somebody signed in `ours` whose standing is better than
that of everyone who signed in `theirs`, ours is kept, however long theirs is. -/
theorem cannot_undo (r : Rule Entry) (log ours theirs : List Entry) (e : Entry)
    (he : e ∈ ours) (less : ∀ t ∈ theirs, r.standing e < r.standing t) :
    keeps r (log ++ ours) (log ++ theirs) := by
  induction log with
  | nil => exact better_kept r e ours theirs he less
  | cons x xs ih => exact (keeps_same r x _ _).2 ih

/-! ### Working out what a log says -/

/-- What a log says: each entry changes what those before it said, or is
refused (`none`), and then so is the whole log. -/
def says {State : Type} (apply : State → Entry → Option State) (start : State) (log : List Entry) : Option State :=
  log.foldlM apply start

/-- **Only what's new has to be checked**: going on from what the shared part
says is the same as starting over. -/
theorem state_append {State : Type} (apply : State → Entry → Option State) (start : State)
    (shared more : List Entry) :
    says apply start (shared ++ more) = (says apply start shared).bind (fun s => says apply s more) := by
  unfold says
  rw [List.foldlM_append]
  rfl

end Commonplace
