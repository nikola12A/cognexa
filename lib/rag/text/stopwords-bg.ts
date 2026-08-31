/**
 * LEX-07 — the stop-word lists the lexical arm filters through, committed as repository
 * DATA rather than pulled from a runtime dependency.
 *
 * WHY THE LISTS ARE LOAD-BEARING RATHER THAN DECORATION. The lexical arm joins its terms
 * with OR, not AND — a paraphrased question whose one distinctive term is absent from
 * every chunk would match nothing under AND, and that is exactly the population the arm
 * exists to help. Under OR, one unstripped `на` matches every chunk in the corpus and
 * `ts_rank_cd`, which has no inverse-document-frequency component at all, ranks on that.
 * Adding or removing an entry in this file is a retrieval change, not a data tidy-up.
 *
 * WHY DATA AND NOT A DEPENDENCY. These are static strings that have not moved in years.
 * A runtime dependency would put a moving part under the one thing in this phase that
 * must not move, and LEX-07 asks for a committed list.
 *
 * WHY AN ENGLISH LIST LIVES IN A FILE NAMED FOR BULGARIAN. The corpus is mixed: six
 * documents, of which three are English. `to_tsvector('simple', …)` applies no stop-word
 * dictionary in either language, so an English chunk with no English list is matched by
 * `the`, `and`, `for` and `you` on every OR-joined query. The file is named for the
 * requirement's primary language and holds both, rather than splitting one concept
 * across two modules.
 *
 * PROVENANCE — Bulgarian. The complete contents of `stopwords-bg.json` from the npm
 * package `stopwords-bg`, version 0.3.0 (the stopwords-iso family), sorted with
 * `localeCompare('bg')` and otherwise unedited — including `'т.н.'`, which can never
 * match a produced token because the tokeniser splits on the dots, and which is kept so
 * this array stays a faithful copy rather than an edited one.
 *
 *   MIT License. Copyright (c) 2016 Gene Diaz <genediazjr@gmail.com>
 *   https://github.com/stopwords-iso/stopwords-bg
 *
 * PROVENANCE — English. The complete `eng` list from the npm package `stopword`, version
 * 3.1.5, sorted by code point and otherwise unedited. 108 function words and no content
 * words.
 *
 *   MIT License. Copyright (c) 2015-2022 Fergus McDowall (the package);
 *   the list itself Copyright (c) 2011 Chris Umbel, MIT, via `natural`.
 *   https://github.com/fergiemcdowall/stopword
 *
 * WHY THE CONSERVATIVE ENGLISH LIST AND NOT THE COMPREHENSIVE ONE. `stopwords-en@0.3.0`
 * (the stopwords-iso sibling of the Bulgarian list above) carries 1298 entries and
 * includes `information`, `state`, `order`, `number`, `use`, `work` and `year` — all of
 * which are content words in a tax or contract document. Measured on this corpus, it
 * would delete `information` (document frequency 0.222) from the arm. The 108-term list
 * is the conservative choice on purpose. Its known gaps — `not`, `will`, `when`, `may`,
 * `does`, `during`, `until`, `off`, `down`, `once`, `again`, `why`, `own`, `just` — are
 * recorded in `05-05-SUMMARY.md` together with the measurement that explains why the
 * corpus-derived pass below did not close them.
 */

