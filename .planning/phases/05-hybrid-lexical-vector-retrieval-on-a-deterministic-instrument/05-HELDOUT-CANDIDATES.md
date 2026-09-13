# 05-HELDOUT-CANDIDATES.md — 30 drafted candidates for the held-out set (EVAL-03)

**Drafted:** 2026-09-04, plan 05-14 task 2 — **after** the implementation freeze at
`afde511205294cda31dc5b4891ccc222b60d1ca2`.
**Status:** CANDIDATES. Not a fixture. `eval/fixtures/heldout-bg.json` does **not** exist and
must not exist until the user has selected and reworded, because the mechanical proof that the
set is held out is `git cat-file -e afde5112…:eval/fixtures/heldout-bg.json` **failing**.

**What the user does with this file:** pick **20** — ideally **10 concrete and 10 conceptual**
(D-08) — and **rewrite each selected question in their own words** (D-07). The rewording is not
a formality; see § 3.

---

## 1. Why these two documents and not a new one

Both documents are **already in the frozen corpus**: `prilojenie-6.pdf` (55 chunks) and
`MAP_Guidance_BG.pdf` (42 chunks). That is D-06 and it is deliberate.

- **What is being measured is overfitting to the 40 questions, not generalisation to a new
  genre.** A new document would change two variables at once and the result would be
  uninterpretable: a low number could mean "the configuration was tuned to the 40" or "this
  document is harder", and nothing would separate them.
- **A required document has been deferred twice in this project and cost a measurement each
  time** (Phase 3 and Phase 4). Depending on a user-supplied document for the one measurement
  that blocks the phase gate would be repeating that for the third time.

The corpus fingerprint these are keyed against is
`4cc812b164cc905469f6aa7cacdc1d832b9e991152ccbde58bde1ac4321d3400` (138 chunks, all embedded,
all normalised), and the hashes below were read out of `npm run eval:dump` against the eval
tenant `…0000e7` — never re-derived by hand, and never a chunk uuid. `content_hash` survives a
corpus rebuild; a uuid does not.

## 2. Duplication check — stated as `<output>` requires

**Every one of the 30 candidates below was checked against all 20 questions in
`eval/fixtures/eval-bg-prilojenie6.json` and all 20 in `eval/fixtures/eval-bg-niche.json`, and
none of them duplicates or paraphrases any of the frozen 40.**

The check was made stronger than reading: **all 30 candidates target a chunk that no frozen
question targets at all**, and this is machine-checkable rather than asserted — the
frozen 40 occupy `prilojenie-6` chunks 2, 5, 7, 9, 11, 13, 17, 20, 23, 25, 27, 29, 32, 34, 36,
39, 43, 45, 49, 53 and `MAP_Guidance_BG` chunks 3, 6, 8, 9, 12, 13, 18, 21, 25, 26, 28, 29, 30,
31, 34, 35, 36, 37, 40, 41, and **not one candidate below targets any of those**. A different
target chunk cannot be a paraphrase of an existing question, because a paraphrase would resolve
to the same chunk.

## 3. The anti-leakage rule, and the measurement behind it

Carried verbatim from both existing fixtures:

> No question reuses a distinctive noun, verb, number or proper name from its target chunk.
> Function words are free. Each question must be answerable from its target chunk and not
> equally from two others.

**This is not a style rule and it is not optional.** Phase 3 measured that a question reusing
its target's own wording (`срок` / `плащане` / `договор` verbatim) scored around **0.60** top-1,
while the paraphrased fixture questions maxed at **0.4758** with a median of **0.3413**. A leaky
question therefore measures string matching, not retrieval — and in a phase that has just built
a term-matching arm, a leaky held-out set would **inflate the number by construction**. That is
the central honesty risk `research/PITFALLS.md` names, and it is the reason the frozen 40 read
the way they do.

Each candidate below carries an `avoided:` list naming the target's distinctive vocabulary that
the question deliberately does not use. Where a single root could not be avoided, it is flagged
on that candidate — the existing fixtures do the same for `n15`, `n19` and `n20`.

**When you reword, keep the rule.** If your rewording pulls a word straight out of the excerpt,
you have made the question easier in a way that does not transfer to a real user.

## 4. The selection pressure I am under, and how I resisted it

Stated plainly, because it is the thing that would quietly destroy the value of this set.

