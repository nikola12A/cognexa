import 'server-only';
import { openai } from '@ai-sdk/openai';
import { generateText, Output } from 'ai';
import { ExtractionError, INSTRUCTIONS, userTextMessage, type ExtractInput } from './index';
import { InboxClassificationSchema, normaliseClassification, type InboxClassification } from './inbox-schema';

/**
 * „Входяща кутия“ — ONE model call that says what an input is AND, if it is a supplier invoice,
 * reads it (D-A: for a photo / PDF the image tokens are most of the cost; two calls would pay twice).
 * The AI only proposes: nothing is stored in stock from here, and every number is re-checked by
 * normaliseExtraction and then by a human on the existing confirmation screen.
 */
const CLASSIFY_INSTRUCTIONS = `Ти си входящата кутия на малък бизнес в България (ресторант, кетъринг, склад за храни).
Получаваш снимка, PDF или свободен текст и трябва да кажеш какво е това. Видове (kind):
- invoice — фактура или стокова разписка ОТ доставчик (стоки, които влизат в склада). Пример: „от Балкан Фреш 60 кисели млека по 0,95“.
- sales — отчет за продажби, касова лента, Z-отчет, списък с продадени ястия.
- event_order — поръчка за събитие или кетъринг, напр. „кетъринг за 40 души в събота“, меню за сватба.
- recipe — рецепта или технологична карта (съставки и количества за ястие).
- other_document — друг документ за справки: договор, правилник, инструкция, ценова листа, писмо.
- unclear — не може да се разбере какво е.

confidence: high, medium или low. Ако не си сигурен — low.
title: кратко описание на български, до 80 знака (напр. „Фактура от Балкан Фреш, 3 реда“).
reason: едно изречение на български защо смяташ така.

Ако kind е invoice — попълни invoice по правилата за фактури по-долу. Иначе invoice = null.
Никога не измисляй числа, номера, дати или ЕИК: каквото не се вижда, е null.

Правила за фактури:
${INSTRUCTIONS}`;

/** The model sees at most this much typed text (a long .txt / .csv is cut, with a warning). */
export const CLASSIFY_TEXT_MAX = 60_000;

/** The firm's own names, so the model can write a supplier / article EXACTLY as we have it. */
export type InboxCatalog = { suppliers: string[]; articles: string[] };
const CATALOG_MAX = 400;

/**
 * The deterministic matcher (lib/warehouse/match.ts) cannot know that „кисели млека" is „Кисело мляко
 * 2%, 400 г" (plural, ятов преглас). The model can: it rewrites the name to ours when it is clearly the
 * same thing, and the matcher then links it. Still only a proposal — the human checks the pick.
 */
export function catalogSegment(catalog: InboxCatalog | undefined): string {
  if (!catalog) return '';
  const sup = catalog.suppliers.slice(0, CATALOG_MAX);
  const art = catalog.articles.slice(0, CATALOG_MAX);
  if (!sup.length && !art.length) return '';
  return `

Нашите доставчици и артикули (имената точно както са при нас):
Доставчици: ${sup.length ? sup.map((n) => `„${n}"`).join('; ') : '—'}
Артикули: ${art.length ? art.map((n) => `„${n}"`).join('; ') : '—'}
Ако доставчикът или артикулът от документа ОЧЕВИДНО е някой от тези (друго число, съкращение, без „ООД", правописна разлика) — напиши името ТОЧНО както е в нашия списък. Ако има няколко възможни или не си сигурен — остави името както е в документа. Никога не сменяй количества и цени заради списъка.`;
}

export async function classifyInboxInput(input: ExtractInput, catalog?: InboxCatalog): Promise<InboxClassification> {
  const extra: string[] = [];
  let content;
  if ('text' in input) {
    let text = input.text;
    if (text.length > CLASSIFY_TEXT_MAX) {
      text = text.slice(0, CLASSIFY_TEXT_MAX);
      extra.push('Текстът е дълъг — прочетени са първите 60 000 знака.');
    }
    content = [{ type: 'text' as const, text: userTextMessage(text) }];
  } else {
    content = [
      { type: 'text' as const, text: 'Какво е този документ? Ако е фактура от доставчик — прочети я.' },
      { type: 'file' as const, data: input.data, mediaType: input.mediaType, filename: input.filename },
    ];
  }
  const result = await generateText({
    model: openai.chat('gpt-5.4-mini'),
    system: CLASSIFY_INSTRUCTIONS + catalogSegment(catalog),
    messages: [{ role: 'user', content }],
    output: Output.object({ schema: InboxClassificationSchema }),
    maxOutputTokens: 6000,
    maxRetries: 1,
    providerOptions: { openai: { reasoningEffort: 'low' } },
  });
  if (!result.output) throw new ExtractionError('Моделът не върна резултат.');
  const c = normaliseClassification(result.output);
  return { ...c, warnings: [...extra, ...c.warnings] };
}
