/-
Which files a rule in a shared folder is about (`globMatch` in
packages/core/src/spaces.js): `*.pdf`, `Budget/**`, `**/draft-?.md`.

As a regular expression, a pattern with many stars can take longer to try
than anyone would wait, and whoever may make a rule could tie up everybody's
computer with one. So every place in the pattern the path so far could have
come to is kept, and all of them are moved on a character at a time: never
more steps than the pattern's length times the path's.

Proved: that says yes exactly when the pattern matches, for any pattern and
any path (`right`).
-/

namespace Commonplace

inductive Part where
  | char (c : Char)
  | one    -- `?`: any character but '/'
  | star   -- `*`: any number of them
  | deep   -- `**`: anything
  | under  -- `**/`: nothing, or anything that ends in '/'
  | inside -- (in the middle of a `**/`: it has to end in '/')

/-- What a pattern matches. -/
inductive Matches : List Part → List Char → Prop where
  | done : Matches [] []
  | char {c p s} : Matches p s → Matches (.char c :: p) (c :: s)
  | one {c p s} : c ≠ '/' → Matches p s → Matches (.one :: p) (c :: s)
  | starEnds {p s} : Matches p s → Matches (.star :: p) s
  | starGoes {c p s} : c ≠ '/' → Matches (.star :: p) s → Matches (.star :: p) (c :: s)
  | deepEnds {p s} : Matches p s → Matches (.deep :: p) s
  | deepGoes {c p s} : Matches (.deep :: p) s → Matches (.deep :: p) (c :: s)
  | underNone {p s} : Matches p s → Matches (.under :: p) s
  | underGoes {c p s} : Matches (.inside :: p) s → Matches (.under :: p) (c :: s)
  | underEnds {p s} : Matches p s → Matches (.under :: p) ('/' :: s)
  | insideGoes {c p s} : Matches (.inside :: p) s → Matches (.inside :: p) (c :: s)
  | insideEnds {p s} : Matches p s → Matches (.inside :: p) ('/' :: s)

