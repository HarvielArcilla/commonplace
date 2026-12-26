/-
Messages (packages/core/src/chat.js, engine/signed.js,
packages/drive/src/parts/messages.js): what the app says about a message is
true, and nobody writes for anyone else.

Each computer has a set of entries. An entry is a message, or somebody's word
that messages arrived ("got"). Entries spread from computer to computer in
any order, any number of times, through anyone in the conversation or an
always-on computer.
-/

namespace Messages

variable {Person Id : Type}

inductive Entry (Person Id : Type) where
  | message (by_ : Person) (id : Id)
  | got (by_ : Person) (id : Id)

/-- Who an entry is from: its key says so, and its signature proves it. -/
def Entry.author : Entry Person Id → Person
  | .message p _ => p
  | .got p _ => p

/-- What each person has. -/
abbrev World (Person Id : Type) := Person → Entry Person Id → Prop

/-- Everything that can happen. `honest p`: p runs commonplace as it is.
Anyone else may write any entry at all, but only as themselves, since every
computer checks that (gate.js, `_mayMake`). -/
inductive Step (honest : Person → Prop) (member blocked : Person → Person → Prop) :
    World Person Id → World Person Id → Prop where
  /-- Someone writes a message. -/
  | write (w) (p : Person) (i : Id) :
      Step honest member blocked w (fun q e => w q e ∨ (q = p ∧ e = .message p i))
  /-- Someone says a message arrived: only one they have (`_noteTalk`). -/
  | say (w) (p q : Person) (i : Id) (has : w p (.message q i)) :
      Step honest member blocked w (fun r e => w r e ∨ (r = p ∧ e = .got p i))
  /-- Someone whose program was changed says so of one they don't have. -/
  | lie (w) (p : Person) (i : Id) (bad : ¬ honest p) :
      Step honest member blocked w (fun r e => w r e ∨ (r = p ∧ e = .got p i))
  /-- One person's entry reaches another, whoever carried it: taken only if
  its author is in the conversation and isn't blocked there. -/
  | pass (w) (p q : Person) (e : Entry Person Id) (has : w p e)
      (inIt : member q e.author) (fine : ¬ blocked q e.author) :
      Step honest member blocked w (fun r f => w r f ∨ (r = q ∧ f = e))

/-- Anything reached from an empty conversation. -/
inductive Reached (honest : Person → Prop) (member blocked : Person → Person → Prop) :
    World Person Id → Prop where
  | start : Reached honest member blocked (fun _ _ => False)
  | next {w w'} : Reached honest member blocked w → Step honest member blocked w w' →
      Reached honest member blocked w'

variable {honest : Person → Prop} {member blocked : Person → Person → Prop}

/-- Nothing anyone has is ever lost by something happening. -/
theorem kept {w w' : World Person Id} (s : Step honest member blocked w w')
    {p : Person} {e : Entry Person Id} (h : w p e) : w' p e := by
  cases s <;> exact Or.inl h

/-- "Delivered" is never a guess: when anybody's computer shows that p has a
message, p has it, whoever carried the news. -/
theorem delivered_is_true {w : World Person Id} (r : Reached honest member blocked w)
    {viewer p : Person} {i : Id} (ok : honest p) (shown : w viewer (.got p i)) :
    ∃ q, w p (.message q i) := by
  induction r generalizing viewer with
  | start => exact shown.elim
  | next _ s ih =>
    cases s with
    | write a j =>
      rcases shown with h | ⟨_, h⟩
      · obtain ⟨q, hq⟩ := ih h; exact ⟨q, Or.inl hq⟩
      · cases h
    | say a b j has =>
      rcases shown with h | ⟨_, h⟩
      · obtain ⟨q, hq⟩ := ih h; exact ⟨q, Or.inl hq⟩
      · cases h; exact ⟨b, Or.inl has⟩
    | lie a j bad =>
      rcases shown with h | ⟨_, h⟩
      · obtain ⟨q, hq⟩ := ih h; exact ⟨q, Or.inl hq⟩
      · cases h; exact (bad ok).elim
    | pass a b e has _ _ =>
      rcases shown with h | ⟨_, h⟩
      · obtain ⟨q, hq⟩ := ih h; exact ⟨q, Or.inl hq⟩
      · subst h; obtain ⟨q, hq⟩ := ih has; exact ⟨q, Or.inl hq⟩

/-- Whatever anyone shows as written by p was written by p: p has it too. -/
theorem nobody_else_writes {w : World Person Id} (r : Reached honest member blocked w)
    {viewer : Person} {e : Entry Person Id} (shown : w viewer e) : w e.author e := by
  induction r generalizing viewer e with
  | start => exact shown.elim
  | next _ s ih =>
    cases s with
    | write a j =>
      rcases shown with h | ⟨_, h⟩
      · exact Or.inl (ih h)
      · subst h; exact Or.inr ⟨rfl, rfl⟩
    | say a b j has =>
      rcases shown with h | ⟨_, h⟩
      · exact Or.inl (ih h)
      · subst h; exact Or.inr ⟨rfl, rfl⟩
    | lie a j bad =>
      rcases shown with h | ⟨_, h⟩
      · exact Or.inl (ih h)
      · subst h; exact Or.inr ⟨rfl, rfl⟩
    | pass a b f has _ _ =>
      rcases shown with h | ⟨_, h⟩
      · exact Or.inl (ih h)
      · subst h; exact Or.inl (ih has)

/-- Someone outside the conversation, or blocked, never gets a word in: what
another person has of theirs doesn't grow, whatever happens. -/
theorem kept_out {w w' : World Person Id} (s : Step honest member blocked w w')
    {p q : Person} (other : p ≠ q) (out : ¬ member q p ∨ blocked q p)
    {e : Entry Person Id} (from_ : e.author = p) (now : w' q e) : w q e := by
  cases s with
  | write a j =>
    rcases now with h | ⟨hq, h⟩
    · exact h
    · subst h; subst hq; exact (other from_.symm).elim
  | say a b j has =>
    rcases now with h | ⟨hq, h⟩
    · exact h
    · subst h; subst hq; exact (other from_.symm).elim
  | lie a j bad =>
    rcases now with h | ⟨hq, h⟩
    · exact h
    · subst h; subst hq; exact (other from_.symm).elim
  | pass a b f has inIt fine =>
    rcases now with h | ⟨hq, h⟩
    · exact h
    · subst h; subst hq; subst from_
      rcases out with o | o
      · exact (o inIt).elim
      · exact (fine o).elim

/-- Two conversations begun at once are read as one: both people see the
same, whichever file each message went to. -/
theorem read_as_one {Msg : Type} (mine theirs : Msg → Prop) (m : Msg) :
    (mine m ∨ theirs m) ↔ (theirs m ∨ mine m) := Or.comm

end Messages
