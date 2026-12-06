# Reminder evaluation

```mermaid
flowchart TD
  T[tick every 60 s] --> C{OJT active today?}
  C -- no --> X[skip: outside period]
  C -- yes --> B{Blocked day?\nholiday / leave / closure}
  B -- yes --> Xb[blocked_non_working_day]
  B -- no --> Q{Quiet hours?}
  Q -- yes --> Xq[defer]
  Q -- no --> D{Already delivered\nand snooze not ended?}
  D -- yes --> Xd[duplicate]
  D -- no --> S{Snoozed?}
  S -- yes --> Xs[wait]
  S -- no --> I[in-app shown]
  I --> N[desktop notification]
  I --> E{email enabled + consent\n+ configured?}
  E -- yes --> EQ[queue one digest email\nretry 5/15/60/240 min]
  OFF[app was closed] --> CU[single catch-up summary]
```
