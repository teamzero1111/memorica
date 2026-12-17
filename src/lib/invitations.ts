import { randomUUID } from "node:crypto";
import type { InvitationCard, Wedding } from "@prisma/client";
import { prisma } from "./prisma";
import {
  overallInvitationCard,
  parseEventSetup,
  usesOverallInvitation,
  type EventMedia,
  type EventSetup,
} from "./event-setup";

export interface InvitationLibraryItem {
  id: string;
  linkKey: string;
  name: string;
  asset: EventMedia;
  target: "overall" | string;
  isDefault: boolean;
  publicTitle: string;
  locked: boolean;
}

export interface InvitationPublicChoice {
  key: string;
  title: string;
  card: EventMedia;
  target: "overall" | string;
  isDefault: boolean;
}

type CardRow = Pick<InvitationCard, "id" | "linkKey" | "name" | "assetId" | "target" | "isDefault">;

type ExistingLibraryEntry = CardRow & { persisted: boolean };

const SAFE_KEY = /^[a-zA-Z0-9_-]{1,100}$/;

function publicTitleFor(eventTitle: string, setup: EventSetup, target: string): string {
  if (target === "overall") return eventTitle;
  const sub = setup.subEvents.find((item) => item.id === target);
  return sub?.name?.trim() || eventTitle;
}

function legacyOverallName(setup: EventSetup): string {
  return setup.invitationDesign === "photo-envelope" ? "Overall envelope cover" : "Overall invitation";
}

function deriveLegacyEntries(event: { eventTitle: string; setup: EventSetup }): ExistingLibraryEntry[] {
  const entries: ExistingLibraryEntry[] = [];
  const setup = event.setup;
  const overall = overallInvitationCard(setup);
  if (overall) {
    entries.push({
      id: "overall",
      linkKey: "overall",
      name: legacyOverallName(setup),
      assetId: overall.id,
      target: "overall",
      isDefault: true,
      persisted: false,
    });
  }
  for (const sub of setup.subEvents) {
    if (usesOverallInvitation(setup, sub) || !sub.card) continue;
    entries.push({
      id: sub.id,
      linkKey: sub.id,
      name: `${sub.name?.trim() || "Ceremony"} invitation`,
      assetId: sub.card.id,
      target: sub.id,
      isDefault: true,
      persisted: false,
    });
  }
  return entries;
}

