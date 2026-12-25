/-
How something said reaches somebody, and what may be claimed about it
(packages/core/src/sync.js, relay-client.js; packages/server).

Two computers pass on what they have whenever they're online together, and
nobody is in charge. An always-on computer is one more computer: it happens
to be online with everybody, and keeps what it's given sealed.

Proved, for any computers, meeting in any order:

* `delivered_iff`: something arrives exactly when a chain of meetings leads
  from somebody who has it, each no earlier than the one before.
* `through_always_on`: so with an always-on computer that both meet, first the
  sender and later the recipient, it arrives, though the two are never online
  together.
* `never_met`: and without one, somebody who meets nobody gets nothing. That's
  why waiting is shown as waiting.
* `honest`: whoever is told that it was delivered is told so truly.
* `sealed_stays_sealed`: a computer that was never given the key can't read
  it, whatever it's passed.
-/

namespace Commonplace.Delivery

abbrev Computer := Nat

/-- Two computers online together for long enough to pass on what they have. -/
structure Meeting where
  a : Computer
  b : Computer

def meet (m : Meeting) (has : Computer → Bool) (c : Computer) : Bool :=
  has c || (c == m.b && has m.a) || (c == m.a && has m.b)

def after (has : Computer → Bool) : List Meeting → Computer → Bool
  | [] => has
  | m :: ms => after (meet m has) ms

/-- A chain of meetings, in the order they happened, from one computer to
another. -/
inductive Path : Computer → List Meeting → Computer → Prop
  | stay {a c : Computer} : a = c → Path a [] c
  | skip {a c : Computer} {m : Meeting} {ms : List Meeting} : Path a ms c → Path a (m :: ms) c
  | there {a c : Computer} {m : Meeting} {ms : List Meeting} : a = m.a → Path m.b ms c → Path a (m :: ms) c
  | back {a c : Computer} {m : Meeting} {ms : List Meeting} : a = m.b → Path m.a ms c → Path a (m :: ms) c

theorem meet_true {m : Meeting} {has : Computer → Bool} {c : Computer} :
    meet m has c = true ↔ has c = true ∨ (c = m.b ∧ has m.a = true) ∨ (c = m.a ∧ has m.b = true) := by
  simp [meet, or_assoc]

theorem delivered_iff {ms : List Meeting} {has : Computer → Bool} {c : Computer} :
    after has ms c = true ↔ ∃ a, has a = true ∧ Path a ms c := by
  induction ms generalizing has with
  | nil =>
    constructor
    · intro h
      exact ⟨c, h, .stay rfl⟩
    · rintro ⟨a, ha, p⟩
      cases p with
      | stay h => exact h ▸ ha
  | cons m ms ih =>
    simp only [after]
    rw [ih]
    constructor
    · rintro ⟨a, ha, p⟩
      rcases meet_true.mp ha with h | ⟨h, h'⟩ | ⟨h, h'⟩
      · exact ⟨a, h, .skip p⟩
      · exact ⟨m.a, h', .there rfl (h ▸ p)⟩
      · exact ⟨m.b, h', .back rfl (h ▸ p)⟩
    · rintro ⟨a, ha, p⟩
      cases p with
      | skip p => exact ⟨a, meet_true.mpr (.inl ha), p⟩
      | there h p => exact ⟨m.b, meet_true.mpr (.inr (.inl ⟨rfl, h ▸ ha⟩)), p⟩
      | back h p => exact ⟨m.a, meet_true.mpr (.inr (.inr ⟨rfl, h ▸ ha⟩)), p⟩

theorem Path.wait {a c : Computer} {ms : List Meeting} (p : Path a ms c) (before : List Meeting) :
    Path a (before ++ ms) c := by
  induction before with
  | nil => exact p
  | cons _ _ ih => exact .skip ih

theorem Path.rest (c : Computer) (ms : List Meeting) : Path c ms c := by
  induction ms with
  | nil => exact .stay rfl
  | cons _ _ ih => exact .skip ih

theorem through_always_on {has : Computer → Bool} {sender always recipient : Computer}
    (before between later : List Meeting) (h : has sender = true) :
    after has (before ++ ⟨sender, always⟩ :: (between ++ ⟨always, recipient⟩ :: later)) recipient = true := by
  have second : Path always (between ++ ⟨always, recipient⟩ :: later) recipient :=
    Path.wait (.there (m := ⟨always, recipient⟩) rfl (Path.rest recipient later)) between
  have first : Path sender (⟨sender, always⟩ :: (between ++ ⟨always, recipient⟩ :: later)) recipient :=
    .there (m := ⟨sender, always⟩) rfl second
  exact delivered_iff.mpr ⟨sender, h, Path.wait first before⟩

theorem never_met {has : Computer → Bool} {c : Computer} {ms : List Meeting}
    (h : has c = false) (alone : ∀ m ∈ ms, m.a ≠ c ∧ m.b ≠ c) : after has ms c = false := by
  induction ms generalizing has with
  | nil => exact h
  | cons m ms ih =>
    simp only [after]
    have hm := alone m (List.mem_cons_self ..)
    apply ih
    · cases hc : meet m has c with
      | false => rfl
      | true =>
        rcases meet_true.mp hc with h' | ⟨h', _⟩ | ⟨h', _⟩
        · rw [h] at h'
          exact absurd h' (by decide)
        · exact absurd h'.symm hm.2
        · exact absurd h'.symm hm.1
    · intro x hx
      exact alone x (List.mem_cons_of_mem _ hx)

/-! ### What may be claimed -/

/-- Who has it, and who has been told that `to` has it. -/
structure State where
  has : Computer → Bool
  told : Computer → Bool

/-- A meeting passes on both. That it arrived is said by `to` alone, once it
has. -/
def step (to : Computer) (s : State) (m : Meeting) : State :=
  { has := meet m s.has
    told := fun c => meet m s.told c || (c == to && meet m s.has to) }

def run (to : Computer) (s : State) (ms : List Meeting) : State := ms.foldl (step to) s

def Honest (to : Computer) (s : State) : Prop := ∀ c, s.told c = true → s.has to = true

theorem honest_step {to : Computer} {s : State} (h : Honest to s) (m : Meeting) :
    Honest to (step to s m) := by
  intro c hc
  simp only [step, Bool.or_eq_true, Bool.and_eq_true] at hc ⊢
  rcases hc with hc | ⟨_, hc⟩
  · apply meet_true.mpr
    rcases meet_true.mp hc with h' | ⟨_, h'⟩ | ⟨_, h'⟩
    · exact .inl (h _ h')
    · exact .inl (h _ h')
    · exact .inl (h _ h')
  · exact hc

theorem honest {to : Computer} {s : State} (h : Honest to s) (ms : List Meeting) :
    Honest to (run to s ms) := by
  induction ms generalizing s with
  | nil => exact h
  | cons m ms ih => exact ih (honest_step h m)

/-! ### What an always-on computer can read -/

/-- It reads what it has if it has the key too; meetings pass on what's
sealed, and never the key. -/
def reads (key has : Computer → Bool) (c : Computer) : Bool := key c && has c

theorem sealed_stays_sealed {key has : Computer → Bool} {c : Computer} (ms : List Meeting)
    (h : key c = false) : reads key (after has ms) c = false := by
  simp [reads, h]

end Commonplace.Delivery