/** Vendored, unedited. See the Bulgarian provenance note above for licence and attribution. */
export const STOPWORDS_BG_VENDORED: readonly string[] = [
  'а', 'автентичен', 'аз', 'ако', 'ала', 'бе', 'без', 'беше', 'би', 'бивш', 'бивша', 'бившо',
  'бил', 'била', 'били', 'било', 'благодаря', 'близо', 'бъдат', 'бъде', 'бяха', 'в', 'вас',
  'ваш', 'ваша', 'вероятно', 'вече', 'взема', 'ви', 'вие', 'винаги', 'внимава', 'време', 'все',
  'всеки', 'всички', 'всичко', 'всяка', 'във', 'въпреки', 'върху', 'г', 'ги', 'главен',
  'главна', 'главно', 'глас', 'го', 'година', 'години', 'годишен', 'д', 'да', 'дали', 'два',
  'двама', 'двамата', 'две', 'двете', 'ден', 'днес', 'дни', 'до', 'добра', 'добре', 'добро',
  'добър', 'докато', 'докога', 'дори', 'досега', 'доста', 'друг', 'друга', 'други', 'е',
  'евтин', 'едва', 'един', 'една', 'еднаква', 'еднакви', 'еднакъв', 'едно', 'екип', 'ето',
  'живот', 'за', 'забавям', 'зад', 'заедно', 'заради', 'засега', 'заспал', 'затова', 'защо',
  'защото', 'и', 'из', 'или', 'им', 'има', 'имат', 'иска', 'й', 'каза', 'как', 'каква',
  'какво', 'както', 'какъв', 'като', 'кога', 'когато', 'което', 'които', 'кой', 'който',
  'колко', 'която', 'къде', 'където', 'към', 'лесен', 'лесно', 'ли', 'лош', 'м', 'май',
  'малко', 'ме', 'между', 'мек', 'мен', 'месец', 'ми', 'много', 'мнозина', 'мога', 'могат',
  'може', 'мокър', 'моля', 'момента', 'му', 'н', 'на', 'над', 'назад', 'най', 'направи',
  'напред', 'например', 'нас', 'не', 'него', 'нещо', 'нея', 'ни', 'ние', 'никой', 'нито',
  'нищо', 'но', 'нов', 'нова', 'нови', 'новина', 'някои', 'някой', 'няколко', 'няма', 'обаче',
  'около', 'освен', 'особено', 'от', 'отгоре', 'отново', 'още', 'пак', 'по', 'повече',
  'повечето', 'под', 'поне', 'поради', 'после', 'почти', 'прави', 'пред', 'преди', 'през',
  'при', 'пък', 'първата', 'първи', 'първо', 'пъти', 'равен', 'равна', 'с', 'са', 'сам',
  'само', 'се', 'сега', 'си', 'син', 'скоро', 'след', 'следващ', 'сме', 'смях', 'според',
  'сред', 'срещу', 'сте', 'съм', 'със', 'също', 'т', 'т.н.', 'тази', 'така', 'такива', 'такъв',
  'там', 'твой', 'те', 'тези', 'ти', 'то', 'това', 'тогава', 'този', 'той', 'толкова', 'точно',
  'три', 'трябва', 'тук', 'тъй', 'тя', 'тях', 'у', 'утре', 'харесва', 'хиляди', 'ч', 'часа',
  'че', 'често', 'чрез', 'ще', 'щом', 'юмрук', 'я', 'як',
];

/** Vendored, unedited. See the English provenance note above for licence and attribution. */
export const STOPWORDS_EN_VENDORED: readonly string[] = [
  'a', 'about', 'after', 'all', 'also', 'am', 'an', 'and', 'another', 'any', 'are', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'between', 'both', 'but', 'by', 'came', 'can',
  'come', 'could', 'did', 'do', 'each', 'for', 'from', 'get', 'got', 'had', 'has', 'have',
  'he', 'her', 'here', 'him', 'himself', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it',
  'like', 'make', 'many', 'me', 'might', 'more', 'most', 'much', 'must', 'my', 'never', 'now',
  'of', 'on', 'only', 'or', 'other', 'our', 'out', 'over', 'said', 'same', 'should', 'since',
  'some', 'still', 'such', 'take', 'than', 'that', 'the', 'their', 'them', 'then', 'there',
  'these', 'they', 'this', 'those', 'through', 'to', 'too', 'under', 'up', 'very', 'was',
  'way', 'we', 'well', 'were', 'what', 'where', 'which', 'while', 'who', 'with', 'would',
  'you', 'your',
];