function sortLibrary(items: InvitationLibraryItem[], setup: EventSetup): InvitationLibraryItem[] {
  const order = new Map<string, number>();
  order.set("overall", 0);
  setup.subEvents.forEach((sub, index) => order.set(sub.id, index + 1));
  const rank = (item: InvitationLibraryItem) => order.get(item.target) ?? 1000;
  return [...items].sort((a, b) => {
    if (a.target !== b.target) return rank(a) - rank(b);
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

async function loadLibraryItems(event: {
  id: string;
  eventTitle: string;
  setup: EventSetup;
}): Promise<InvitationLibraryItem[]> {
  const delegate = (prisma as unknown as {
    invitationCard?: {
      findMany?: (args: unknown) => Promise<Array<CardRow & { asset: EventMedia }>>;
    };
  }).invitationCard;
  const rows = delegate?.findMany
    ? await delegate.findMany({
        where: { weddingId: event.id },
        select: {
          id: true,
          linkKey: true,
          name: true,
          assetId: true,
          target: true,
          isDefault: true,
          asset: { select: { id: true, name: true, mime: true } },
        },
        orderBy: [{ createdAt: "asc" }],
      })
    : [];
  const items: InvitationLibraryItem[] = rows.map((row) => ({
    id: row.id,
    // Reserve the old overall/ceremony URLs as aliases for the current default.
    // A card's own URL must still identify that file after defaults change.
    linkKey: row.linkKey === "overall" || event.setup.subEvents.some(sub => sub.id === row.linkKey)
      ? row.id
      : row.linkKey,
    name: row.name,
    asset: row.asset,
    target: row.target === "overall" ? "overall" : row.target,
    isDefault: row.isDefault,
    publicTitle: publicTitleFor(event.eventTitle, event.setup, row.target),
    locked: false,
  }));
  const persistedTargets = new Set(items.map((item) => item.target));
  const byLink = new Map(items.map((item) => [item.linkKey, item]));
  const byId = new Map(items.map((item) => [item.id, item]));
  for (const entry of deriveLegacyEntries(event)) {
    // Persisted cards are the source of truth for their target once saved.
    // Keeping the legacy mirror as well would duplicate ceremony/default cards.
    if (persistedTargets.has(entry.target)) continue;
    if (byLink.has(entry.linkKey) || byId.has(entry.id)) continue;
    items.push({
      id: entry.id,
      linkKey: entry.linkKey,
      name: entry.name,
      asset:
        (event.setup.card?.id === entry.assetId ? event.setup.card : null) ||
        event.setup.photos.find((photo) => photo.id === entry.assetId) ||
        event.setup.subEvents.flatMap((sub) => (sub.card ? [sub.card] : [])).find((card) => card.id === entry.assetId) ||
        { id: entry.assetId, name: "Invitation", mime: "application/octet-stream" },
      target: entry.target,
      isDefault: entry.isDefault,
      publicTitle: publicTitleFor(event.eventTitle, event.setup, entry.target),
      locked: false,
    });
  }
  if (event.setup.invitationDesign === "photo-envelope" && event.setup.photos[0]) {
    // The photo envelope cover is always the first couple photo and keeps the
    // legacy overall link working even after switching from an uploaded card.
    const cover = event.setup.photos[0];
    const coverItem =
      items.find((item) => item.locked) ||
      items.find((item) => item.linkKey === "overall") ||
      items.find((item) => item.target === "overall" && item.isDefault) ||
      items.find((item) => item.target === "overall");
    if (coverItem) {
      coverItem.asset = cover;
      coverItem.target = "overall";
      coverItem.isDefault = true;
      coverItem.locked = true;
      coverItem.name = coverItem.name || legacyOverallName(event.setup);
      for (const item of items) {
        if (item !== coverItem && item.target === "overall") item.isDefault = false;
      }
    } else {
      items.push({
        id: "overall",
        linkKey: "overall",
        name: legacyOverallName(event.setup),
        asset: cover,
        target: "overall",
        isDefault: true,
        publicTitle: event.eventTitle,
        locked: true,
      });
    }
  }
  return sortLibrary(items, event.setup);
}

export async function getInvitationLibrary(wedding: Wedding): Promise<InvitationLibraryItem[]> {
  const setup = parseEventSetup(wedding.setupDetails);
  return loadLibraryItems({ id: wedding.id, eventTitle: wedding.eventTitle, setup });
}

export async function getInvitationLibraryForEvent(event: {
  id: string;
  eventTitle: string;
  setup: EventSetup;
}): Promise<InvitationLibraryItem[]> {
  return loadLibraryItems(event);
}

export async function resolveInvitationChoiceForEvent(
  event: { id: string; eventTitle: string; setup: EventSetup },
  requestedKey?: string | null
): Promise<InvitationPublicChoice | null> {
  const setup = event.setup;
  const items = await loadLibraryItems({ id: event.id, eventTitle: event.eventTitle, setup });
  const key = (requestedKey || "overall").trim();
  // Existing ceremony links keep working even when the ceremony previously
  // inherited the overall invitation, and continue to follow the ceremony's
  // current default after a new library card gets a generated link key.
  const sub = setup.subEvents.find((item) => item.id === key);
  if (key === "overall" || sub) {
    if (sub) {
      const subDefault =
        items.find((item) => item.target === sub.id && item.isDefault) ||
        items.find((item) => item.linkKey === sub.id);
      if (subDefault) {
        return {
          key,
          title: sub.name?.trim() || event.eventTitle,
          card: subDefault.asset,
          target: sub.id,
          isDefault: true,
        };
      }
    }
    const overall = items.find((item) => item.target === "overall" && item.isDefault) ||
      items.find((item) => item.linkKey === "overall");
    if (!overall) return null;
    return {
      key,
      title: key === "overall" ? event.eventTitle : sub?.name?.trim() || event.eventTitle,
      card: overall.asset,
      target: sub ? sub.id : "overall",
      isDefault: true,
    };
  }
  const direct = items.find((item) => item.linkKey === key || item.id === key);
  if (direct) return {
    key: direct.linkKey,
    title: direct.publicTitle,
    card: direct.asset,
    target: direct.target,
    isDefault: direct.isDefault,
  };
  return null;
}

export async function resolvePublicInvitationChoice(
  wedding: Wedding,
  requestedKey?: string | null
): Promise<InvitationPublicChoice | null> {
  const setup = parseEventSetup(wedding.setupDetails);
  return resolveInvitationChoiceForEvent(
    { id: wedding.id, eventTitle: wedding.eventTitle, setup },
    requestedKey
  );
}

export async function isInvitationKeyAvailable(wedding: Wedding, key: string): Promise<boolean> {
  const choice = await resolvePublicInvitationChoice(wedding, key);
  return Boolean(choice);
}

function cloneSetup(setup: EventSetup): EventSetup {
  return {
    ...setup,
    subEvents: setup.subEvents.map((sub) => ({ ...sub })),
    photos: [...setup.photos],
  };
}

export interface PlannedLibrary {
  setup: EventSetup;
  upserts: Array<{
    id: string;
    linkKey: string;
    name: string;
    assetId: string;
    target: string;
    isDefault: boolean;
    create: boolean;
  }>;
  deleteIds: string[];
}

export function planInvitationLibrary(params: {
  setup: EventSetup;
  previousSetup?: EventSetup;
  existing: CardRow[];
  assetMap: Map<string, EventMedia>;
  input: unknown;
}): PlannedLibrary {
  const { setup, existing, assetMap, input } = params;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Invalid invitation library.");
  }
  const payload = input as Record<string, unknown>;
  if (!Array.isArray(payload.items)) throw new Error("Invalid invitation library.");
  if (payload.items.length > 50) throw new Error("You can keep up to 50 invitations for this event.");
  const cleared = new Set<string>(
    Array.isArray(payload.clearedTargets)
      ? payload.clearedTargets.filter((value): value is string => typeof value === "string")
      : []
  );

  // Start from persisted cards plus legacy setup cards so the first library
  // save preserves old links and files without manual recreation.
  const existingByLink = new Map<string, ExistingLibraryEntry>();
  const existingById = new Map<string, ExistingLibraryEntry>();
  const persistedTargets = new Set(existing.map((row) => row.target));
  for (const row of existing) {
    const entry: ExistingLibraryEntry = { ...row, persisted: true };
    existingByLink.set(entry.linkKey, entry);
    existingById.set(entry.id, entry);
  }
  for (const legacy of deriveLegacyEntries({ eventTitle: "", setup: params.previousSetup || setup })) {
    if (persistedTargets.has(legacy.target)) continue;
    if (existingByLink.has(legacy.linkKey) || existingById.has(legacy.id)) continue;
    existingByLink.set(legacy.linkKey, legacy);
    existingById.set(legacy.id, legacy);
  }

  const subIds = new Set(setup.subEvents.map((sub) => sub.id));
  const planned: ExistingLibraryEntry[] = [];

  const seenIds = new Set<string>();
  const seenLinks = new Set<string>();
  const seenNames = new Set<string>();

  for (const raw of payload.items) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid invitation entry.");
    const value = raw as Record<string, unknown>;
    const name = typeof value.name === "string" ? value.name.trim().slice(0, 80) : "";
    if (!name) throw new Error("Give each invitation a short internal name.");
    const nameKey = name.toLowerCase();
    if (seenNames.has(nameKey)) throw new Error("Use a different internal name for each invitation.");
    seenNames.add(nameKey);

    const target = value.target === "overall" ? "overall" : typeof value.target === "string" ? value.target : "";
    if (target !== "overall" && !subIds.has(target)) {
      throw new Error(`Choose an event or ceremony for “${name}”.`);
    }

    const assetId = typeof value.assetId === "string" ? value.assetId : value.asset && typeof value.asset === "object" && typeof (value.asset as Record<string, unknown>).id === "string" ? String((value.asset as Record<string, unknown>).id) : "";
    if (!assetId || !assetMap.has(assetId)) {
      throw new Error(`Upload the invitation file for “${name}” before saving.`);
    }

    const inputId = typeof value.id === "string" && SAFE_KEY.test(value.id) ? value.id : null;
    const existingRow = inputId ? existingById.get(inputId) : undefined;
    // Legacy IDs such as "overall" are local to an event, while the table's
    // primary key is global. Never persist these virtual IDs verbatim.
    const id = existingRow
      ? existingRow.persisted ? existingRow.id : randomUUID()
      : inputId || randomUUID();
    if (seenIds.has(id)) throw new Error("Duplicate invitation.");
    seenIds.add(id);

    let linkKey = existingRow ? existingRow.linkKey : "";
    if (!linkKey) {
      const requestedLink = typeof value.linkKey === "string" && SAFE_KEY.test(value.linkKey) ? value.linkKey : "";
      linkKey = requestedLink || randomUUID();
      if (linkKey === "overall" && target !== "overall") {
        throw new Error("Only an overall invitation can use the overall link.");
      }
      if (subIds.has(linkKey) && target !== linkKey) {
        throw new Error("A ceremony link must belong to that ceremony.");
      }
      if (existingByLink.has(linkKey) || seenLinks.has(linkKey)) {
        throw new Error(`The link for “${name}” is already in use. Choose another invitation or save again.`);
      }
    }
    if (seenLinks.has(linkKey)) throw new Error("Duplicate invitation link.");
    seenLinks.add(linkKey);

    planned.push({
      id,
      linkKey,
      name,
      assetId,
      target,
      isDefault: value.isDefault === true,
      persisted: Boolean(existingRow?.persisted),
    });
  }

  // A photo envelope always uses the first couple photo as its overall cover.
  if (setup.invitationDesign === "photo-envelope" && setup.photos[0]) {
    const cover = setup.photos[0];
    let coverEntry = planned.find((entry) => entry.linkKey === "overall" || entry.id === "overall");
    if (!coverEntry) {
      const existingCover =
        existingByLink.get("overall") ||
        existingById.get("overall") ||
        existing.find((row) => row.target === "overall" && row.isDefault);
      if (existingCover) coverEntry = planned.find((entry) => entry.id === existingCover.id);
    }
    if (!coverEntry) {
      coverEntry = planned.find((entry) => entry.target === "overall" && entry.isDefault);
    }
    if (!coverEntry) {
      const existingCover = existingByLink.get("overall") || existingById.get("overall");
      let coverName = existingCover?.name || legacyOverallName(setup);
      if (seenNames.has(coverName.toLowerCase())) coverName = `${coverName} (cover)`.slice(0, 80);
      seenNames.add(coverName.toLowerCase());
      const coverId = existingCover?.persisted && !seenIds.has(existingCover.id)
        ? existingCover.id
        : randomUUID();
      coverEntry = {
        id: coverId,
        linkKey: "overall",
        name: coverName,
        assetId: cover.id,
        target: "overall",
        isDefault: true,
        persisted: Boolean(existingCover?.persisted),
      };
      planned.push(coverEntry);
      seenIds.add(coverEntry.id);
      seenLinks.add(coverEntry.linkKey);
    }
    coverEntry.target = "overall";
    coverEntry.assetId = cover.id;
    coverEntry.isDefault = true;
    for (const entry of planned) {
      if (entry !== coverEntry && entry.target === "overall") entry.isDefault = false;
    }
  }

  const finalSetup = cloneSetup(setup);

  const overallItems = planned.filter((entry) => entry.target === "overall");
  const overallDefaults = overallItems.filter((entry) => entry.isDefault);
  const existingOverallDefault = Array.from(existingByLink.values()).find(
    (entry) => entry.target === "overall" && entry.isDefault
  );
  if (overallItems.length > 0) {
    if (overallDefaults.length === 0) throw new Error("Choose one overall invitation as the default.");
    if (overallDefaults.length > 1) throw new Error("Only one overall invitation can be the default.");
  } else if (existingOverallDefault && !cleared.has("overall")) {
    throw new Error("Choose a replacement overall invitation or clear the default before removing it.");
  }

  const overallDefault = overallDefaults[0];
  if (overallDefault) {
    finalSetup.card = assetMap.get(overallDefault.assetId) || null;
  } else if (overallItems.length === 0 && setup.invitationDesign !== "photo-envelope") {
    finalSetup.card = null;
  }

  for (const sub of finalSetup.subEvents) {
    const targetItems = planned.filter((entry) => entry.target === sub.id);
    const defaults = targetItems.filter((entry) => entry.isDefault);
    if (defaults.length > 1) {
      throw new Error(`Only one invitation can be the default for ${sub.name || "this ceremony"}.`);
    }
    const existingDefault = Array.from(existingByLink.values()).find(
      (entry) => entry.target === sub.id && entry.isDefault
    );
    const newDefault = defaults[0];
    if (existingDefault && !newDefault && !cleared.has(sub.id) && !usesOverallInvitation(setup, sub)) {
      throw new Error(
        `Choose a replacement invitation for ${sub.name || "this ceremony"} or use the overall invitation before removing its default.`
      );
    }
    if (newDefault) {
      sub.card = assetMap.get(newDefault.assetId) || null;
      sub.useOverallInvitation = false;
    } else {
      sub.card = null;
      sub.useOverallInvitation = true;
    }
  }

  const plannedIds = new Set(planned.map((entry) => entry.id));
  return {
    setup: finalSetup,
    upserts: planned.map((entry) => ({
      id: entry.id,
      linkKey: entry.linkKey,
      name: entry.name,
      assetId: entry.assetId,
      target: entry.target,
      isDefault: entry.isDefault,
      create: !entry.persisted,
    })),
    deleteIds: existing.filter((row) => !plannedIds.has(row.id)).map((row) => row.id),
  };
}
