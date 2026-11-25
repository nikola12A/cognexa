import { redirect } from 'next/navigation';

/** „Доставчици" was renamed „Доставки"; old links keep working. */
export default function OldSuppliersPage() {
  redirect('/sklad/dostavki');
}