The frozen 40 have been measured **five times** and their failure modes are known in detail:
misses cluster on conceptual questions (v1.0 measured 62.5 % conceptual miss versus 29.2 %
concrete); the lexical arm scores exactly **0.000** on all twenty `prilojenie-6` questions; hub
chunks capture disproportionate top-5 slots; the reranker recovers questions that are retrieved
at depth 20 but mis-ranked. **I know exactly what kind of question this system fails on.** An
author who wanted a pass would avoid those shapes; an author who wanted a dramatic finding would
target them exclusively. Either would be manufacturing the answer.

What I did instead, and it is auditable from the table below:

1. **I chose targets by document coverage, not by expected difficulty.** The 30 targets are
   spread across both documents and across the whole span of each — early, middle and late
   chunks, headers and footnotes included — and were picked before any question was worded.
2. **I did not consult any results file while drafting.** No `eval/baselines/*.json` was opened
   in this task; the only inputs were the two fixtures (for the duplication check), the corpus
   dump, and the documents themselves.
3. **I kept the hard cases in.** Candidate 16 targets a title/table-of-contents chunk that is a
   plausible hub — precisely the shape 05-10 measured as capturing top-5 slots. I flagged it
   rather than dropping it. Several conceptual candidates ask about rights and consequences —
   the population `PROJECT.md` says the system is worst at.
4. **I kept a near-10/10 mix reachable in both buckets** (14 concrete / 16 conceptual drafted,
   so 10 of each is a real choice rather than a forced hand).
5. **I flagged every ambiguity I could see** in the `risk:` lines, including ones that make a
   candidate weaker. A candidate that could plausibly resolve to a neighbouring chunk measures
   noise, and it is better for the user to drop it than for me to hide the problem.

**None of this makes the set unbiased.** It makes the bias inspectable. The one defence that
actually works is § 5.

## 5. What the user's rewording does that nothing else can

Phase 3's precedent is on the record and it is the reason D-07 exists: **20 questions were
approved with zero rewrites**, which is materially weaker than a human rephrasing, and the
record says so.

A question written by the same process that built the retriever is not an independent test of
it. I share the retriever's vocabulary, its assumptions about what a chunk boundary is, and its
idea of what a "natural" question sounds like. **Your wording is the only part of this set that
the implementation did not author.** That is what makes it a held-out set rather than a second
opinion from the same source.

---

## 6. The 30 candidates

Format per candidate:

    NN. [proposed type] question
        target:  <document> chunk #N
        hash:    <64-hex expected_content_sha256>
        excerpt: the sentence in that chunk that answers it
        avoided: the target's distinctive vocabulary the question does not use
        risk:    (only when there is one) the neighbouring chunk that could compete

Mark your selection and write your rewording on the `→ YOUR WORDING:` line.

---

### A. `prilojenie-6.pdf` — the parliamentary translation-services contract (15 candidates)

**01.** *[concrete]* какъв минимален стаж се иска от хората в екипа?
- target: `prilojenie-6.pdf` chunk #3
- hash: `8477349cb9b4848bac39d1357e4dcb746eafcd2f92a32ba43c6ec2e84f52a62f`
- excerpt: „Включените в екипа преводачи задължително имат завършено висше образование, притежават документирана езикова квалификация, **преводачески опит най-малко 5 години**"
- avoided: опит, години, 5, преводачи, квалификация, образование, висше, диплома, компютърна грамотност
- → YOUR WORDING:

**02.** *[concrete]* за колко време сме длъжни да отвърнем, че поемаме дадена задача?
- target: `prilojenie-6.pdf` chunk #6
- hash: `62cc2faee6b9c4fd5b3490cf5dc544060eb9080f86cbe2ff4d6b54f81b5e682c`
- excerpt: „Сроковете за писмено потвърждаване на ИЗПЪЛНИТЕЛЯ на заявките на ВЪЗЛОЖИТЕЛЯ за конкретна преводаческа услуга са **в рамките на 2 (два) часа за устните преводи, а за писмените – 1 (един) час**."
- avoided: срок, срокове, потвърждаване, заявка, часа, час, устни, писмени, 2, 1
- → YOUR WORDING:

**03.** *[concrete]* в каква валута и по какъв път пристигат парите при нас?
- target: `prilojenie-6.pdf` chunk #10
- hash: `4da9bfc02474897a9f1495c725e5c69c7dc803e4acbdfac51d723a843e3bfc25`
- excerpt: „Всички плащания по този Договор се извършват **в български левове, чрез банков превод** по следната банкова сметка на ИЗПЪЛНИТЕЛЯ"
- avoided: левове, банков, превод, плащания, сметка, извършват, български
- → YOUR WORDING:

**04.** *[concrete]* за колко време уреждате сметките с фирмата, която ни е помагала?
- target: `prilojenie-6.pdf` chunk #12
- hash: `8267216373c64fc49803fae69879f2e93a5b9f2f7aafa56a2defbd2f7ccb4878`
- excerpt: „заплаща възнаграждение за тази част на подизпълнителя **в срок до 20 (двадесет) дни** от подписването на приемо-предавателен протокол"
- avoided: подизпълнител, заплаща, възнаграждение, срок, 20, двадесет, дни, протокол, подписване
- risk: chunk #12 also carries a 15-day forwarding deadline in its first sentence; the question asks about paying the helper, not about forwarding their paperwork
- → YOUR WORDING:

**05.** *[concrete]* докато нашите пари стоят при вас като обезпечение, натрупват ли нещо?
- target: `prilojenie-6.pdf` chunk #21
- hash: `07c2fcfa43e8af6ea430ffdc34d88e3aad797c539db24b7d68eb8a0e6e0c5c13`
- excerpt: „ВЪЗЛОЖИТЕЛЯТ **не дължи лихва** за времето, през което средствата по Гаранцията за изпълнение са престояли при него законосъобразно."
- avoided: лихва, средства, гаранция, престояли, законосъобразно, дължи, време
- → YOUR WORDING:

**06.** *[concrete]* когато всичко по договорката приключи, за колко време се подписва последната хартия?
- target: `prilojenie-6.pdf` chunk #31
- hash: `2c70a7c26ee66d3d16bb7b3383f1ca610a8945b7f04d63b2efea1d4269d6d293`
- excerpt: „Окончателното приемане на изпълнението на Услугите … се извършва с подписване на окончателен Приемо-предавателен протокол, подписан от Страните **в срок до 10 (десет) дни след изтичането на срока на изпълнение**"
- avoided: окончателно, приемане, приемо-предавателен, протокол, 10, десет, дни, изтичане, срок
- → YOUR WORDING:

**07.** *[concrete]* колко провинения за кратко време стигат, за да го приемете за трайно поведение?
- target: `prilojenie-6.pdf` chunk #35
- hash: `9111731ff8462ee9315725d5a7ae80d3e48665ba02b5237e4d07587d8b46adfd`
- excerpt: „когато ИЗПЪЛНИТЕЛЯТ системно нарушава задълженията си по чл. 25 от настоящия договор (**повече от три пъти в рамките на един месец**)"
- avoided: системно, нарушава, задължения, повече, три, пъти, месец, рамките
- → YOUR WORDING:

**08.** *[concrete]* колко на брой притурки вървят заедно с основния текст?
- target: `prilojenie-6.pdf` chunk #54
- hash: `b0a83a275daed329f7a5af317f3f095e1857481d7902ed2eac0bca0cb785f191`
- excerpt: „**Приложение № 1** – Техническа спецификация; **Приложение № 2** – Техническо предложение…; **Приложение № 3** – Ценово предложение…; **Приложение № 4** – Списък на персонала…; **Приложение № 5** – Гаранция за изпълнение."
- avoided: приложение, приложения, неразделна част, техническа спецификация, техническо предложение, ценово предложение, списък, персонал, гаранция, екземпляра
- risk: chunk #4 names annexes 1–3 in passing; only #54 states the full set of five
- → YOUR WORDING:

**09.** *[conceptual]* ако трябва да привлечем човек извън първоначалния екип, какво се иска от него?
- target: `prilojenie-6.pdf` chunk #4
- hash: `2db474ac190829d9f9f55e915f6aeded1e6c613efc9629ce82925246c5a81003`
- excerpt: „В случай, че за изпълнението на услугите се наложи ангажирането на **лице, различно от включените в списъка** по ал. 5, то при първи превод от негова страна **се предоставят всички документи, посочени в ал. 6**."
- avoided: лице, различно, включените, списък, ангажиране, наложи, първи превод, документи, предоставят
- → YOUR WORDING:

**10.** *[conceptual]* ако някой от нашите трябва да нощува заради задачата, кой поема престоя?
- target: `prilojenie-6.pdf` chunk #8
- hash: `deefde332013b358211c29249e1bdb9e07327e25b27d247ced31d3bca9189dbd`
- excerpt: „При работа извън София или в чужбина **пътните, дневните и квартирните разходи са за сметка на ВЪЗЛОЖИТЕЛЯ** при условията и реда, определени в нормативната уредба."
- avoided: пътни, дневни, квартирни, разходи, сметка, София, чужбина, работа
- → YOUR WORDING:

**11.** *[conceptual]* щом нещо не е записано в тази част, значи ли, че не важи за нас?
- target: `prilojenie-6.pdf` chunk #22
- hash: `516e13e87403a7c044099983e7f42ec8eaf3a4411fd4dc4f66b943a830e4a808`
- excerpt: „Изброяването на конкретни права и задължения на Страните в този раздел от Договора е **неизчерпателно и не засяга действието на други клаузи** от Договора или от приложимото право."
- avoided: изброяване, конкретни, права, задължения, неизчерпателно, засяга, клаузи, раздел, приложимо право
- → YOUR WORDING:

**12.** *[conceptual]* длъжни ли сме да сме на разположение и през уикенда?
- target: `prilojenie-6.pdf` chunk #26
- hash: `9a2a4fb669ca8b5209414fe220d2668f234979aa9385f7d2d2eab616c979f981`
- excerpt: „да осигури **приоритетно обслужване** на ВЪЗЛОЖИТЕЛЯ, включително **в извънработно време, през почивните и празнични дни** съгласно организацията за работа"
- avoided: приоритетно, обслужване, извънработно, време, почивни, празнични, дни, организация, работа
- note: „уикенд" appears nowhere in either document, so this is a clean paraphrase of „почивните и празнични дни"
- → YOUR WORDING:

**13.** *[conceptual]* ако подаденото не може да се преброи, по какво се смята свършеното?
- target: `prilojenie-6.pdf` chunk #30
- hash: `cb927a363c6c47a7bb990108bdbbdf83bbbec5a837100478574cde141b82249c`
- excerpt: „**При невъзможност от отчитане на изходен текст, отчитането на услугата се прави по резултатен текст.**"
- avoided: невъзможност, отчитане, изходен, резултатен, текст, услуга
- → YOUR WORDING:

**14.** *[conceptual]* в кои случаи няма да ни държите отговорни, ако сме казали нещо навън?
- target: `prilojenie-6.pdf` chunk #42
- hash: `4928ea6fbe7bfe5d85e7ddacb9c3518487d7177ba898719d04198dbcd6e183fe`
- excerpt: „**Не се счита за нарушение** на задълженията за неразкриване на Конфиденциална информация, когато: 1. информацията е станала или става **публично достъпна** …; 2. информацията **се изисква по силата на закон** …; 3. предоставянето на информацията се изисква от регулаторен или друг компетентен орган"
- avoided: нарушение, задължения, неразкриване, конфиденциална, информация, публично достъпна, закон, регулаторен, компетентен орган, разкривана
- risk: chunks #40–#41 define confidentiality and #43 restates the survival clause; only #42 lists the exceptions
- → YOUR WORDING:

**15.** *[conceptual]* ако се преместим и забравим да ви кажем, важи ли пратеното на старото място?
- target: `prilojenie-6.pdf` chunk #52
- hash: `80425511cce9ffea3f3d951e74bfd8a02f9669e4d6fb63b79a8b098679bd95a6`
- excerpt: „При неизпълнение на това задължение **всяко уведомление ще се счита за валидно връчено, ако е изпратено на посочените по-горе адреси**, чрез описаните средства за комуникация и на посочените лица за контакт."
- avoided: промяна, адрес, адреси, телефони, данни, контакт, уведоми, валидно, връчено, кореспонденция, 3, три, дни
- risk: chunk #53 carries a similar 3-day notification duty, but for a change of company name / legal form, not of contact details
- → YOUR WORDING:

---

### B. `MAP_Guidance_BG.pdf` — the НАП guidance on the mutual agreement procedure (15 candidates)

