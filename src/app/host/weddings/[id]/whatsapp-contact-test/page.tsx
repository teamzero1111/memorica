import Link from "next/link";
import type { Metadata } from "next";
import WhatsAppContactTest from "@/components/guests/WhatsAppContactTest";
import { contactTestAccess } from "@/lib/whatsapp-contact-test-access";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "iPhone contact test · Memorica", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function ContactTestPage({ params }: { params: { id: string } }) {
  const access = await contactTestAccess(params.id);
  if (!access) return <section className="mx-auto max-w-lg space-y-4 px-5 py-12">
    <h1 className="font-serif text-3xl font-bold">Private iPhone test</h1>
    <p>Open Memorica and sign in with this event’s owner account, then return to this link.</p>
    <Link href="/" className="inline-flex min-h-[44px] items-center rounded-2xl bg-emerald-700 px-4 py-3 font-semibold text-white">Open Memorica</Link>
  </section>;
  return <WhatsAppContactTest eventId={access.wedding.id} title={access.wedding.eventTitle} />;
}
