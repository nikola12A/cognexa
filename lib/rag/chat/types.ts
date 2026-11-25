/**
 * The shared chat contract: the shapes the route handler writes and the client reads.
 *
 * Pure types. Nothing here imports a runtime module and nothing here is guarded for
 * the server, so a client component may `import type { Citation, ChatMessage }` from
 * this path — the import is erased at compile time and pulls nothing into the bundle.
 */
import type { UIMessage } from 'ai';
import type { RelevanceReason } from '../retrieve/relevance';

/**
 * One retrieved chunk, made citable.
 *
 * `chunks.id` is the identifier that travels the whole way (ARCHITECTURE
 * "Citations End-to-End"): database -> the retrieval function's chunk_id ->
 * RetrievedChunk.chunkId
 * -> Citation.chunkId -> the stream's source-document part. The MODEL only ever sees
 * `ordinal`. Models mangle uuids and a mangled uuid is an unresolvable citation, while
 * an ordinal outside 1..N is trivially detectable — which is the hallucination guard.
 *
 * There is deliberately NO retrieval-score field. Two independent recorded reasons:
 * REQUIREMENTS Out of Scope bans numeric confidence in the product, and the scores are
 * not comparable across question languages (BG queries score 0.30-0.49 against
 * anything, EN queries 0.11-0.33), so one displayed number would mean two things.
 * The score stays on /search, which is an operator tool. Leaving the field off the
 * TYPE is what makes rendering it impossible rather than merely discouraged.
 */
export type Citation = {
  ordinal: number;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  /**
   * SCOPE-13. WHOSE document this excerpt came from.
   *
   * A title alone cannot answer the question the phase exists to make answerable. Two
   * clients both have a „Договор за услуги" and both chips read identically, so a chip
   * naming only the file is exactly as reassuring when retrieval reached the wrong
   * client as when it reached the right one. The client name is what makes a
   * cross-client leak legible at the point of evidence rather than only in the badge
   * above the turn.
   *
   * A firm-wide document carries the sentinel client's own name here rather than a null
   * or an empty string, because that row is REAL data — which is why no component needs
   * a special case for the shared tier.
   */
  clientId: string;
  clientName: string;
  chunkIndex: number;
  headingPath: string | null;
  pageFrom: number | null;
  pageTo: number | null;
  /** The FULL chunks.content, verbatim. Never the synthetic heading-prefixed string
   *  that was embedded (Phase 3 D-05/D-06), and never truncated here: the chip
   *  truncates to CITATION_SNIPPET_MAX_CHARS in JavaScript so „Покажи цялата" needs
   *  no second request. Eight chunks of ~1100 chars is ~9 KB of SSE, and it arrives
   *  before the first token anyway. */
  snippet: string;
};

/**
 * The typed UI message for /api/chat. Declaring the generics is what makes
 * `writer.write(...)` type-checked on the server AND `part.data` typed on the client.
 * A bare `UIMessage` gives neither, and the two text-delta shapes (`TextStreamPart.text`
 * vs `UIMessageChunk.delta`) then stop being a compile error.
 */
export type ChatMessage = UIMessage<
  { generation: 'skipped' | 'ran' },
  {
    citations: Citation[];
    /**
     * WHICH gate refused, and — for gate 1 since 05-12 — WHY.
     *
     * `reason` is `judgeRelevance`'s verdict reason and is MACHINE-READABLE ONLY. The
     * UI must not branch on it: `RefusalCard` renders identically for both gates by a
     * deliberate rule (04-UI-SPEC), because the user must not be able to tell whether
     * retrieval came back empty or the model abstained. This field exists so a
     * verification script and a log line can, which is the distinction `REFUSE-04`
     * turns on. Optional because gate 2 has no relevance verdict to report.
     */
    refusal: { gate: 'no-match' | 'abstained'; reason?: RelevanceReason };
    /**
     * SCOPE-11 / SCOPE-12. What this turn was ALLOWED to search, written by the route
     * before anything else and therefore present on an answered turn and a refused one
     * alike.
     *
     * IT TRAVELS ON THE STREAM RATHER THAN BEING REMEMBERED BY THE CLIENT, and that is
     * the whole design. The client could capture what it believes it sent, but "what the
     * picker held when I built the body" is one round trip away from "what the server
     * actually searched" — and the failure that gap produces is a badge that says the
     * right thing about a search that did the wrong thing, which is worse than no badge.
     * The server is the only party that knows.
     *
     * Being a PER-TURN part is the other half: changing the picker afterwards cannot
     * retro-label turns already on screen, because each turn carries its own copy.
     *
     * `null` is the firm-wide tier — a distinct value, never an empty string, so an
     * absent selection and a name that failed to load stay distinguishable.
     *
     * NOT `transient`, unlike `stage`: a badge that vanished once the turn finished
     * would defeat the requirement, which is about reading the transcript later.
     */
    scope: { clientName: string | null };
    stage: { stage: 'retrieving' | 'generating' };
    /**
     * The warehouse pages the model's read-only tools consulted for this turn, as
     * chips linking to them. Warehouse facts carry no [n] marker — those stay reserved
     * for document excerpts — so this list is their provenance.
     */
    warehouse: { sources: { label: string; href: string }[] };
  }
>;
