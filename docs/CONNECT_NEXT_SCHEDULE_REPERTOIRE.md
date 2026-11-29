# Connect → MusicScale: Next Schedule Repertoire Read

This vertical extends the existing authenticated read boundary without moving MusicScale domain ownership into Connect.

## Route

`GET /api/v1/connect/next-schedule/repertoire`

Required transport evidence:

- Firebase bearer (standard Authorization or the existing Connect fallback header);
- `X-Organization-Id`;
- optional locale via `Accept-Language`.

MusicScale independently resolves identity and organization authorization, requires both `scales.read` and `songs.read`, finds the next schedule actually assigned to the caller, and then reads only the songs referenced by that schedule.

## Response

The response contains the assigned schedule reference plus an ordered repertoire projection:

- song id/order;
- title and artist;
- canonical/source key;
- per-scale scheduled key override;
- effective BPM;
- whether chords and lyrics exist.

Raw chord/lyric text is intentionally not returned in this slice. The canonical deep link opens the assigned scale in MusicScale.

The boundary is read-only, tenant-scoped, audited server-side and never trusts roles/capabilities supplied by Connect as authority.

## Calendar scope for the WhatsApp Assist

The schedule, repertoire and attendance endpoints accept the optional
`X-Connect-Schedule-Scope` header with `today`, `tomorrow`, `weekday:0` through
`weekday:6` (Sunday first, nearest matching day including today), or an ISO
calendar date. Relative days use the scale timezone, with São Paulo as the
fallback for legacy scales. Authentication, assignment and tenant filtering
remain mandatory. The successful response echoes `scope`; Connect verifies it
so an older server cannot accidentally answer with the next schedule.

The schedule endpoint lists up to ten assigned schedules for the day, including
completed services and excluding drafts/cancellations. For a day with multiple
assigned scales the repertoire and attendance endpoints return a conflict so the
caller can select a specific scale in the app. When the header is absent, the
existing next-scale response and behavior apply.
