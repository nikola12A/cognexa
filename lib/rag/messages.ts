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
} as const;
