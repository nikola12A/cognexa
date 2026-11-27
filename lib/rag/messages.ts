/** User-facing failure copy for the extraction pipeline (D-17). Bulgarian, because
 *  DocumentList and StatusPill render these verbatim. Each states the cause AND the
 *  next step. Phase 1's English messages are deliberately left alone — retranslating
 *  them is out of scope and would invalidate tests/paths.test.mjs. Known todo. */
export const MESSAGES = {
  noTextLayer:
    'Не е открит текстов слой — този PDF изглежда е сканиран. Опитайте с файл, в който текстът може да се маркира.',
  emptyDocument:
    'Файлът не съдържа достатъчно четим текст. Проверете дали не е празен и опитайте отново.',
  mojibake:
    'Текстът е извлечен с повредена кодировка (нечетими знаци). Запишете файла отново в UTF-8 и го качете пак.',
  unsupportedType:
    'Този тип файл не се поддържа за извличане на текст. Поддържат се PDF, DOCX, TXT и Markdown.',
  pdfUnreadable:
    'PDF файлът не може да бъде прочетен — възможно е да е повреден или защитен с парола.',
  docxUnreadable: 'DOCX файлът не може да бъде прочетен — възможно е да е повреден.',
  downloadFailed: 'Файлът не може да бъде изтеглен от хранилището. Опитайте пак след малко.',
  alreadyProcessing: 'Документът вече се обработва. Изчакайте да приключи.',
  chunkWriteFailed: 'Частите на документа не можаха да бъдат записани. Натиснете „Опитай пак“.',
  processingFailed: 'Обработката се провали по неизвестна причина. Натиснете „Опитай пак“.',
  embeddingFailed:
    'Векторизацията на текста се провали — услугата за embeddings не отговори коректно. Натиснете „Опитай пак“.',
  embeddingKeyMissing:
    'Липсва ключ за услугата за embeddings (OPENAI_API_KEY). Настройте го и опитайте пак.',
  embeddingChunkTooLarge:
    'Част от документа е твърде дълга за векторизация. Обработката е спряна — преобработете документа.',
  searchEmptyQuery: 'Въведете въпрос, преди да търсите.',
  searchFailed: 'Търсенето се провали. Опитайте отново след малко.',
  // ---- Phase 4: chat, citations, refusal (04-UI-SPEC Copywriting Contract) ----
  chatComposerPlaceholder: 'Задайте въпрос към вашите документи…',
  chatComposerPlaceholderNoDocs: 'Попитайте за склада — наличности, срокове, заявки…',
  chatSubmit: 'Задай въпрос',
  chatSubmitBusy: 'Отговарям…',
  chatStageRetrieving: 'Търся в документите…',
  chatStageGenerating: 'Подготвям отговора…',
  chatStageDone: 'Отговорът е готов.',
  chatEmptyNoDocsTitle: 'Попитайте за склада',
  chatEmptyNoDocsBody:
    'Документи още няма, но можете да питате за склада. След като се качат документи, чатът отговаря и от тях.',
  chatEmptyNoDocsCta: 'Качи документ',
  chatEmptyTitle: 'Задайте въпрос към вашите документи',
  chatEmptyBody:
    'Отговорът идва само от качените файлове и винаги посочва източника си. Използвайте думите, които се срещат в документа — така търсенето е най-точно.',
  chatEmptyExamplesLabel: 'Примерни въпроси:',
  chatRefusalTitle: 'Не открих това в документите',
  chatRefusalBody:
    'Качените документи не съдържат отговор на този въпрос, затова няма да отговоря по памет.',
  chatRefusalRephraseHint:
    'Опитайте да преформулирате въпроса с думите, които се използват в самия документ — например точния термин или заглавието на раздела.',
  chatRefusalSearchLink: 'Потърси сам в документите',
  // When the warehouse was searched too (2026-11-27): the refusal says so.
  chatRefusalTitleWarehouse: 'Не открих това в документите и склада',
  chatRefusalBodyWarehouse:
    'Нито документите, нито данните на склада съдържат отговор на този въпрос, затова няма да отговоря по памет.',
  chatRefusalRephraseHintWarehouse:
    'Опитайте с точното име или кода на артикула, доставчика или склада — или с думите от самия документ.',
  chatSourceUncited: 'не е цитиран',
  chatCitationExpand: 'Покажи цялата',
  chatCitationCollapse: 'Скрий',
  chatDocumentFilterLabel: 'Документ',
  chatDocumentFilterAll: 'Всички документи',
  chatNewConversation: 'Нов разговор',
  chatNewConversationConfirm: 'Сигурни ли сте?',
  chatNewConversationYes: 'Да, изчисти',
  chatNewConversationNo: 'Отказ',
  chatPartialAnswerLabel: 'незавършен отговор',
  chatRetry: 'Опитай пак',
  // `chatComposerHint` („{n} / {max} · Enter изпраща · Shift+Enter нов ред") and
  // `chatSourcesLabel` („Източници ({n})") take runtime interpolation, so they are
  // built at their call sites as template literals from these two format strings.
  // The wording still lives only here.
  chatComposerHintSuffix: 'Enter изпраща · Shift+Enter нов ред',
  chatSourcesLabelPrefix: 'Източници',
  generationInterrupted:
    'Отговорът беше прекъснат — връзката с AI услугата се разпадна. Натиснете „Опитай пак“.',
  generationFailed: 'Отговорът не можа да бъде генериран. Опитайте пак след малко.',
  generationRateLimited:
    'В момента има твърде много заявки към AI услугата. Изчакайте няколко секунди и опитайте пак.',
  generationKeyMissing:
    'Липсва ключ за AI услугата за отговори (OPENAI_API_KEY). Настройте го и опитайте пак.',
  // ---- Phase 6: per-client scoping (06-UI-SPEC Copywriting Contract) ----
  //
  // ALL of it lands here in one commit, including the keys only the three wave-6 UI plans
  // will ever read. Those three plans run in parallel; if each added its own keys they
  // would contend over this one file for the whole wave. The cost is a handful of keys
  // with no call site for a few hours; the alternative is three merge conflicts in the
  // file whose whole value is that the product's copy is auditable in one place.
  //
  // `sharedClientName` is frozen verbatim by SCOPE-03 and is NOT open to rewording. Note
  // that it is also the `name` of the sentinel row `0004_clients.sql` seeded, so nearly
  // every surface reads it out of the data rather than from this key — the key exists for
  // the surfaces that have no client row in hand.
  sharedClientName: 'Общи документи на фирмата',
  chatClientFilterLabel: 'Клиент',
  // `{clientName}` is interpolated at the call site, the same way chatComposerHintSuffix
  // and chatSourcesLabelPrefix already are. The wording still lives only here.
  chatScopeBadgeClient: 'Търсено в: {clientName} + общи документи',
  chatScopeBadgeShared: 'Търсено в: Общи документи на фирмата',
  clientsNavLink: 'Клиенти',
  clientsTitle: 'Клиенти',
  clientsSubtitle:
    'Организирайте документите по клиент, за да може един въпрос да достига само до неговите файлове.',
  clientsAddCta: 'Добави клиент',
  clientsNamePlaceholder: 'Име на клиента',
  clientsSave: 'Запази',
  clientsCancel: 'Отказ',
  clientsRename: 'Преименувай',
  clientsArchive: 'Архивирай',
  // „Документите остават." is load-bearing: SCOPE-10 makes archiving non-destructive, and
  // the confirm exists to prevent a surprise rather than to warn of loss.
  clientsArchiveConfirm: 'Да архивирам ли „{clientName}“? Документите остават.',
  clientsArchiveYes: 'Да, архивирай',
  clientsArchiveNo: 'Отказ',
  clientsArchivedBadge: 'Архивиран',
  clientsRestore: 'Възстанови',
  clientsDocumentCount: '{n} документа',
  clientsNoDocuments: 'Няма документи',
  clientsEmptyHeading: 'Все още няма клиенти',
  clientsEmptyBody:
    'Добавете първия клиент, за да разпределите документите по фирми. Дотогава всичко живее в „Общи документи на фирмата“.',
  clientsSavingBusy: 'Запазване…',
  clientsArchivingBusy: 'Архивиране…',
  clientsRestoringBusy: 'Възстановяване…',
  clientNameRequired: 'Въведете име на клиента.',
  clientNameDuplicate: 'Вече има клиент с това име. Изберете друго.',
  clientSaveFailed: 'Клиентът не можа да бъде запазен. Опитайте пак след малко.',
  clientArchiveFailed: 'Клиентът не можа да бъде архивиран. Опитайте пак след малко.',
  clientListFailed: 'Списъкът с клиенти не можа да бъде зареден. Презаредете страницата.',
  documentReassignFailed: 'Документът не можа да бъде преместен. Опитайте пак.',
  documentsClientFilterLabel: 'Клиент',
  // „Всички клиенти" exists on /documents ONLY. /documents is a management list that
  // retrieves nothing; the chat picker IS the retrieval scope, and an all-clients option
  // there is the accident this phase exists to prevent.
  documentsClientFilterAll: 'Всички клиенти',
  uploadClientLabel: 'Клиент',
  uploadClientHelper: 'Изберете клиент преди да качите файла. Може да го смените и после.',
  documentRowClientAriaLabel: 'Клиент на {documentTitle}',
  documentRowClientSaving: 'Запазване…',
} as const;