/-- The places that can be come to from one without another character. (A place
is what's left of the pattern.) -/
def reach : List Part → List (List Part)
  | [] => [[]]
  | .star :: p => (.star :: p) :: reach p
  | .deep :: p => (.deep :: p) :: reach p
  | .under :: p => (.under :: p) :: reach p
  | .char c :: p => [.char c :: p]
  | .one :: p => [.one :: p]
  | .inside :: p => [.inside :: p]

/-- Where one more character leads. -/
def next (c : Char) : List Part → List (List Part)
  | [] => []
  | .char d :: p => if d = c then [p] else []
  | .one :: p => if c = '/' then [] else [p]
  | .star :: p => if c = '/' then [] else [.star :: p]
  | .deep :: p => [.deep :: p]
  | .under :: p => (.inside :: p) :: (if c = '/' then [p] else [])
  | .inside :: p => (.inside :: p) :: (if c = '/' then [p] else [])

def run : List (List Part) → List Char → Bool
  | places, [] => places.any List.isEmpty
  | places, c :: s => run ((places.flatMap (next c)).flatMap reach) s

def glob (p : List Part) (s : List Char) : Bool := run (reach p) s

/-- What's left of the pattern fits what's left of the path, its next step
taking a character. -/
def Fits (r : List Part) : List Char → Prop
  | [] => r = []
  | c :: s => ∃ t, t ∈ next c r ∧ Matches t s

/-- A place can be come to from itself. -/
theorem self (q : List Part) : q ∈ reach q := by
  cases q with
  | nil => simp [reach]
  | cons a p => cases a <;> simp [reach]

theorem fits_of_matches {q : List Part} {s : List Char} (h : Matches q s) :
    ∃ r, r ∈ reach q ∧ Fits r s := by
  induction h with
  | done => exact ⟨[], by simp [reach], rfl⟩
  | char h _ => exact ⟨_, self _, _, by simp [next], h⟩
  | one n h _ => exact ⟨_, self _, _, by simp [next, n], h⟩
  | starEnds _ ih => obtain ⟨r, a, b⟩ := ih; exact ⟨r, by simp [reach, a], b⟩
  | starGoes n h _ => exact ⟨_, self _, _, by simp [next, n], h⟩
  | deepEnds _ ih => obtain ⟨r, a, b⟩ := ih; exact ⟨r, by simp [reach, a], b⟩
  | deepGoes h _ => exact ⟨_, self _, _, by simp [next], h⟩
  | underNone _ ih => obtain ⟨r, a, b⟩ := ih; exact ⟨r, by simp [reach, a], b⟩
  | underGoes h _ => exact ⟨_, self _, _, by simp only [next]; exact List.mem_cons_self _ _, h⟩
  | underEnds h _ => exact ⟨_, self _, _, by simp only [next, if_true]; exact List.mem_cons_of_mem _ (List.mem_singleton.mpr rfl), h⟩
  | insideGoes h _ => exact ⟨_, self _, _, by simp only [next]; exact List.mem_cons_self _ _, h⟩
  | insideEnds h _ => exact ⟨_, self _, _, by simp only [next, if_true]; exact List.mem_cons_of_mem _ (List.mem_singleton.mpr rfl), h⟩

/-- A place that takes a character, as a match of the pattern from there. -/
theorem matches_of_next {c : Char} {s : List Char} : ∀ {r t : List Part}, t ∈ next c r → Matches t s → Matches r (c :: s)
  | [], _, m, _ => by simp [next] at m
  | .char d :: p, t, m, h => by
    by_cases e : d = c
    · simp only [next, e, if_true, List.mem_singleton] at m; subst m; subst e; exact .char h
    · simp [next, e] at m
  | .one :: p, t, m, h => by
    by_cases e : c = '/'
    · simp [next, e] at m
    · simp only [next, e, if_false, List.mem_singleton] at m; subst m; exact .one e h
  | .star :: p, t, m, h => by
    by_cases e : c = '/'
    · simp [next, e] at m
    · simp only [next, e, if_false, List.mem_singleton] at m; subst m; exact .starGoes e h
  | .deep :: p, t, m, h => by
    simp only [next, List.mem_singleton] at m; subst m; exact .deepGoes h
  | .under :: p, t, m, h => by
    simp only [next, List.mem_cons] at m
    rcases m with m | m
    · subst m; exact .underGoes h
    · by_cases e : c = '/'
      · simp only [e, if_true, List.mem_singleton] at m; subst m; subst e; exact .underEnds h
      · simp [e] at m
  | .inside :: p, t, m, h => by
    simp only [next, List.mem_cons] at m
    rcases m with m | m
    · subst m; exact .insideGoes h
    · by_cases e : c = '/'
      · simp only [e, if_true, List.mem_singleton] at m; subst m; subst e; exact .insideEnds h
      · simp [e] at m

theorem matches_of_here {r : List Part} : ∀ {s : List Char}, Fits r s → Matches r s
  | [], h => by have e : r = [] := h; subst e; exact .done
  | _ :: _, ⟨_, m, h⟩ => matches_of_next m h

theorem matches_of_fits {s : List Char} : ∀ {q r : List Part}, r ∈ reach q → Fits r s → Matches q s
  | [], r, m, h => by simp only [reach, List.mem_singleton] at m; subst m; exact matches_of_here h
  | .char c :: p, r, m, h => by simp only [reach, List.mem_singleton] at m; subst m; exact matches_of_here h
  | .one :: p, r, m, h => by simp only [reach, List.mem_singleton] at m; subst m; exact matches_of_here h
  | .inside :: p, r, m, h => by simp only [reach, List.mem_singleton] at m; subst m; exact matches_of_here h
  | .star :: p, r, m, h => by
    simp only [reach, List.mem_cons] at m
    rcases m with m | m
    · subst m; exact matches_of_here h
    · exact .starEnds (matches_of_fits m h)
  | .deep :: p, r, m, h => by
    simp only [reach, List.mem_cons] at m
    rcases m with m | m
    · subst m; exact matches_of_here h
    · exact .deepEnds (matches_of_fits m h)
  | .under :: p, r, m, h => by
    simp only [reach, List.mem_cons] at m
    rcases m with m | m
    · subst m; exact matches_of_here h
    · exact .underNone (matches_of_fits m h)

theorem run_iff : ∀ (s : List Char) (places : List (List Part)),
    run places s = true ↔ ∃ r, r ∈ places ∧ Fits r s
  | [], places => by
    simp only [run, List.any_eq_true]
    constructor
    · rintro ⟨r, m, h⟩; exact ⟨r, m, List.isEmpty_iff.mp h⟩
    · rintro ⟨r, m, h⟩; exact ⟨r, m, List.isEmpty_iff.mpr h⟩
  | c :: s, places => by
    simp only [run]
    rw [run_iff s]
    constructor
    · rintro ⟨r, m, h⟩
      obtain ⟨t, m, k⟩ := List.mem_flatMap.mp m
      obtain ⟨q, m, l⟩ := List.mem_flatMap.mp m
      exact ⟨q, m, t, l, matches_of_fits k h⟩
    · rintro ⟨q, m, t, l, h⟩
      obtain ⟨r, k, f⟩ := fits_of_matches h
      exact ⟨r, List.mem_flatMap.mpr ⟨t, List.mem_flatMap.mpr ⟨q, m, l⟩, k⟩, f⟩

/-- **It says yes exactly when the pattern matches.** -/
theorem right (p : List Part) (s : List Char) : glob p s = true ↔ Matches p s := by
  unfold glob
  rw [run_iff]
  constructor
  · rintro ⟨r, m, h⟩; exact matches_of_fits m h
  · exact fits_of_matches

end Commonplace