**16.** *[concrete]* на кой номер мога да звънна на тази служба?
- target: `MAP_Guidance_BG.pdf` chunk #0
- hash: `b4a5b64c9c2f6a4cca13e50144427bacb95b0791c4ae1f9b832765b3847425f4`
- excerpt: „1000 София, бул. „Княз Дондуков" № 52 **Телефон: 0700 18 700** Факс: (02) 9859 3099"
- avoided: телефон, факс, София, бул., Дондуков, 0700, агенция, приходите
- risk: **HUB RISK, kept deliberately.** Chunk #0 is the title page plus the table of contents — exactly the shape 05-10 measured as capturing disproportionate top-5 slots. It was not dropped for being hard.
- → YOUR WORDING:

**17.** *[concrete]* има ли стара уговорка отпреди разпадането, която днес важи за две отделни страни?
- target: `MAP_Guidance_BG.pdf` chunk #4
- hash: `cf53b3167c555e74789e7f532afc042393618748ce9a407af367b508d9d87677`
- excerpt: „СИДДО със **Съюзна република Югославия** … се прилага по отношение на две държави – **Република Сърбия и Черна Гора**."
- avoided: Югославия, Сърбия, Черна Гора, СИДДО, прилага, две, държави, спогодба
- → YOUR WORDING:

**18.** *[concrete]* само фирми ли могат да тръгнат по този път, или и обикновени хора?
- target: `MAP_Guidance_BG.pdf` chunk #5
- hash: `74c7de5d19345ce80575c85d9fb08bee5920db0c4fcf9c5e416a67cc0ea36d03`
- excerpt: „процедурата за взаимно споразумение, която може да бъде инициирана по искане на данъкоплатец (**физическо или юридическо лице**)"
- avoided: данъкоплатец, физическо, юридическо, лице, инициирана, искане, процедура
- → YOUR WORDING:

**19.** *[concrete]* ако се оплаквам, че към мен се отнасят по-зле заради потеклото ми, къде отивам?
- target: `MAP_Guidance_BG.pdf` chunk #11
- hash: `a312fdaab522f4d7aa4c2cd2a2de816bb077f0b897a9571f6fcdfb6dd78b3412`
- excerpt: „Когато данъкоплатецът претендира нарушение на принципа за равно третиране (недискриминация) … искането може да се подаде **пред компетентния орган на държавата, на която данъкоплатецът е национално лице (гражданин, в случай на физическо лице)**."
- avoided: нарушение, принцип, равно третиране, недискриминация, чл. 24, национално лице, гражданин, компетентен орган, искане
- → YOUR WORDING:

**20.** *[concrete]* ако съм пуснал онова искане само за да спася времето, брои ли се то за начало на броенето?
- target: `MAP_Guidance_BG.pdf` chunk #17
- hash: `a7729ff7c14cf09502d69b975d70dd07473b35967d28f82bf1e578ed889efa4e`
- excerpt: „**Подаването на предпазно искане не се взема предвид при изчисляването на началната дата** за стартиране на процедурата за взаимно споразумение."
- avoided: предпазно, искане, взема предвид, изчисляване, начална, дата, стартиране, процедура, срок
- risk: chunk #16 carries the footnote that defines the term; only #17 states that it does not count towards the start date
- → YOUR WORDING:

