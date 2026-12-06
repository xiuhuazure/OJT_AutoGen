# Daily workflow

```mermaid
stateDiagram-v2
  [*] --> NotRecorded
  NotRecorded --> AttendanceSaved: Save attendance (hours calculated)
  AttendanceSaved --> NoteWritten: quick note (autosaved)
  NoteWritten --> Drafted: Organize into journal (offline or AI)
  Drafted --> InReview: student edits / rewrite helpers
  InReview --> Confirmed: Confirm day (validations pass) → snapshot vNNN
  Drafted --> Confirmed
  Confirmed --> InReview: Reopen (reason logged) / edit facts
  Confirmed --> IncludedInWeek: Close week & export
  NotRecorded --> Blocked: calendar block (holiday/leave/closure)
  Blocked --> AttendanceSaved: worked anyway (override reason required)
```
