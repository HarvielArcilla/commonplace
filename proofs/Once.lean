/-
Mail that goes once (apps/desktop/src/mail-send.js, packages/mail/src/drafts.js).

A message is sent by one computer, the one signed in to the mailbox. Asked to,
it's waiting; then going, while it's handed to the mail server; and then sent,
refused, or, when the line went dead before the server answered or the app was
closed in the middle, unsure: it may have gone or not, and only a person can
say to send it again. Proved: however often the app is closed, comes back, or
hears nothing, the message has never been handed over more times than somebody
asked for it (`never_more`), so asked for once it goes at most once
(`at_most_once`).
-/

namespace Commonplace.Once

inductive State | draft | waiting | going | sent | failed | unsure

structure Mail where
  state : State
  asked : Nat  -- how often somebody pressed Send
  handed : Nat -- how often a mail server has taken it

inductive Step : Mail → Mail → Prop
  | ask {a h : Nat} : Step ⟨.draft, a, h⟩ ⟨.waiting, a + 1, h⟩
  | askAfterNo {a h : Nat} : Step ⟨.failed, a, h⟩ ⟨.waiting, a + 1, h⟩
  | askAnyway {a h : Nat} : Step ⟨.unsure, a, h⟩ ⟨.waiting, a + 1, h⟩
  | takeBack {a h : Nat} : Step ⟨.waiting, a, h⟩ ⟨.draft, a, h⟩
  | begin {a h : Nat} : Step ⟨.waiting, a, h⟩ ⟨.going, a, h⟩
  | taken {a h : Nat} : Step ⟨.going, a, h⟩ ⟨.sent, a, h + 1⟩
  | refused {a h : Nat} : Step ⟨.going, a, h⟩ ⟨.failed, a, h⟩
  /-- No answer, or the app was closed: the server has it, -/
  | lostTaken {a h : Nat} : Step ⟨.going, a, h⟩ ⟨.unsure, a, h + 1⟩
  /-- or it hasn't. -/
  | lostNot {a h : Nat} : Step ⟨.going, a, h⟩ ⟨.unsure, a, h⟩

inductive Reach : Mail → Prop
  | start : Reach ⟨.draft, 0, 0⟩
  | step {m n : Mail} : Reach m → Step m n → Reach n

/-- Still to be handed over, for what's been asked. -/
def owed : State → Nat
  | .waiting => 1
  | .going => 1
  | _ => 0

theorem owed_fits {m : Mail} (r : Reach m) : m.handed + owed m.state ≤ m.asked := by
  induction r with
  | start => simp [owed]
  | step _ s ih => cases s <;> simp only [owed] at ih ⊢ <;> omega

theorem never_more {m : Mail} (r : Reach m) : m.handed ≤ m.asked := by
  have := owed_fits r
  omega

theorem at_most_once {m : Mail} (r : Reach m) (h : m.asked = 1) : m.handed ≤ 1 := by
  have := never_more r
  omega

end Commonplace.Once