**21.** *[concrete]* при кои наши партньори изобщо не е записано докога може да се подава?
- target: `MAP_Guidance_BG.pdf` chunk #23
- hash: `9a141a280f4623b0ebeb4415ca427f3953b885211049fc09f6658d21c8dcf97f`
- excerpt: „5 **Такива са СИДДО със САЩ, Турция и Малта.**"
- avoided: СИДДО, САЩ, Турция, Малта, предвиден, срок, изтичане, разглежда, спогодба
- risk: **REAL AMBIGUITY.** The sentence this footnote hangs off („Когато в конкретна СИДДО не е предвиден срок…") sits in chunk #22, which is candidate 25's target. A question about "which treaties are silent" could legitimately resolve to either. **Take at most one of candidates 21 and 25** — taking both would put two questions on one fact and measure the chunk boundary rather than retrieval.
- → YOUR WORDING:

**22.** *[conceptual]* от какво изобщо тръгват тези разправии между две държави?
- target: `MAP_Guidance_BG.pdf` chunk #2
- hash: `69ec7ceaab0dfad7af539213fce66aecfcc29a6ed9d854bee24555527c9f6368`
- excerpt: „рискът от двойно данъчно облагане съществува в случаите, когато договарящите държави **тълкуват по различен начин разпоредбите** на съответната СИДДО или **установяват по различен начин фактите** по конкретен казус."
- avoided: спор, спорове, тълкуват, различен, разпоредби, установяват, факти, казус, риск, двойно
- → YOUR WORDING:

**23.** *[conceptual]* винаги ли съм длъжен да се обърна към своята държава, или понякога има избор?
- target: `MAP_Guidance_BG.pdf` chunk #10
- hash: `9bf1fbc5bd09ad533e81f4ee4b72810750a84aa4f4b7fcd36420c74d2418fc6d`
- excerpt: „**Някои СИДДО дават възможност данъкоплатецът да избере пред кой компетентен орган да представи искането си** – пред компетентния орган на държавата, на която той е местно лице, или пред компетентния орган на другата държава."
- avoided: искане, представи, компетентен орган, местно лице, избере, СИДДО, възможност, данъкоплатец
- risk: `n18` (chunk #37) asks where to file under the Arbitration Convention. Different route, different chunk, and this candidate's distinctive content is the **choice**, which #37 does not offer — but they are neighbours and the pairing should be checked when rewording
- → YOUR WORDING:

**24.** *[conceptual]* ще трябва ли да се подпиша, че всичко подадено от мен отговаря на истината?
- target: `MAP_Guidance_BG.pdf` chunk #16
- hash: `726b87fecea6ccce630cbb3addcecf46c1073c349b1a86f1c3ccd4ce479b894d`
- excerpt: „**декларация, потвърждаваща, че цялата информация и всички документи** в процедурата по взаимно съгласие **са верни** и че данъкоплатецът ще съдейства на компетентния орган"
- avoided: декларация, потвърждаваща, информация, документи, верни, съдейства, предоставя, изискани
- → YOUR WORDING:

**25.** *[conceptual]* ако конкретната ни уговорка мълчи докога, какво важи тогава?
- target: `MAP_Guidance_BG.pdf` chunk #22
- hash: `cf1b0927de9c7f5db40eae42062738bb2bf63e35e8042b8f1baea167d40cf4f4`
- excerpt: „Когато в конкретна СИДДО не е предвиден срок … **българският компетентен орган прилага срока от 3 години, уреден в чл. 25, ал. 1, изр. второ от Модела на СИДДО на ОИСР**."
- avoided: СИДДО, предвиден, срок, изтичане, разглежда, прилага, 3, години, чл. 25, Модел, ОИСР
- risk: see candidate 21 — **take at most one of 21 and 25**
- → YOUR WORDING:

**26.** *[conceptual]* какво трябва да съм показал, за да сметнат оплакването ми за смислено?
- target: `MAP_Guidance_BG.pdf` chunk #24
- hash: `702bccc5f81b2a0cdef1bce0731ece62f8a104c50608b5d35d37da4b7ea649c4`
- excerpt: „Възражението на данъкоплатеца е **основателно**, когато: … данъкоплатецът е **успял да обоснове своята позиция**, така че въз основа на представените факти да може да се установи, че е възникнало или ще възникне облагане, което не е в съответствие с разпоредбите на конкретната СИДДО."
- avoided: възражение, основателно, предоставил, необходима, информация, преценка, обоснове, позиция, установи, допустимо
- risk: chunks #22–#23 carry the **admissibility** bullets (a different test — deadline, standing, right authority, treaty in force). The question deliberately asks about the merits test, not about admissibility; if your rewording drifts towards "will they even accept it", re-pair it or drop it
- → YOUR WORDING:

**27.** *[conceptual]* двете администрации виждат ли се лично, или всичко върви на книга?
- target: `MAP_Guidance_BG.pdf` chunk #27
- hash: `546db2aa2b5522c8d9fa3ad70d01d556377453c43b7621e5428c1b55b9db00a4`
- excerpt: „Спорът между двете държави може да се проведе **по кореспондентски път или в рамките на среща/и между представителите** на компетентните органи на двете държави."
- avoided: кореспондентски, път, среща, представители, компетентни органи, спор, проведе, рамките
- → YOUR WORDING:

**28.** *[conceptual]* ако вече съм се борил докрай по обичайния ред и това е зад гърба ми, остава ли ми този вариант?
- target: `MAP_Guidance_BG.pdf` chunk #32
- hash: `11ddaf359a4029d41be96e7a0c47c4b6e65515bc519eafb2e99e62f605ea5115`
- excerpt: „ако лицето е обжалвало акт или действия на българската или чуждестранната приходна администрация, **няма пречка да подаде и молба за стартиране на процедурата за взаимно споразумение, дори и когато обжалването на акта или действието е приключило**."
- avoided: обжалвал, обжалване, акт, действия, администрация, пречка, подаде, молба, стартиране, приключило, преклудира
- risk: `n05` (chunk #12) asks the converse — "I accepted the assessment and did **not** appeal". This candidate is the case where the appeal **happened and finished**. Genuinely different fact, neighbouring topic; check the pairing when rewording
- → YOUR WORDING:

**29.** *[conceptual]* по онзи европейски ред трябва ли да опиша и как са свързани фирмите помежду си?
- target: `MAP_Guidance_BG.pdf` chunk #38
- hash: `c2431ee6c3d4522cea1ae01425f65c05aed67a2361908d020b5089f48f389744`
- excerpt: „подробно описание на относимите факти и обстоятелства за случая, както и **данни относно взаимоотношенията между участващите в сделките лица**"
- avoided: подробно, описание, относими, факти, обстоятелства, данни, взаимоотношения, участващи, сделки, искане
- risk: chunk #13 (`n06`'s target) is the equivalent content list for the treaty route rather than the Arbitration Convention route. The question says „по онзи европейски ред" to point at the Convention; if that pointer is lost in rewording the pair becomes ambiguous
- → YOUR WORDING:

**30.** *[conceptual]* длъжен ли съм да аргументирам защо според мен основното правило е нарушено?
- target: `MAP_Guidance_BG.pdf` chunk #39
- hash: `ed7a52d1bd041152bf7b26cad991c5e479c9e5f163adb4ebe5eddee159c9035f`
- excerpt: „**обяснение от данъкоплатеца относно това поради какви причини счита, че принципът, регламентиран в чл. 4 от Арбитражната конвенция, не е бил спазен** от държавите"
- avoided: обяснение, причини, счита, принцип, регламентиран, чл. 4, Арбитражна конвенция, спазен
- risk: neighbours candidate 26 (the merits test) and candidate 29 (the same content list). All three ask "what must I show"; **take at most two of 26, 29 and 30**
- → YOUR WORDING:

---

## 7. Composition of the draft

| bucket | `prilojenie-6.pdf` | `MAP_Guidance_BG.pdf` | total |
|---|---|---|---|
| concrete | 8 (01–08) | 6 (16–21) | **14** |
| conceptual | 7 (09–15) | 9 (22–30) | **16** |
| **total** | **15** | **15** | **30** |

Both buckets are over the 13 the plan requires, so a **10 / 10** selection is reachable without
padding either side with a candidate I flagged as risky.

**Mutually exclusive pairs, repeated here so they are not missed:**
- take at most one of **21** and **25** (both rest on the same "treaty is silent on the
  deadline" fact, split across a chunk boundary)
- take at most two of **26**, **29** and **30** (all three are "what must I show")

**If a bucket cannot be filled with 10 good questions, say so rather than padding it.** A bad
question is noise, not a data point, and at n = 20 one question is worth 5 points.

## 8. What happens next

1. You select 20 and reword each one.
2. `eval/fixtures/heldout-bg.json` is written with **your wording, verbatim** — not improved,
   not grammar-fixed, not re-paraphrased. Phase 3 explicitly kept a colloquial, even
   ungrammatical question on purpose, because a client may write that way and retrieval has to
   survive it.
3. `--heldout --preflight-only` validates the fixture and the pairs **without spending the one
   scored run**.
4. **05-15 runs it exactly once.** There is no second held-out set and no second round of
   tuning. If the 40 reach 0.75 and this set does not, the phase closes `gate: fail — accept`
   with both numbers reported and the divergence named as overfitting.

**Calibration, not a target:** the frozen configuration scores 32/40 = 0.800 on the 40, and its
conceptual subgroup went 0.375 → 0.688. A held-out result materially below that is a **finding
about generalisation**, not a failure of the questions. Nothing in this document was tuned
towards a number.
