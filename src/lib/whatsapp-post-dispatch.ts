// Server-only. Start delivery for this newly published post; keep the durable
// outbox and private schedule as recovery when this request cannot finish it.
import { waitUntil } from "@vercel/functions";
import { runTimelineNotifications } from "./whatsapp-timeline";
import type { PostNotificationPreparation } from "./whatsapp-updates";

export function startPostNotificationDelivery(notification: PostNotificationPreparation): boolean {
  if (notification.status !== "prepared" || !notification.deliveryEnabled ||
    !notification.postId || notification.preparedCount < 1) return false;
  let registered = false;
  try {
    // waitUntil keeps this task alive after the publishing response is returned.
    // Promise.resolve also isolates synchronous errors from the published post.
    const task = Promise.resolve().then(() => registered ? runTimelineNotifications(fetch, {
      postId: notification.postId, limit: 100, concurrency: 5, budgetMs: 170_000,
    }) : undefined).catch(() => {
      console.error("[Memorica notifications] Immediate delivery was interrupted; queued records remain available to the scheduled worker.");
    });
    waitUntil(task);
    registered = true;
    return true;
  } catch {
    console.error("[Memorica notifications] Background task registration failed; the scheduled worker will handle queued records.");
    return false;
  }
}
