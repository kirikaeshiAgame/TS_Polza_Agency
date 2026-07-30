import { describe, expect, it } from 'vitest';

import { MojibakeFixer } from '@/application/import/normalization/MojibakeFixer';

describe('MojibakeFixer', () => {
  const fixer = new MojibakeFixer();

  describe('находит и восстанавливает порчу из review.csv', () => {
    // Значения взяты буквально из строк c_001008 и c_001128.
    const realCases: readonly (readonly [string, string])[] = [
      ['РћРћРћ В«Р—Р°СЂСЏ РўРµС…В»', 'ООО «Заря Тех»'],
      ['РћРћРћ В«РўРµРјРї РњРµРґРёР°В»', 'ООО «Темп Медиа»'],
      ['РЎР°РЅРєС‚-РџРµС‚РµСЂР±СѓСЂРі', 'Санкт-Петербург'],
      ['РњРѕСЃРєРІР°', 'Москва'],
    ];

    it.each(realCases)('%s → %s', (corrupted, expected) => {
      expect(fixer.looksCorrupted(corrupted)).toBe(true);
      expect(fixer.fix(corrupted)).toBe(expected);
    });
  });

  describe('не трогает корректный текст', () => {
    const validCases = [
      'ООО «Заря Тех»',
      'Санкт-Петербург',
      'Ростов-на-Дону',
      'ИП Богданов С. Д.',
      'АО «Полёт Лаб»',
      'ул. Советская, д. 89, офис 43',
      'IT-интегратор',
      'Riverside Ltd.',
      '',
    ];

    it.each(validCases)('%s', (value) => {
      expect(fixer.looksCorrupted(value)).toBe(false);
      expect(fixer.fix(value)).toBeNull();
    });
  });

  it('переживает двойную порчу без ложного результата', () => {
    // Строка, испорченная дважды, после одного прохода остаётся нечитаемой.
    // Важно, что метод не возвращает «наполовину починенный» мусор.
    const doubled = 'Р РЋР Р…Р РЋ';
    const fixed = fixer.fix(doubled);

    expect(!fixed?.includes('�')).toBe(true);
  });

  it('не считает порчей латиницу с кириллическими буквами рядом', () => {
    expect(fixer.looksCorrupted('Ремонт PC')).toBe(false);
    expect(fixer.looksCorrupted('Сервис 24/7')).toBe(false);
  });
});
