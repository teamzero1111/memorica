const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");

const componentFile = path.resolve("src/components/social/CelebrationSocialHub.tsx");
const source = fs.readFileSync(componentFile, "utf8");

function makePost(id, content, createdAt, overrides = {}) {
  return {
    id,
    weddingId: "event-1",
    authorUserId: "author-1",
    authorName: "Host",
    authorAvatarUrl: null,
    space: "social",
    kind: "moment",
    content,
    mediaAssetId: null,
    isPinned: false,
    status: "approved",
    subEventId: null,
    subEventName: null,
    sourceUpdateId: null,
    createdAt: createdAt || "2026-12-15T10:00:00.000Z",
    reactions: { like: 0 },
    myReactions: [],
    likedBy: [],
    comments: [],
    ...overrides,
  };
}

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node.props && node.props.children !== undefined) return textOf(node.props.children);
  return "";
}

function makeHub(posts) {
  return {
    wedding: {
      id: "event-1",
      slug: "test-event",
      eventTitle: "Test celebration",
      coupleNames: "Test Couple",
      date: "2027-03-14",
      endDate: "2027-03-15",
      venue: "Test venue",
      moodTheme: "emerald",
    },
    canManage: false,
    posts,
    pendingPosts: [],
    subEvents: [],
    broadcast: null,
  };
}

function createHarness({ fetchImpl, reduceMotion = false }) {
  const hooks = [];
  const effectSlots = [];
  const scrollCalls = [];
  const fetchCalls = [];
  let hookIndex = 0;
  let pendingEffects = [];
  let dirty = false;
  let tree = null;
  let props = {};
  let component = null;

  const mockReact = {
    __esModule: true,
    useState(initial) {
      const index = hookIndex++;
      if (!hooks[index]) {
        hooks[index] = {
          type: "state",
          state: { value: typeof initial === "function" ? initial() : initial },
        };
      }
      const slot = hooks[index];
      if (!slot.setter) {
        slot.setter = (next) => {
          const value = typeof next === "function" ? next(slot.state.value) : next;
          if (!Object.is(slot.state.value, value)) {
            slot.state.value = value;
            dirty = true;
          }
        };
      }
      return [slot.state.value, slot.setter];
    },
    useCallback(fn, deps) {
      const index = hookIndex++;
      const previous = hooks[index];
      const changed =
        !previous ||
        !deps ||
        !previous.deps ||
        deps.length !== previous.deps.length ||
        deps.some((dep, i) => !Object.is(dep, previous.deps[i]));
      if (changed) hooks[index] = { type: "callback", fn, deps };
      return hooks[index].fn;
    },
    useRef(initial) {
      const index = hookIndex++;
      if (!hooks[index]) {
        hooks[index] = { type: "ref", ref: { current: initial } };
      }
      return hooks[index].ref;
    },
    useEffect(fn, deps) {
      const index = hookIndex++;
      pendingEffects.push({ index, fn, deps });
    },
  };

  const auth = { user: { id: "viewer-1", name: "Viewer", avatarUrl: null }, openAuthModal: () => {} };
  const Link = ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children);
  const iconProxy = new Proxy({}, { get: () => () => null });

  const mockModules = {
    react: mockReact,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: Link },
    "@/components/AuthProvider": { useAuth: () => auth },
    "@/lib/format": {
      SOCIAL_REACTIONS: [{ id: "like", symbol: "❤️" }],
      formatCountdownLabel: () => "In 30 days",
    },
    "@/lib/types": {
      ALL_INVITATION_GROUPS: "all-groups",
      encodeUserHintHeader: () => ({}),
      formatWeddingDateRange: () => "14–15 Mar 2027",
    },
    "lucide-react": iconProxy,
  };

  function loadModule(file) {
    const mod = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    new Function("require", "module", "exports", code)((id) => {
      if (id in mockModules) return mockModules[id];
      if (id.startsWith("@/")) return loadModule(path.resolve("src", id.slice(2) + ".ts"));
      if (id.startsWith(".")) {
        const base = path.resolve(path.dirname(file), id);
        if (fs.existsSync(base + ".tsx")) return loadModule(base + ".tsx");
        return loadModule(base + ".ts");
      }
      return require(id);
    }, mod, mod.exports);
    return mod.exports;
  }

  const mod = loadModule(componentFile);
  component = mod.default;

  const previousWindow = global.window;
  const previousDocument = global.document;
  const previousFetch = global.fetch;
  global.window = {
    matchMedia: () => ({ matches: reduceMotion }),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  global.document = {
    getElementById: (id) => ({
      id,
      scrollIntoView: (options) => scrollCalls.push({ id, ...options }),
    }),
  };
  global.fetch = async (url, options) => {
    const parsed = new URL(String(url), "https://memorica.example");
    const postId = parsed.searchParams.get("postId");
    fetchCalls.push({ path: parsed.pathname, postId, options });
    return fetchImpl(postId, url, options);
  };

  function renderOnce() {
    hookIndex = 0;
    pendingEffects = [];
    dirty = false;
    tree = component({ ...props });
    const effects = pendingEffects;
    pendingEffects = [];
    for (const effect of effects) {
      const previous = effectSlots[effect.index];
      const changed =
        !previous ||
        !effect.deps ||
        !previous.deps ||
        effect.deps.length !== previous.deps.length ||
        effect.deps.some((dep, i) => !Object.is(dep, previous.deps[i]));
      if (!changed) continue;
      if (typeof previous?.cleanup === "function") previous.cleanup();
      const slot = { deps: effect.deps, cleanup: undefined };
      effectSlots[effect.index] = slot;
      const cleanup = effect.fn();
      if (typeof cleanup === "function") slot.cleanup = cleanup;
    }
  }

  async function flush() {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  }

  async function settle() {
    for (let cycle = 0; cycle < 60; cycle++) {
      if (dirty) renderOnce();
      await flush();
      if (!dirty) break;
    }
    if (dirty) renderOnce();
  }

  function findElements(node, predicate, found = []) {
    if (!node || typeof node !== "object") return found;
    if (Array.isArray(node)) {
      for (const child of node) findElements(child, predicate, found);
      return found;
    }
    if (node.props && predicate(node)) found.push(node);
    if (node.props && node.props.children !== undefined) {
      findElements(node.props.children, predicate, found);
    }
    return found;
  }

  function article(postId) {
    return findElements(tree, (node) => node.props?.id === `post-${postId}`)[0];
  }

  return {
    async mount(nextProps) {
      props = { slugOrId: "test-event", ...nextProps };
      dirty = true;
      await settle();
    },
    async update(nextProps) {
      props = { ...props, ...nextProps };
      dirty = true;
      await settle();
    },
    async resolvePending() {
      await settle();
    },
    scrollCalls,
    fetchCalls,
    article,
    findAll(predicate) {
      return findElements(tree, predicate);
    },
    button(label) {
      return findElements(tree, node => node.type === "button" && node.props.children === label)[0];
    },
    cleanup() {
      global.window = previousWindow;
      global.document = previousDocument;
      global.fetch = previousFetch;
    },
  };
}

