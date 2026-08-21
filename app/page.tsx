import { redirect } from 'next/navigation';

export default function Home() {
  // Deliberate, not accidental: chat IS the product, so signing in lands on the
  // strongest screen. „Документи" and „Търсене" keep their places in the nav.
  redirect('/chat');
}
