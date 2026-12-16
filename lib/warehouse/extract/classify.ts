import 'server-only';
import { openai } from '@ai-sdk/openai';
import { generateText, Output } from 'ai';
import { catalogSegment, ExtractionError, INSTRUCTIONS, userTextMessage, type ExtractInput, type InboxCatalog } from './index';
export type { InboxCatalog } from './index';
import { InboxClassificationSchema, normaliseClassification, type InboxClassification } from './inbox-schema';

/**
 * „Входяща кутия“ — ONE model call that says what an input is AND, if it is a supplier invoice
 * (or, stage 2, a sales report), reads it (D-A: for a photo / PDF the image tokens are most of the cost; two calls would pay twice).
 * The AI only proposes: nothing is stored in stock from here, and every number is re-checked by
 * normaliseExtraction and then by a human on the existing confirmation screen.
 */
const CLASSIFY_INSTRUCTIONS = `Ти си входящата кутия на малък бизнес в България (ресторант, кетъринг, склад за храни).
Получаваш снимка, PDF или свободен текст и трябва да кажеш какво е това. Видове (kind):
- invoice — фактура или стокова разписка ОТ доставчик (стоки, които влизат в склада). Пример: „от Балкан Фреш 60 кисели млека по 0,95“.
  Свободен текст, който казва ОТ КОГО е дошла стока, КАКВО и КОЛКО (и/или по каква цена), е invoice, ДОРИ без номер, дата, ЕИК или други реквизити — те се допълват от човека на екрана за потвърждение. Не го маркирай unclear заради липсващи реквизити.
- sales — отчет за продажби, касова лента, Z-отчет, списък с продадени ястия. Пример: „днес продадохме 40 таратора и 25 обяда“.
- event_order — поръчка за събитие или кетъринг, напр. „кетъринг за 40 души в събота“, меню за сватба.
- recipe — рецепта или технологична карта (съставки и количества за ястие).
- other_document — друг документ за справки: договор, правилник, инструкция, ценова листа, писмо.
- unclear — не може да се разбере какво е.

confidence: high, medium или low. Ако не си сигурен — low.
title: кратко описание на български, до 80 знака (напр. „Фактура от Балкан Фреш, 3 реда“).
reason: едно изречение на български защо смяташ така.

Ако kind е invoice — попълни invoice по правилата за фактури по-долу. Иначе invoice = null.
Ако kind е sales — попълни sales: за всеки продаден артикул/ястие name (както е написано), quantity (само ако е написано; „40 таратора“ → 40), unit (порция/бр./кг или null), ourRecipe = ТОЧНИЯТ код или име от нашия списък с рецепти, ако очевидно е същото (множествено число, умалително, съкращение), иначе null. date (YYYY-MM-DD) само ако е написана, иначе null. Никога не измисляй количества; суми в пари не са количества. warnings — какво не се чете. Иначе sales = null.
Ако kind е event_order — попълни event. Пример „в събота банкет 200 порции таратор“: relativeDay „в събота“, date null, гости null, един ред „таратор“ с quantity 200. Не смятай сам относителни дати. За всеки ред ourRecipe е точният код или име от списъка при ясно съвпадение, иначе null. Гостите не са порции! Не превръщай брой гости в количества. Не променяй мерни единици. Ако са различни от рецептата, остави quantity null и обясни в warnings. Отбележи неяснотите на български. Иначе event = null.
Никога не измисляй числа, номера, дати или ЕИК: каквото не се вижда, е null.

Правила за фактури:
${INSTRUCTIONS}`;

const RECIPES_MAX = 400;

/** Stage 2: the firm's ACTIVE recipes, so a sold „таратора“ can be named as our „R-001 — Таратор“. */
export function recipesSegment(recipes: string[] | undefined): string {
  const list = (recipes ?? []).slice(0, RECIPES_MAX);
  if (!list.length) return '';
  return `

Нашите рецепти (КОД — Име (единица)):
${list.map((r) => `- ${r}`).join('\n')}
За продажби и събития: ourRecipe е кодът или името ТОЧНО както е в този списък; ако не си сигурен — null.`;
}

/** The model sees at most this much typed text (a long .txt / .csv is cut, with a warning). */
export const CLASSIFY_TEXT_MAX = 60_000;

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
      { type: 'text' as const, text: 'Какво е този документ? Ако е фактура, отчет за продажби или поръчка за събитие, прочети го.' },
      { type: 'file' as const, data: input.data, mediaType: input.mediaType, filename: input.filename },
    ];
  }
  const result = await generateText({
    model: openai.chat('gpt-5.4-mini'),
    system: CLASSIFY_INSTRUCTIONS + catalogSegment(catalog) + recipesSegment(catalog?.recipes),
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
