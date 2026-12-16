"use client";

import React from "react";
import { useParams } from "next/navigation";
import CelebrationSocialHub from "@/components/social/CelebrationSocialHub";

/**
 * Stable post permalink stored in notification intents. Signing in from here
 * returns to this exact path, then the feed scrolls to and highlights the post.
 */
export default function EventPostPage() {
  const params = useParams<{ slug: string; postId: string }>();
  return (
    <CelebrationSocialHub
      slugOrId={params.slug}
      focusPostId={params.postId}
    />
  );
}
