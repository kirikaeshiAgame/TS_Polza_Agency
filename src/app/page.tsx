import { redirect } from 'next/navigation';

/** Единственная страница приложения — /companies; корень ведёт на неё. */
export default function HomePage(): never {
  redirect('/companies');
}
