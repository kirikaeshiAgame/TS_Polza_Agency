import { describe, expect, it } from 'vitest';

import { FORMS, pluralizeRu, withCount } from '@/domain/shared/pluralizeRu';

describe('pluralizeRu', () => {
  describe('выбирает форму по последней цифре', () => {
    it.each([
      [1, 'компания'],
      [2, 'компании'],
      [3, 'компании'],
      [4, 'компании'],
      [5, 'компаний'],
      [10, 'компаний'],
      [21, 'компания'],
      [22, 'компании'],
      [25, 'компаний'],
      [101, 'компания'],
      [1184, 'компании'],
      [994, 'компании'],
      [207, 'компаний'],
    ])('%i → %s', (count, expected) => {
      expect(pluralizeRu(count, FORMS.company)).toBe(expected);
    });
  });

  describe('обрабатывает исключение 11–14', () => {
    // По последней цифре получилось бы «11 компания» и «12 компании».
    it.each([
      [11, 'компаний'],
      [12, 'компаний'],
      [13, 'компаний'],
      [14, 'компаний'],
      [111, 'компаний'],
      [1112, 'компаний'],
    ])('%i → %s', (count, expected) => {
      expect(pluralizeRu(count, FORMS.company)).toBe(expected);
    });
  });

  it('для нуля берёт форму множественного числа', () => {
    expect(pluralizeRu(0, FORMS.finding)).toBe('находок');
  });

  it('не зависит от знака числа', () => {
    expect(pluralizeRu(-1, FORMS.row)).toBe('строка');
    expect(pluralizeRu(-5, FORMS.row)).toBe('строк');
  });

  it('withCount склеивает число со словом', () => {
    expect(withCount(1, FORMS.review)).toBe('1 отзыв');
    expect(withCount(2, FORMS.review)).toBe('2 отзыва');
    expect(withCount(88, FORMS.review)).toBe('88 отзывов');
  });
});