/**
 * GENERATED by `npm run lexical:stopwords`. Do not hand-edit — the script rewrites the
 * whole array and the hash below together, sorted by code point so the file is a function
 * of WHICH terms were selected and never of their ranking or of the day it was run.
 *
 * IT IS EMPTY BECAUSE THAT WAS MEASURED, NOT BECAUSE THE PASS WAS SKIPPED. Run against
 * the eval tenant on 2026-08-30 — 6 documents, 144 chunks, 4070 distinct tokens of at
 * least three characters — the highest document frequency of any token not already in a
 * vendored list above is **0.333 (`договора`)**, and the auto-add band declared in
 * `lib/rag/config.ts` is `[LEXICAL_STOPWORD_MIN_DF, LEXICAL_STOPWORD_FLAG_DF]` =
 * `[0.40, 0.50]`. Nothing reached the floor, so nothing was added.
 *
 * The ranked table is the finding, and it is why the floor is where it is:
 *
 *     0.333 договора      0.285 and           0.257 споразумение   0.236 tax
 *     0.319 срок          0.278 for           0.250 възложителя    0.236 изпълнение
 *     0.278 you           0.271 the           0.250 are            0.229 взаимно
 *     0.264 договор       0.271 your          0.236 from           0.222 information
 *     0.222 not           0.215 have          0.208 изпълнението   0.208 страна
 *     0.201 may           0.194 income        0.194 информация     0.194 сиддо
 *
 * Document frequency alone cannot separate a function word from a domain term in a corpus
 * this small and this mixed. `not` (0.222) and `may` (0.201) are English function words
 * the conservative vendored list misses; `сиддо` (0.194) and `страна` (0.208) sit in the
 * same band and are the most discriminative terms in the tax document. A "top 150 by
 * document frequency" rule with no floor would have deleted `договор`, `договора`, `срок`,
 * `изпълнителя`, `възложителя`, `споразумение`, `сиддо`, `облагане` and `процедура` from
 * the lexical arm — the entire domain vocabulary, including the head noun of the product's
 * own shipped example question, „Какъв е срокът на договора?".
 *
 * This is a property of corpus size and language mix, not a defect in the pass. The pass is
 * committed and ready: if the corpus grows to the point where function words separate by
 * frequency, re-running it fills this array.
 */
export const STOPWORDS_BG_CORPUS: readonly string[] = [
];

/** The Bulgarian half: vendored plus whatever the corpus pass contributed. */
export const STOPWORDS_BG: ReadonlySet<string> = new Set([
  ...STOPWORDS_BG_VENDORED,
  ...STOPWORDS_BG_CORPUS,
]);

/** Every term the normaliser filters through, in both languages. This is the set
 *  `normalizeForLexical` consults; `STOPWORDS_BG` alone would leave English chunks
 *  matched by `the` on every query. */
export const STOPWORDS_LEXICAL: ReadonlySet<string> = new Set([
  ...STOPWORDS_BG,
  ...STOPWORDS_EN_VENDORED,
]);

/**
 * GENERATED — sha256 of the sorted union, one term per line, utf8.
 *
 * It hashes `STOPWORDS_LEXICAL`, i.e. EVERY term the normaliser filters through, not only
 * the Bulgarian half the constant is named for: a stamp that moved when one language's
 * list changed and stayed still when the other's did would be worse than no stamp. The
 * name is retained because `LEXICAL_STOPWORDS_SHA256` in `lib/rag/config.ts` re-exports it
 * into the config stamp under a language-neutral name.
 *
 * `tests/lexical.test.mjs` recomputes it from the exported set, so a stale value fails
 * `npm test` rather than travelling silently into a results file.
 */
export const STOPWORDS_BG_SHA256 = '6c6e98181d584cbd1cfa5d8dd912903afdba12407abe142f652dd9b948190329';
