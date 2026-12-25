/-
Finding each other after the key changes (packages/core/src/engine/finding.js).

People with a space meet under a topic made from its current key. When
somebody is taken out the key changes, and whoever was away then still knows
only the old one. A few of the others, their posts, wait for each of them
under a topic that only the two can work out. A person's posts are the next
few after them in a ring of everybody.

Proved:

* `load_fits`, `load_size`: with `k` posts each, nobody waits for more than
  `k` people, however many there are.
* `away_found`: somebody who was away looks where each of their posts waits.
* `removed_sees_nobody`: somebody taken out has no topic left that anybody
  still in waits under, so they can't even learn who is online.
-/

namespace Commonplace.Finding

/-! ### The ring -/

/-- In a ring of `n`, `j` is one of the `k` after `i`. -/
def PostOf (n k i j : Nat) : Prop := ∃ d, d < k ∧ j = (i + (d + 1)) % n

/-- The ones `j` may wait for: the `k` before it. -/
def before (n k j : Nat) : List Nat := (List.range k).map fun d => (j + (n - (d + 1))) % n

theorem load_size (n k j : Nat) : (before n k j).length = k := by
  simp [before]

theorem step_back {n i e : Nat} (hi : i < n) (he : e ≤ n) :
    ((i + e) % n + (n - e)) % n = i := by
  by_cases h : i + e < n
  · rw [Nat.mod_eq_of_lt h]
    have : i + e + (n - e) = i + n := by omega
    rw [this, Nat.add_mod_right, Nat.mod_eq_of_lt hi]
  · have h1 : (i + e) % n = i + e - n := by
      rw [Nat.mod_eq_sub_mod (by omega)]
      exact Nat.mod_eq_of_lt (by omega)
    rw [h1]
    have : i + e - n + (n - e) = i := by omega
    rw [this, Nat.mod_eq_of_lt hi]

theorem load_fits {n k i j : Nat} (hi : i < n) (hk : k ≤ n) (h : PostOf n k i j) :
    i ∈ before n k j := by
  obtain ⟨d, hd, hj⟩ := h
  subst hj
  exact List.mem_map.mpr ⟨d, List.mem_range.mpr hd, step_back hi (by omega)⟩

/-! ### The topics -/

/-- People are numbered. A topic is made from a key (here, the number of the change that made it),
or from what two people's own keys have in common, in either order. Topics
made from different things are different: they're hashes. -/
inductive Topic
  | space (key : Nat)
  | between (a b : Nat)
deriving DecidableEq

def pair (a b : Nat) : Topic := .between (min a b) (max a b)

theorem pair_comm (a b : Nat) : pair a b = pair b a := by
  simp only [pair, Topic.between.injEq]
  omega

theorem pair_mem {a b c d : Nat} (h : pair a b = pair c d) : (c = a ∨ c = b) ∧ (d = a ∨ d = b) := by
  simp only [pair, Topic.between.injEq] at h
  omega

/-- Where someone in the space waits: under the key of now, and for each
person they're a post of. -/
def waits (now : Nat) (me : Nat) (postFor : List Nat) : List Topic :=
  .space now :: postFor.map (pair me)

/-- Where someone who was away can look: under the key they know, and where
their posts would be. -/
def looks (known : Nat) (me : Nat) (posts : List Nat) : List Topic :=
  .space known :: posts.map (pair me)

theorem away_found {now known : Nat} {away post : Nat} {posts postFor : List Nat}
    (h : post ∈ posts) (h' : away ∈ postFor) :
    ∃ t, t ∈ looks known away posts ∧ t ∈ waits now post postFor := by
  refine ⟨pair away post, ?_, ?_⟩
  · exact List.mem_cons_of_mem _ (List.mem_map.mpr ⟨post, h, rfl⟩)
  · exact List.mem_cons_of_mem _ (List.mem_map.mpr ⟨away, h', (pair_comm away post).symm⟩)

/-- Everything somebody taken out could ever work out: any key from before,
and a pair with anybody at all. -/
def CanKnow (now : Nat) (gone : Nat) (t : Topic) : Prop :=
  (∃ k, k < now ∧ t = .space k) ∨ (∃ x, t = pair gone x)

theorem removed_sees_nobody {now : Nat} {gone me : Nat} {postFor : List Nat} {t : Topic}
    (hme : me ≠ gone) (hpost : gone ∉ postFor) (hw : t ∈ waits now me postFor) :
    ¬ CanKnow now gone t := by
  intro hk
  simp only [waits, List.mem_cons, List.mem_map] at hw
  rcases hw with rfl | ⟨m, hm, rfl⟩
  · rcases hk with ⟨k, hlt, h⟩ | ⟨x, h⟩
    · simp only [Topic.space.injEq] at h
      omega
    · simp [pair] at h
  · rcases hk with ⟨k, _, h⟩ | ⟨x, h⟩
    · simp [pair] at h
    · rcases (pair_mem h).1 with h1 | h1
      · exact hme h1.symm
      · exact hpost (h1 ▸ hm)

end Commonplace.Finding
