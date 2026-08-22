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
  chatComposerPlaceholderNoDocs: 'Качете документ, за да зададете въпрос.',
  chatSubmit: 'Задай въпрос',
  chatSubmitBusy: 'Отговарям…',
  chatStageRetrieving: 'Търся в документите…',
  chatStageGenerating: 'Подготвям отговора…',
  chatStageDone: 'Отговорът е готов.',
  chatEmptyNoDocsTitle: 'Все още няма качени документи',
  chatEmptyNoDocsBody:
    'Чатът отговаря само от вашите документи. Качете първия файл, за да започнете.',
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
} as const;
