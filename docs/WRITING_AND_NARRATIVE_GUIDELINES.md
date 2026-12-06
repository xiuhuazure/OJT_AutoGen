# Writing and Narrative Guidelines

## Voice

* First person, past tense, formal academic register: "I updated the navigation bar so that it
  collapsed correctly on small screens."
* Prose paragraphs, not label lists. A daily entry never reads "Task: … Tools: … Output: …".
* Varied openings within a week. The composer avoids repeating the first words of other days.

## Integrity rules (enforced by code, not only by guidance)

1. **Only what the student recorded.** The offline composer uses the note and the extracted
   facts, nothing else. AI prompts carry the same rule, and `unsupportedTerms()` flags words in a
   narrative that do not appear in the source notes (for example, a technology never mentioned).
2. **No invented feedback, signatures, attendance, company facts, or reflections.** Missing
   information becomes a visible placeholder such as
   `[Describe … — not recorded in your daily log.]`, which blocks approval.
3. **Hours and dates never come from AI.**
4. **Every generated text is a draft.** Confirmation is a separate student action, and the
   original note, the generated draft, and the edit are stored separately.

## Quality checks (`services/narrative/quality.ts`)

| Code | Meaning |
|---|---|
| `label_style`, `bullets` | reads like a form or a list instead of prose |
| `too_short`, `empty` | too little content for the chosen detail level |
| `repeated_opening`, `copied_paragraph` | the same opening, or a near-copy of another day in the week |
| `generic_filler` | stock phrases without specifics ("gained valuable experience") |
| `unsupported_praise`, `unsupported_detail` | praise or details (tools, names) not found in the day's records |
| `present_tense`, `not_first_person`, `casual` | voice and register problems |

## Rewrite helpers (offline)

*More concise*, *More natural*, *Add detail from my facts* (only from the structured facts),
*Smoother transitions*, and *Restore my wording*. None of them adds new information.

## Weekly and final synthesis

Weekly reflections and Narrative Report chapters are composed from confirmed records. Sections
that require personal judgment (acknowledgement, why I chose this company, reflections,
recommendations) show guided questions and are written by the student.
