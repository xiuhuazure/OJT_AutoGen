# Weekly documents

```mermaid
flowchart LR
  A[attendance_records] --> DTR[DTR weekly/monthly/complete\nDOCX · PDF · XLSX]
  L[daily_logs approved narratives] --> J[Weekly Training Journal]
  F[daily_activities facts] --> AR[Accomplishment Report]
  F --> SYN[weekly synthesis]
  L --> SYN
  SYN --> R[reflection draft] --> J
  SYN --> DG[digest draft] --> OP[One-Page Summary]
  EV[captioned evidence] --> J
  EV --> OP
  R -.student edits kept.-> J
  subgraph export
    J & OP & DTR & AR --> V[_vNNN files + document_versions\nsource fingerprint]
  end
```
