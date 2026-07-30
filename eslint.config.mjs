import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import nextPlugin from '@next/eslint-plugin-next';
import prettierConfig from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'data_pack/**',
      // Файл генерируется Next.js при сборке — проверять его нечего.
      'next-env.d.ts',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Явные границы модулей читаются лучше, чем вывод типов через файлы.
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Пустой interface-наследник иногда полезен как именованный порт.
      '@typescript-eslint/no-empty-object-type': [
        'error',
        { allowInterfaces: 'with-single-extends' },
      ],
      // `Найдено ${count}` для числа читается лучше, чем `${String(count)}`.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Сырые строки выгрузки — это Record<string, unknown>, и обращение
      // по строковому ключу здесь осознанное: оно показывает, что имя поля
      // приходит из внешнего формата, а не является свойством нашей модели.
      '@typescript-eslint/dot-notation': 'off',
      // CLI-скрипты используют top-level await: константа, объявленная ниже
      // вызова, к моменту работы кода ещё не инициализирована, и это падает
      // только в рантайме. Правило ловит такое статически.
      'no-use-before-define': 'off',
      '@typescript-eslint/no-use-before-define': [
        'error',
        { functions: false, classes: false, variables: true, typedefs: false },
      ],
      'no-console': 'off',
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
      'object-shorthand': 'error',
    },
  },

  {
    plugins: { '@next/next': nextPlugin },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
    },
  },

  {
    // CLI-скрипты и тесты работают с данными, про которые типы знают больше,
    // чем известно на самом деле: проверки «на всякий случай» здесь уместны.
    files: ['scripts/**/*.ts', 'tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unnecessary-condition': 'off',
    },
  },

  {
    // Конфигурационные файлы не входят в tsconfig проекта,
    // поэтому проверки, требующие типов, к ним не применяются.
    files: ['*.config.{mjs,ts,mts}', 'eslint.config.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },

  prettierConfig,
);
