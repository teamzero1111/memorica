import type { Metadata } from "next";
import { existsSync } from "node:fs";
import path from "node:path";
import WeddingInvitationPreview from "@/components/invitations/WeddingInvitationPreview";

export const metadata: Metadata = { title:"Payal & Anukant — Invitation Preview",robots:{index:false,follow:false} };
export default function Page() {
  const photos = ["payal-anukant-cover.jpeg", "payal-anukant-garden.jpeg"]
    .filter(name => existsSync(path.join(process.cwd(), "public/local-preview", name)))
    .map(name => ({id:name,name,mime:"image/jpeg"}));
  return <WeddingInvitationPreview photos={photos}/>;
}