(async () => {
  // Older focused post outside the latest feed page is requested by postId,
  // then switching to another post link within the same event reloads and
  // moves the highlight/scroll to the newly selected post.
  const oldPost = makePost("old-post", "An older celebration memory", "2025-01-01T10:00:00.000Z");
  const newPost = makePost("new-post", "The newest celebration memory", "2026-12-15T10:00:00.000Z");
  const harness = createHarness({
    async fetchImpl(postId) {
      if (postId === "old-post") {
        return { ok: true, status: 200, json: async () => makeHub([oldPost, newPost]) };
      }
      if (postId === "new-post") {
        return { ok: true, status: 200, json: async () => makeHub([newPost, oldPost]) };
      }
      return { ok: true, status: 200, json: async () => makeHub([newPost]) };
    },
  });
  try {
    await harness.mount({ focusPostId: "old-post" });
    assert.equal(harness.fetchCalls.length, 1, "Initial post link loads the feed once");
    assert.equal(harness.fetchCalls[0].postId, "old-post", "Focused older post is requested by postId");
    assert.equal(harness.fetchCalls[0].path, "/api/weddings/test-event/social");
    assert.equal(harness.scrollCalls.length, 1);
    assert.equal(harness.scrollCalls[0].id, "post-old-post", "Older focused post is scrolled to");
    assert.equal(harness.scrollCalls[0].behavior, "smooth");
    assert.match(harness.article("old-post").props.className, /ring-2/);
    assert.doesNotMatch(harness.article("new-post").props.className, /ring-2/);

    await harness.update({ focusPostId: "new-post" });
    assert.equal(harness.fetchCalls.length, 2, "Changing the selected post link triggers a reload");
    assert.equal(harness.fetchCalls[1].postId, "new-post");
    assert.equal(harness.scrollCalls.length, 2, "Only the newly selected post is scrolled after reload");
    assert.equal(harness.scrollCalls[1].id, "post-new-post");
    assert.match(harness.article("new-post").props.className, /ring-2/);
    assert.doesNotMatch(harness.article("old-post").props.className, /ring-2/);
  } finally {
    harness.cleanup();
  }

  // A stale response for a previously selected post is ignored after the link
  // changes, and reduced-motion users get an instant jump.
  let resolveFirst;
  let resolveSecond;
  const staleHarness = createHarness({
    reduceMotion: true,
    fetchImpl(postId) {
      return new Promise((resolve) => {
        const respond = (posts) => resolve({ ok: true, status: 200, json: async () => makeHub(posts) });
        if (postId === "first-post") resolveFirst = () => respond([makePost("first-post", "First post")]);
        else resolveSecond = () => respond([makePost("second-post", "Second post")]);
      });
    },
  });
  try {
    await staleHarness.mount({ focusPostId: "first-post" });
    assert.equal(staleHarness.fetchCalls.length, 1);
    assert.equal(staleHarness.fetchCalls[0].postId, "first-post");
    await staleHarness.update({ focusPostId: "second-post" });
    assert.equal(staleHarness.fetchCalls.length, 2);
    assert.equal(staleHarness.fetchCalls[1].postId, "second-post");
    resolveSecond();
    await staleHarness.resolvePending();
    assert.equal(staleHarness.scrollCalls.length, 1);
    assert.equal(staleHarness.scrollCalls[0].id, "post-second-post");
    assert.equal(staleHarness.scrollCalls[0].behavior, "auto", "Reduced motion uses instant scrolling");
    assert.ok(staleHarness.article("second-post"));
    resolveFirst();
    await staleHarness.resolvePending();
    assert.equal(staleHarness.scrollCalls.length, 1, "Stale post response never scrolls to the previous post");
    assert.equal(staleHarness.article("first-post"), undefined, "Stale response data is not applied");
    assert.ok(staleHarness.article("second-post"));
  } finally {
    staleHarness.cleanup();
  }

  const sharedPost = makePost("all-groups-post", "Shared with everyone");
  const familyPost = makePost("family-post", "Family post");
  const friendsPost = makePost("friends-post", "Friends post");
  const invitationGroups = [{ id: "family", name: "Family" }, { id: "friends", name: "Friends" }];
  let finishFamily;
  const groupHarness = createHarness({
    async fetchImpl(_postId, url) {
      const group = new URL(url, "https://memorica.example").searchParams.get("previewGroupId");
      const respond = posts => ({
        ok: true,
        status: 200,
        json: async () => ({ ...makeHub(posts), canManage: true, invitationGroups }),
      });
      if (group === "family") {
        return new Promise(resolve => { finishFamily = () => resolve(respond([sharedPost, familyPost])); });
      }
      return respond(group === "friends" ? [sharedPost, friendsPost] : [sharedPost, familyPost, friendsPost]);
    },
  });
  try {
    await groupHarness.mount({});
    assert.equal(groupHarness.button("Overall").props["aria-pressed"], true);
    assert.ok(groupHarness.article("family-post"));
    assert.ok(groupHarness.article("friends-post"));
    groupHarness.button("Family").props.onClick();
    await groupHarness.resolvePending();
    assert.equal(groupHarness.article("friends-post"), undefined, "Hide the old feed while switching");
    groupHarness.button("Friends").props.onClick();
    await groupHarness.resolvePending();
    finishFamily();
    await groupHarness.resolvePending();
    assert.equal(groupHarness.button("Friends").props["aria-pressed"], true);
    assert.ok(groupHarness.article("all-groups-post"));
    assert.ok(groupHarness.article("friends-post"));
    assert.equal(groupHarness.article("family-post"), undefined, "Ignore stale results from another group");
    groupHarness.button("Overall").props.onClick();
    await groupHarness.resolvePending();
    assert.ok(groupHarness.article("family-post"));
    assert.ok(groupHarness.article("friends-post"));
  } finally {
    groupHarness.cleanup();
  }

  // Feed cards keep a single Like reaction beside the comment count, show at
  // most two liker names with "…" for the full list, and reveal comments with
  // their composer on click.
  const likers = [
    { userId: "u1", name: "Aarav Verma", avatarUrl: null },
    { userId: "u2", name: "Diya Patel", avatarUrl: null },
    { userId: "u3", name: "Meera Nair", avatarUrl: null },
  ];
  const engagementCalls = [];
  let engagementPost = makePost("engaged-post", "Loved the sangeet!", "2026-12-15T10:00:00.000Z", {
    reactions: { like: 3 },
    likedBy: likers,
    comments: [{
      id: "c1",
      postId: "engaged-post",
      authorUserId: "u2",
      authorName: "Diya Patel",
      authorAvatarUrl: null,
      content: "So fun!",
      createdAt: "2026-12-15T11:00:00.000Z",
    }],
  });
  const engagementHarness = createHarness({
    async fetchImpl(_postId, _url, options) {
      if (options?.method === "POST") {
        const body = JSON.parse(options.body);
        engagementCalls.push(body);
        if (body.action === "react") {
          engagementPost = {
            ...engagementPost,
            reactions: { like: 4 },
            myReactions: ["like"],
            likedBy: [...likers, { userId: "viewer-1", name: "Viewer", avatarUrl: null }],
          };
        }
        if (body.action === "comment") {
          engagementPost = {
            ...engagementPost,
            comments: [
              ...engagementPost.comments,
              {
                id: "c2",
                postId: "engaged-post",
                authorUserId: "viewer-1",
                authorName: "Viewer",
                authorAvatarUrl: null,
                content: body.content,
                createdAt: "2026-12-15T12:00:00.000Z",
              },
            ],
          };
        }
        return { ok: true, status: 201, json: async () => makeHub([engagementPost]) };
      }
      return { ok: true, status: 200, json: async () => makeHub([engagementPost]) };
    },
  });
  try {
    await engagementHarness.mount({});
    const find = (predicate) => engagementHarness.findAll(predicate);
    const buttonByLabel = (label) => find(
      (node) => node.type === "button" && node.props["aria-label"] === label
    )[0];
    const articleText = textOf(engagementHarness.article("engaged-post"));
    assert.match(articleText, /Liked by/);
    assert.match(articleText, /Aarav Verma, Diya Patel/);
    assert.doesNotMatch(articleText, /Meera Nair/, "Only the first two liker names show on the card");

    const likeButton = buttonByLabel("Like this post");
    assert.ok(likeButton, "A single Like reaction renders");
    assert.equal(likeButton.props["aria-pressed"], false);
    assert.match(textOf(likeButton), /Like3/);
    const commentToggle = find(
      (node) => node.type === "button" && /show comments$/.test(String(node.props["aria-label"]))
    )[0];
    assert.ok(commentToggle, "Comment count sits beside the Like count");
    assert.equal(textOf(commentToggle), "1", "Comment control shows only its count");

    const ellipsisButton = find(
      (node) => node.type === "button" && /view everyone who liked this post/.test(String(node.props["aria-label"]))
    )[0];
    assert.ok(ellipsisButton, "Ellipsis opens the full likers list");
    ellipsisButton.props.onClick();
    await engagementHarness.resolvePending();
    const likersDialog = find(
      (node) => node.props?.role === "dialog" && /People who liked this post/.test(String(node.props["aria-label"]))
    )[0];
    assert.ok(likersDialog);
    const dialogText = textOf(likersDialog);
    for (const name of ["Aarav Verma", "Diya Patel", "Meera Nair"]) {
      assert.match(dialogText, new RegExp(name), `${name} appears in the likers list`);
    }

    const openComments = find(
      (node) => node.type === "button" && /show comments$/.test(String(node.props["aria-label"]))
    )[0];
    openComments.props.onClick();
    await engagementHarness.resolvePending();
    assert.equal(
      find((node) => node.type === "button" && /hide comments$/.test(String(node.props["aria-label"]))).length,
      1
    );
    const commentInput = find(
      (node) => node.type === "input" && node.props["aria-label"] === "Write a comment"
    )[0];
    assert.ok(commentInput, "Clicking the count reveals the comments composer");
    assert.match(commentInput.props.className, /min-w-0/, "Composer input can shrink on narrow screens");
    assert.match(
      find((node) => node.type === "button" && node.props.children === "Comment")[0].props.className,
      /shrink-0/,
      "Comment button stays intact beside the shrinking input"
    );
    commentInput.props.onChange({ target: { value: "Congratulations!" } });
    await engagementHarness.resolvePending();
    engagementHarness.button("Comment").props.onClick();
    await engagementHarness.resolvePending();
    assert.deepEqual(
      engagementCalls.find((body) => body.action === "comment"),
      { action: "comment", postId: "engaged-post", content: "Congratulations!" }
    );
    assert.match(textOf(engagementHarness.article("engaged-post")), /Congratulations!/);

    buttonByLabel("Like this post").props.onClick();
    await engagementHarness.resolvePending();
    assert.deepEqual(
      engagementCalls.find((body) => body.action === "react"),
      { action: "react", postId: "engaged-post", emoji: "like" }
    );
    const likedButton = buttonByLabel("Unlike this post");
    assert.ok(likedButton);
    assert.equal(likedButton.props["aria-pressed"], true);
    assert.match(textOf(likedButton), /Like4/);
  } finally {
    engagementHarness.cleanup();
  }

  assert.match(source, /valid WhatsApp number/);
  assert.doesNotMatch(source, /verified number/);
  console.log(
    "PASS: post permalink navigation reloads on focusPostId changes, loads older posts by id, ignores stale responses, scrolls/highlights the selected post, and respects reduced motion; feed cards show one Like count beside the comment count, a two-name likers summary with a full-list ellipsis dialog, and an expandable comments composer; notification wording says valid WhatsApp number. No network or WhatsApp calls made."
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
