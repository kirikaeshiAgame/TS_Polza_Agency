import { describe, expect, it } from 'vitest';

import {
  CityCanonicalizer,
  damerauLevenshtein,
} from '@/application/import/normalization/CityCanonicalizer';

import { KNOWN_CITIES } from '../fixtures/vocabulary';

describe('CityCanonicalizer', () => {
  const canonicalizer = new CityCanonicalizer([...KNOWN_CITIES]);

  it('пропускает точное совпадение без пометок', () => {
    const match = canonicalizer.match('Москва');

    expect(match).toEqual({ kind: 'exact', city: 'Москва' });
  });

  describe('приводит варианты написания из review.csv', () => {
    const variants: readonly (readonly [string, string])[] = [
      ['москва', 'Москва'],
      ['Москва ', 'Москва'],
      ['  Москва  ', 'Москва'],
      ['МОСКВА', 'Москва'],
      ['Moscow', 'Москва'],
    ];

    it.each(variants)('«%s» → «%s»', (raw, expected) => {
      const match = canonicalizer.match(raw);

      expect(match.city).toBe(expected);
      expect(match.kind).toBe('alias');
    });
  });

  it('исправляет опечатку «Санкат-Петербург»', () => {
    const match = canonicalizer.match('Санкат-Петербург');

    expect(match.city).toBe('Санкт-Петербург');
    expect(match.kind).toBe('fuzzy');
    expect(match.distance).toBeLessThanOrEqual(2);
  });

  it('исправляет перестановку соседних букв за одну правку', () => {
    const match = canonicalizer.match('Моксва');

    expect(match.city).toBe('Москва');
    expect(match.distance).toBe(1);
  });

  it('не выдумывает город, которого нет в справочнике', () => {
    const match = canonicalizer.match('Владивосток');

    expect(match).toEqual({ kind: 'unknown', city: 'Владивосток' });
  });

  it('не правит короткие названия по расстоянию — риск подмены слишком велик', () => {
    // «Ufa» отличается от «Уфа» на 3 правки и слишком коротко для догадок.
    const match = canonicalizer.match('Ufa');

    expect(match.kind).toBe('unknown');
  });

  it('считает пустую строку отсутствием города', () => {
    expect(canonicalizer.match('')).toEqual({ kind: 'unknown', city: '' });
    expect(canonicalizer.match('   ')).toEqual({ kind: 'unknown', city: '' });
  });

  it('не путает похожие города из справочника', () => {
    expect(canonicalizer.match('Самара').city).toBe('Самара');
    expect(canonicalizer.match('Сочи').city).toBe('Сочи');
    expect(canonicalizer.match('Тула').city).toBe('Тула');
    expect(canonicalizer.match('Тюмень').city).toBe('Тюмень');
  });
});

describe('damerauLevenshtein', () => {
  it.each([
    ['', '', 0],
    ['абв', 'абв', 0],
    ['абв', 'абг', 1],
    ['абв', 'аб', 1],
    ['аб', 'аба', 1],
    ['абв', 'бав', 1],
    ['москва', 'моксва', 1],
    ['санкт-петербург', 'санкат-петербург', 1],
  ])('расстояние(%s, %s) = %i', (a, b, expected) => {
    expect(damerauLevenshtein(a, b)).toBe(expected);
  });

  it('обрывает счёт при превышении лимита', () => {
    // Точное значение неважно — важно, что результат больше лимита.
    expect(damerauLevenshtein('москва', 'владивосток', 2)).toBeGreaterThan(2);
  });
});
