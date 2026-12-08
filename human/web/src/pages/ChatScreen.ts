import type { Cursor } from "@atto/shared/paging";
import { MAX_TITLE_LENGTH } from "@atto/shared/title";
import { copyWithFeedback } from "../article/clipboard";
import { call, errorText, HttpError, postJson } from "../client/api";
import { onFrame, onSync } from "../client/feed";
import { haptic } from "../client/haptics";
import { leave, play } from "../client/motion";
import { NO_FILTER, type ThreadFilter } from "../client/filter";
import { iconOf, recentThreads } from "../client/overview";
import { attachmentPath } from "@atto/shared/attachments";
import { MAX_ICON_BYTES } from "@atto/shared/profile";
import { characterProblem } from "@atto/shared/thread-icon";
import { setAttachmentOpeners } from "../client/attachments";
import { derivedTitle, joinHumanBody, plainText, splitHumanBody, titleOf, uploadAll, uploadAttachment } from "../client/posts";
import { displayName, knowsProfile, loadProfiles, mentions, onProfilesChange, sameMentions } from "../client/profiles";
import { backToList, currentRoute, go, onRouteChange, openOverList, type Route, settle } from "../client/router";
import { inAndroidApp, exitApp } from "../client/app";
import { chime, isAway, prepareDesktopAlerts, toast } from "../client/desktop-alerts";
import { tagView } from "../client/tags";
import type { Me, Post, Read, Thread, ThreadPage, ThreadState, ThreadSummary } from "../client/types";
import { createArrivalBanner } from "../components/ArrivalBanner";
import { type ChatHeaderView, createChatHeader } from "../components/ChatHeader";
import { createComposer, type Draft, EditRefused } from "../components/Composer";
import { createChip } from "../components/Chip";
import { createConfirmDialog } from "../components/ConfirmDialog";
import { createConversation } from "../components/Conversation";
import { createDocumentViewer } from "../components/DocumentViewer";
import { createFigureViewer } from "../components/FigureViewer";
import { closeOpenSheets, createBottomSheet, hasOpenSheet } from "../components/BottomSheet";
import { createMenuItem } from "../components/MenuItem";
import { createScrollToBottom } from "../components/ScrollToBottom";
import { createShareBar } from "../components/ShareBar";
import { buildShareHtml, saveHtml } from "../client/share";
import { createSidebar } from "../components/Sidebar";
import { createSettingsPage, type SettingsPage } from "./SettingsPage";
import { createThemePage } from "./ThemePage";
import { createThreadFilterPage } from "./ThreadFilterPage";
import { createTextAttachmentPage } from "./TextAttachmentPage";
import { createThreadListPage } from "./ThreadListPage";
import "./ChatScreen.css";

const NEW_PLACEHOLDER = "最初の投稿を入力";
const THREAD_PLACEHOLDER = "返信を入力";
const MENTION_CHANGED = "編集では@呼びかけを変えられません。\n呼びかけを足すときは新しい投稿で送ってください。";
const ALREADY_READ = "相手が読んだので直せません。\n訂正は新しい投稿で送ってください。";
/** コピーできた印を見せてから、メニューを閉じるまでの時間。 */
const COPY_SETTLE_MILLISECONDS = 700;
const EDGE_PIXELS = 600;

type Open = { id: string; state: ThreadState; title: string | null; hasOlder: boolean; hasNewer: boolean; loadingOlder: boolean; loadingNewer: boolean };

function fetchPage(id: string, cursor: Cursor = {}): Promise<ThreadPage> {
  const query = new URLSearchParams(Object.entries(cursor).map(([key, value]) => [key, String(value)]));
  return call<ThreadPage>(`/api/threads/${id}?${query}`);
}

async function ensureProfiles(posts: readonly Post[]): Promise<void> {
  if (posts.some((p) => !knowsProfile(p.author))) await loadProfiles();
}

export type ChatScreen = {
  element: HTMLElement;
  /** Androidの戻る操作。重ねて開いたものを1つ閉じ、閉じるものが無ければfalseを返して、前の画面へ戻るのをアプリに任せる。 */
  back: () => boolean;
  open: (route: Route) => void;
  dispose: () => void;
};

export function createChatScreen(me: Me): ChatScreen {
  const screen = document.createElement("main");
  screen.className = "chat-screen";
  screen.setAttribute("aria-label", "atto");

  let summaries: ThreadSummary[] = [];
  /** 開いているスレッド。スレッドの画面のほかではnull。 */
  let open: Open | null = null;
  let filter: ThreadFilter = NO_FILTER;
  let page: { element: HTMLElement; settings?: SettingsPage; leave?: () => void } | null = null;

  const viewer = createFigureViewer(() => {});
  const documentViewer = createDocumentViewer();
  setAttachmentOpeners({ document: documentViewer.open, zoom: viewer.open });
  const confirm = createConfirmDialog(() => {});
  const notice = document.createElement("p");
  notice.className = "chat-notice";
  notice.setAttribute("role", "alert");
  notice.hidden = true;
  const showError = (e: unknown) => {
    notice.textContent = errorText(e);
    notice.hidden = false;
    play(notice, "shake");
  };

  const linkOf = (id: string) => `${location.origin}/#/t/${id}`;
  async function copyLink(id: string, item: HTMLElement): Promise<void> {
    await copyWithFeedback(linkOf(id), item);
    await new Promise((resolve) => setTimeout(resolve, COPY_SETTLE_MILLISECONDS));
  }
  async function setState(id: string, state: ThreadState): Promise<void> {
    try {
      await postJson(`/api/threads/${id}/state`, { state });
      // アーカイブしたスレッドはOpenの一覧から消えるので、アーカイブしたら一覧へ移る。戻したときはその場に留まる。
      if (open?.id === id) {
        if (state === "archived") go({ view: "list", state: "open" });
        else showState(state);
      }
    } catch (e) {
      showError(e);
    }
  }

  async function remove(id: string): Promise<void> {
    try {
      await call(`/api/threads/${id}`, { method: "DELETE" });
      if (open?.id === id) go({ view: "list", state: "open" }, { replace: true });
    } catch (e) {
      showError(e);
    }
  }
  function askExit(): void {
    confirm.open({
      title: "アプリを終了しますか？",
      message: "終了しても、メンションの通知は届きます。",
      action: "終了",
      danger: false,
      onConfirm: exitApp,
    });
  }
  function askDelete(): void {
    const target = open;
    if (!target) return;
    confirm.open({
      title: "本当に削除しますか？",
      message: "スレッドの投稿もすべて消え、元に戻せません。",
      action: "削除",
      onConfirm: () => void remove(target.id),
    });
  }

  async function rename(id: string, title: string): Promise<void> {
    try {
      const thread = await call<Thread>(`/api/threads/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
      if (open?.id === id) open.title = thread.title;
    } catch (e) {
      showError(e);
    }
  }
  function askName(): void {
    const target = open;
    if (!target) return;
    const summary = summaries.find((t) => t.id === target.id);
    const current = target.title ?? [...derivedTitle(summary?.first_body ?? null)].slice(0, MAX_TITLE_LENGTH).join("");
    confirm.open({
      title: "スレッドの名前",
      message: "空にすると最初の投稿の1行目を表示します。",
      action: "保存",
      danger: false,
      field: { label: "スレッドの名前", value: current, placeholder: summary ? titleOf({ ...summary, title: null }) : "", maxLength: MAX_TITLE_LENGTH },
      onConfirm: (_, value) => {
        if (value !== current) void rename(target.id, value);
      },
    });
  }

  async function setIcon(id: string, icon: string | null): Promise<void> {
    try {
      await call<Thread>(`/api/threads/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ icon }) });
    } catch (e) {
      showError(e);
    }
  }
  const iconSheet = createBottomSheet("スレッドのアイコン");
  const iconFile = document.createElement("input");
  iconFile.type = "file";
  iconFile.accept = "image/*";
  iconFile.hidden = true;
  let iconTarget: string | null = null;
  iconFile.addEventListener("change", async () => {
    const file = iconFile.files?.[0];
    const id = iconTarget;
    iconFile.value = "";
    if (!file || !id) return;
    if (file.size > MAX_ICON_BYTES) return showError(new Error(`アイコンの画像は${MAX_ICON_BYTES / 1024 / 1024}MBまでです。`));
    try {
      const uploaded = await uploadAttachment(file);
      await setIcon(id, attachmentPath(uploaded.id, uploaded.name));
    } catch (e) {
      showError(e);
    }
  });
  function askIcon(): void {
    const target = open;
    const summary = target && summaries.find((t) => t.id === target.id);
    if (!target || !summary) return;
    const items = [
      createMenuItem({
        icon: "edit",
        label: "文字にする",
        onSelect: () => {
          iconSheet.close();
          askIconCharacter(summary);
        },
      }),
      createMenuItem({
        icon: "photo",
        label: "画像を選ぶ",
        onSelect: () => {
          iconSheet.close();
          iconTarget = summary.id;
          iconFile.click();
        },
      }),
      ...(summary.icon === null
        ? []
        : [
            createMenuItem({
              icon: "refresh",
              label: "名前の最初の文字に戻す",
              onSelect: () => {
                iconSheet.close();
                void setIcon(summary.id, null);
              },
            }),
          ]),
    ];
    iconSheet.open(items);
  }
  function askIconCharacter(summary: ThreadSummary): void {
    const current = summary.icon !== null && characterProblem(summary.icon) === null ? summary.icon : "";
    confirm.open({
      title: "アイコンの文字",
      message: "絵文字も1文字として使えます。",
      action: "保存",
      danger: false,
      field: {
        label: "アイコンの文字",
        value: current,
        placeholder: iconOf({ ...summary, icon: null }),
        maxLength: 64,
        validate: (value) => {
          const problem = characterProblem(value);
          return problem === "length" ? "1文字で入力してください。" : problem === "blank" ? "空白はアイコンにできません。" : null;
        },
      },
      onConfirm: (_, value) => {
        if (value !== current) void setIcon(summary.id, value);
      },
    });
  }

  function leaveEdit(then: () => void): void {
    const status = composer.editStatus();
    if (status === "none") return then();
    if (status === "unchanged") {
      composer.cancelEdit();
      return then();
    }
    confirm.open({
      title: "編集をやめますか",
      message: "直した内容は保存されません。",
      action: "やめる",
      onConfirm: () => {
        composer.cancelEdit();
        then();
      },
    });
  }

  const sidebar = createSidebar({
    onList: () => leaveEdit(() => go({ view: "list", state: "open" })),
    onSettings: openSettings,
    onTheme: () => openPage({ element: createThemePage({ onBack: closePage }) }),
    onThread: (id) => leaveEdit(() => go({ view: "thread", id })),
    onVisibilityChange: () => {},
  });
  const header = createChatHeader({
    onOpenSidebar: () => sidebar.open(),
    onCopyLink: (item) => (open ? copyLink(open.id, item) : Promise.resolve()),
    onSetState: (state) => {
      if (open) void setState(open.id, state);
    },
    onRename: askName,
    onChangeIcon: askIcon,
    onDelete: askDelete,
    onShare: startSharing,
  });
  const list = createThreadListPage(me.id, {
    onOpenThread: (id, seq) => go({ view: "thread", id, ...(seq ? { seq } : {}) }),
    onOpenFilter: openFilter,
    onSelectState: (state) => go({ view: "list", state }, { replace: true }),
    onNewThread: () => go({ view: "new" }),
    onChangeFilter: setFilter,
  });
  const board = document.createElement("div");
  board.className = "chat-board";
  let listState: ThreadState = "open";
  board.append(list.element);
  function renderBoard(): void {
    if (view === "list") list.render(summaries, listState, filter);
  }
  function setFilter(next: ThreadFilter): void {
    filter = next;
    renderBoard();
  }

  /** 開いているスレッドのタグ。押すと、そのタグだけで絞り込んだ一覧へ移る。 */
  const tagRow = document.createElement("div");
  tagRow.className = "thread-tags";
  tagRow.setAttribute("aria-label", "タグ");
  function showTags(tags: readonly string[], state: ThreadState): void {
    tagRow.replaceChildren(
      ...tags.map((tag) => {
        const view = tagView(tag);
        return createChip({
          label: view.label,
          icon: view.icon,
          ariaLabel: `タグ「${tag}」で一覧を絞り込む`,
          onSelect: () => {
            filter = { ...NO_FILTER, tags: [tag] };
            go({ view: "list", state });
          },
        });
      }),
    );
    tagRow.hidden = tags.length === 0;
  }
  /** 入力欄で直している投稿の番号。 */
  let editingSeq: number | null = null;
  const conversation = createConversation((target) => viewer.open(target), tagRow, {
    // 直せるのは開いているスレッドの自分の投稿だけで、まだ誰も読んでいないことは投稿の並びが確かめる。
    canEdit: (post) => post.author === me.id && open?.state !== "archived",
    start: startEdit,
  });
  /** 送った投稿の文と添付を入力欄へ戻して直す。 */
  function startEdit(post: Post): void {
    notice.hidden = true;
    const { text, embeds } = splitHumanBody(post.body);
    const lineOf = new Map(embeds.map((e) => [e.attachment.id, e.line]));
    const bodyOf = (next: string, kept: readonly string[], added: readonly string[] = []) => joinHumanBody(next, [...kept.flatMap((id) => lineOf.get(id) ?? []), ...added]);
    composer.startEdit({
      text,
      attachments: embeds.map((e) => e.attachment),
      check: (next, kept) => (sameMentions(post.body, bodyOf(next, kept)) ? null : MENTION_CHANGED),
      onSave: async (next, kept, files) => {
        try {
          const added = await uploadAll(files);
          const saved = await call<Post>(`/api/threads/${post.thread_id}/posts/${post.seq}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ body: bodyOf(next, kept, added) }),
          });
          conversation.update(saved);
        } catch (e) {
          // 断られた理由は入力欄の上に示し、画面の上の通知には出さない。
          if (e instanceof HttpError && e.status === 422) throw new EditRefused(MENTION_CHANGED);
          if (e instanceof HttpError && e.status === 409) {
            // 保存と読まれるのが重なったときは読まれたほうが勝つ。読んだ記録を読み直し、編集のボタンを消す。
            if (open) await refreshReads(open);
            if (conversation.isRead(post.seq)) throw new EditRefused(ALREADY_READ, true);
          }
          showError(e);
          throw e;
        }
      },
      onEnd: () => {
        editingSeq = null;
        conversation.setEditing(null);
      },
    });
    editingSeq = post.seq;
    conversation.setEditing(post.seq);
  }
  /** 読んだ記録を映す。直している途中の投稿を相手が読んだら、保存を止めて理由を示す。 */
  function showReads(reads: readonly Read[]): void {
    conversation.setReads(reads);
    if (editingSeq !== null && conversation.isRead(editingSeq)) composer.lockEdit(ALREADY_READ);
  }
  const composer = createComposer(async (text, files) => {
    notice.hidden = true;
    try {
      const target = open;
      const embeds = await uploadAll(files);
      const body = [text, ...embeds].filter(Boolean).join("\n\n");
      if (target) {
        const post = await postJson<Post>(`/api/threads/${target.id}/posts`, { body });
        void enqueue((current) => showSent(current, post)).catch(showError);
      } else {
        const { thread } = await postJson<{ thread: Thread }>("/api/threads", { body });
        go({ view: "thread", id: thread.id }, { replace: true });
        // 遷移で新しいスレッドの画面の書きかけとして預けた分は、いま送ったものである。
        for (const item of drafts.get("new")?.files ?? []) if (typeof item.attachment.previewUrl === "string") URL.revokeObjectURL(item.attachment.previewUrl);
        drafts.delete("new");
      }
    } catch (e) {
      showError(e);
      throw e;
    }
  }, () => conversation.authors(), (attach) =>
    openPage({
      element: createTextAttachmentPage({
        onAttach: (file) => {
          attach(file);
          closePage();
        },
        onBack: closePage,
      }),
    }),
    { enabled: me.voice_enabled === true, threadId: () => open?.id ?? null },
  );
  const archived = document.createElement("p");
  archived.className = "chat-archived";
  archived.textContent = "アーカイブしたスレッドです";
  const toBottom = createScrollToBottom(conversation.element, {
    exists: () => open?.hasNewer === true,
    jump: () => void enqueue(showLatest).catch(showError),
  });
  const footer = document.createElement("div");
  footer.className = "chat-footer";
  const shareBar = createShareBar({ onCancel: stopSharing, onSubmit: () => void makeShareHtml() });
  footer.append(notice, toBottom.element, composer.element, archived, shareBar.element);
  /** スレッドを読み込んでいる間、画面の上端を流れる細い線。押した行が受け付けられたことを、画面が替わる前に示す。 */
  const progress = document.createElement("div");
  progress.className = "chat-progress";
  progress.setAttribute("aria-hidden", "true");
  const empty = document.createElement("div");
  empty.className = "chat-empty-space";
  empty.setAttribute("aria-label", "新しいスレッド");
  const banner = createArrivalBanner(me.id);
  prepareDesktopAlerts();
  screen.append(header.element, board, conversation.element, empty, footer, progress, sidebar.element, viewer.element, documentViewer.element, confirm.element, iconSheet.element, iconFile, banner.element);

  let sharing = false;
  let shareRange: readonly [number, number] | null = null;
  function startSharing(): void {
    if (!open) return;
    if (inAndroidApp) {
      notice.textContent = "この操作はブラウザからしか行えません";
      notice.hidden = false;
      play(notice, "shake");
      return;
    }
    sharing = true;
    shareRange = null;
    notice.hidden = true;
    composer.element.hidden = true;
    archived.hidden = true;
    shareBar.element.hidden = false;
    conversation.startSelecting((range) => {
      shareRange = range;
      shareBar.setRange(range);
    });
  }
  function stopSharing(): void {
    if (!sharing) return;
    sharing = false;
    shareRange = null;
    conversation.stopSelecting();
    shareBar.setBusy(false);
    shareBar.element.hidden = true;
    if (open) showState(open.state);
  }
  async function makeShareHtml(): Promise<void> {
    const range = shareRange;
    if (!open || !range) return;
    const id = open.id;
    shareBar.setBusy(true);
    try {
      const page = await call<ThreadPage>(`/api/threads/${id}?after=0&limit=1`);
      const title = titleOf({ title: page.thread.title, first_body: page.posts[0]?.body ?? null });
      const html = await buildShareHtml(conversation.selectedPosts(), title, range);
      const label = range[0] === range[1] ? `${range[0]}` : `${range[0]}-${range[1]}`;
      saveHtml(`${title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 40)}_${label}.html`, html);
      stopSharing();
    } catch (e) {
      shareBar.setBusy(false);
      showError(e);
    }
  }

  function showState(state: ThreadState): void {
    if (open) open.state = state;
    header.setState(state);
    composer.element.hidden = sharing || state === "archived";
    archived.hidden = sharing || state !== "archived";
    // アーカイブしたスレッドには入力欄が無いので、直している途中ならやめ、編集のボタンも出し直す。
    if (state === "archived") composer.cancelEdit();
    conversation.setEditing(editingSeq);
  }

  let view: ChatHeaderView | null = null;
  function setView(next: ChatHeaderView): void {
    if (next === view) return;
    view = next;
    header.setView(next);
    sidebar.setCurrent(next === "list" ? "list" : null);
    const onBoard = next === "list";
    board.hidden = !onBoard;
    conversation.element.hidden = next !== "thread";
    empty.hidden = next !== "new";
    footer.hidden = onBoard;
    composer.setPlaceholder(next === "new" ? NEW_PLACEHOLDER : THREAD_PLACEHOLDER);
  }

  /**
   * 書きかけはスレッドごとに持ち、別のスレッドへ書きかけが持ち越されないようにする。
   * 端末には残さず、画面を開いている間だけ覚える。
   */
  const drafts = new Map<string, Draft>();
  let draftKey = "new";
  function switchDraft(route: Route): void {
    if (route.view !== "new" && route.view !== "thread") return;
    const key = route.view === "new" ? "new" : route.id;
    if (key === draftKey) return;
    drafts.set(draftKey, composer.takeDraft());
    draftKey = key;
    const draft = drafts.get(key);
    if (draft) composer.restoreDraft(draft);
  }

  /** 遷移が重なったとき、古い読み込みの結果で画面を上書きしない。 */
  let loading = 0;
  async function show(route: Route): Promise<void> {
    const ticket = ++loading;
    notice.hidden = true;
    stopSharing();
    // 直している途中で別の画面へ移ったら、直すのをやめる。
    composer.cancelEdit();
    switchDraft(route);
    sidebar.setCurrentThread(route.view === "thread" ? route.id : null);
    screen.dataset.loading = String(route.view === "thread");
    if (open) noteSeen(open.id);
    if (route.view !== "thread") {
      open = null;
      conversation.clear();
      if (route.view === "list") listState = route.state;
      setView(route.view);
      showState("open");
      board.scrollTop = 0;
      renderBoard();
      return;
    }
    try {
      const [older, latest] = await Promise.all([
        route.seq ? fetchPage(route.id, { before: route.seq }) : null,
        fetchPage(route.id, route.seq ? { after: route.seq - 1 } : {}),
      ]);
      const posts = [...(older?.posts ?? []), ...latest.posts];
      await ensureProfiles(posts);
      const reads = await call<Read[]>(`/api/threads/${route.id}/reads?from=${posts[0]?.seq ?? 1}`);
      if (ticket !== loading) return;
      const { thread } = latest;
      open = { id: thread.id, state: thread.state, title: thread.title, hasOlder: (older ?? latest).has_older, hasNewer: latest.has_newer, loadingOlder: false, loadingNewer: false };
      setView("thread");
      showState(thread.state);
      showTags(thread.tags, thread.state);
      conversation.clear();
      conversation.append(posts, "keep");
      showReads(reads);
      conversation.reveal(route.seq);
      if (route.seq) settle({ view: "thread", id: route.id });
      toBottom.refresh();
      fillEdges();
      if (open) markSeen(open);
      void catchUp().catch(showError);
    } catch (e) {
      if (ticket === loading) showError(e);
    } finally {
      if (ticket === loading) screen.dataset.loading = "false";
    }
  }

  let queue: Promise<unknown> = Promise.resolve();
  function enqueue(job: (target: Open) => Promise<void>): Promise<void> {
    const target = open;
    const run = queue.then(() => (target && open === target ? job(target) : undefined));
    queue = run.catch(() => {});
    return run;
  }

  async function refreshReads(target: Open): Promise<void> {
    const reads = await call<Read[]>(`/api/threads/${target.id}/reads?from=${conversation.first() || 1}`);
    if (open === target) showReads(reads);
  }

  async function showLatest(target: Open): Promise<void> {
    const page = await fetchPage(target.id);
    await ensureProfiles(page.posts);
    if (open !== target) return;
    conversation.clear();
    conversation.append(page.posts, "keep");
    target.hasOlder = page.has_older;
    target.hasNewer = page.has_newer;
    conversation.reveal();
    toBottom.refresh();
    await refreshReads(target);
  }

  async function showSent(target: Open, post: Post): Promise<void> {
    if (!target.hasNewer && post.seq > conversation.last() + 1) await appendNewer(target);
    if (open !== target) return;
    if (target.hasNewer) await showLatest(target);
    else conversation.append([post], "bottom");
    conversation.reveal();
  }

  function loadOlder(): void {
    const target = open;
    if (!target?.hasOlder || target.loadingOlder) return;
    target.loadingOlder = true;
    void enqueue(async () => {
      const page = await fetchPage(target.id, { before: conversation.first() });
      await ensureProfiles(page.posts);
      if (open !== target) return;
      conversation.prepend(page.posts);
      target.hasOlder = page.has_older;
      await refreshReads(target);
    })
      .finally(() => (target.loadingOlder = false))
      .then(fillEdges, showError);
  }

  async function appendNewer(target: Open, arrival = true): Promise<void> {
    const page = await fetchPage(target.id, { after: conversation.last() });
    await ensureProfiles(page.posts);
    if (open !== target) return;
    target.hasNewer = page.has_newer;
    if (page.posts.length === 0) return;
    const stick = arrival && conversation.nearBottom();
    conversation.append(page.posts, stick ? "arrival" : "keep");
    if (arrival && !stick) toBottom.notify();
    toBottom.refresh();
    if (page.posts.some((p) => p.author !== me.id && mentions(p.body, me.id))) haptic("tick");
    markSeen(target);
    await refreshReads(target);
  }

  function loadNewer(): void {
    const target = open;
    if (!target?.hasNewer || target.loadingNewer) return;
    target.loadingNewer = true;
    void enqueue((target) => appendNewer(target, false))
      .finally(() => (target.loadingNewer = false))
      .then(fillEdges, showError);
  }

  function fillEdges(): void {
    if (view !== "thread" || !open) return;
    const { scrollTop, scrollHeight, clientHeight } = conversation.element;
    if (scrollTop < EDGE_PIXELS) loadOlder();
    if (scrollHeight - scrollTop - clientHeight < EDGE_PIXELS) loadNewer();
  }
  conversation.element.addEventListener("scroll", fillEdges, { passive: true });

  /**
   * 検索と設定は、いまの画面の上に重ねて開く。開いている間、下の画面は操作できない。
   * 開くページは右から入る。
   */
  function openPage(next: NonNullable<typeof page>): void {
    removePage(false);
    page = next;
    for (const part of [header.element, board, conversation.element, empty, footer]) part.inert = true;
    screen.insertBefore(next.element, sidebar.element);
    play(next.element, "forward");
  }

  /** 重ねたページを閉じる。下の画面へ戻るときは、ページを右へ送り出してから取り除く。 */
  function closePage(): void {
    removePage(true);
  }

  /** 別のページに替わるときは、入ってくるページと重ならないよう、送り出さずにすぐ取り除く。 */
  function removePage(animate: boolean): void {
    if (!page) return;
    page.settings?.dispose();
    if (animate) leave(page.element);
    else page.element.remove();
    page = null;
    for (const part of [header.element, board, conversation.element, empty, footer]) part.inert = false;
  }

  function openFilter(): void {
    openPage({ element: createThreadFilterPage(summaries, filter, { onChange: setFilter, onBack: closePage }) });
  }

  function openSettings(): void {
    const settings = createSettingsPage({
      onBack: closePage,
      confirm: (request) => confirm.open(request),
    });
    openPage({ element: settings.element, settings, leave: closePage });
  }

  /** サイドバーと検索のスレッドの一覧。投稿や状態の変化が続けて届いても、まとめて1回読み直す。 */
  let refreshTimer: number | undefined;
  function markSeen(target: Open): void {
    if (document.visibilityState !== "visible") return;
    noteSeen(target.id);
    postJson(`/api/threads/${target.id}/seen`, {}).catch((e) => console.warn("marking seen failed", e));
  }
  const markSeenOnReturn = () => {
    if (open && view === "thread") markSeen(open);
  };
  document.addEventListener("visibilitychange", markSeenOnReturn);

  function noteSeen(id: string): void {
    const summary = summaries.find((t) => t.id === id);
    if (summary) summary.seen_seq = summary.last_seq;
  }

  async function refreshThreads(): Promise<void> {
    summaries = await call<ThreadSummary[]>("/api/threads?state=all");
    if (summaries.some((t) => t.last_author !== null && !knowsProfile(t.last_author))) await loadProfiles();
    // エージェントがタグを直したり、ほかの端末でスレッドをアーカイブしたりしたら、開いているスレッドにも映す。
    const current = open && summaries.find((t) => t.id === open!.id);
    if (current) {
      open!.title = current.title;
      showTags(current.tags, current.state);
      if (current.state !== open!.state) showState(current.state);
    }
    renderBoard();
    sidebar.setThreads(recentThreads(summaries).map((t) => ({ id: t.id, title: titleOf(t), icon: iconOf(t) })));
    const arrived = await arrivalIn(summaries);
    if (arrived) announce(arrived.thread, arrived.post);
  }

  let lastSeqs: Map<string, number> | null = null;
  async function arrivalIn(threads: readonly ThreadSummary[]): Promise<{ thread: ThreadSummary; post: Post } | null> {
    const before = lastSeqs;
    lastSeqs = new Map(threads.map((t) => [t.id, t.last_seq ?? 0]));
    if (!before) return null;
    let newest: { thread: ThreadSummary; post: Post } | null = null;
    try {
      for (const thread of threads) {
        let after = before.get(thread.id) ?? 0;
        while (after < (thread.last_seq ?? 0)) {
          const { posts } = await fetchPage(thread.id, { after });
          if (posts.length === 0) break;
          await ensureProfiles(posts);
          for (const post of posts) {
            if (post.author !== me.id && mentions(post.body, me.id) && (!newest || post.created_at > newest.post.created_at)) newest = { thread, post };
          }
          after = posts.at(-1)!.seq;
        }
      }
    } catch (e) {
      lastSeqs = before;
      throw e;
    }
    return newest;
  }

  const tabTitle = document.title;
  function announce(thread: ThreadSummary, post: Post): void {
    const hidden = document.visibilityState === "hidden";
    const away = isAway();
    if (open?.id === thread.id && !open.hasNewer && !page && !away) return;
    // PCのブラウザで別のタブを見ている間は、タブの題に印を付け、戻るまで残す。
    if (hidden) document.title = `● ${tabTitle}`;
    haptic("tick");
    chime();
    const openPost = () => {
      removePage(false);
      closeOpenSheets();
      if (sidebar.isOpen()) sidebar.close();
      leaveEdit(() => go({ view: "thread", id: thread.id, seq: post.seq }));
    };
    if (away) toast({ title: titleOf(thread), body: `${displayName(post.author)}: ${plainText(post.body)}`, tag: thread.id }, openPost);
    banner.show(thread, post, openPost);
  }
  const clearTabMark = () => {
    if (document.visibilityState === "visible") document.title = tabTitle;
  };
  document.addEventListener("visibilitychange", clearTabMark);

  /** 開いているスレッドの、まだ出していない投稿を読んで末尾へ足す。末尾を見ていなければ、末尾へ送るボタンに点を付ける。 */
  function catchUp(): Promise<void> {
    return enqueue(async (target) => {
      if (target.hasNewer) return toBottom.notify();
      await appendNewer(target);
      fillEdges();
    });
  }
  const scheduleRefresh = () => {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => void refreshThreads().catch(showError), 300);
  };

  const stop = onFrame(async (f) => {
    if (f.type === "post" || f.type === "thread" || f.type === "edit" || f.type === "deleted") scheduleRefresh();
    if (f.type === "deleted" && open?.id === f.id) go({ view: "list", state: "open" }, { replace: true });
    if (f.type === "edit" && open && f.thread_id === open.id) {
      const id = open.id;
      const post = await call<Post>(`/api/threads/${id}/posts/${f.seq}`);
      if (open?.id === id) conversation.update(post);
    }
    if (f.type === "read" && open && f.thread_id === open.id) await refreshReads(open);
    if (f.type === "post" && open && f.thread_id === open.id && f.seq > conversation.last()) await catchUp().catch(showError);
    if (f.type === "thread" && open && f.id === open.id) showState(f.state as ThreadState);
  });
  // 出来事を取りこぼしたかもしれないとき（背面から戻った・繋ぎ直した）は、出来事を待たずに読み直す。
  // 回線が戻りきっていなければ失敗するが、繋ぎ直せたときにもう一度呼ばれるので、誤りは画面に出さない。
  const stopSync = onSync(() => {
    const quiet = (e: unknown) => console.warn("resync failed", e);
    refreshThreads().catch(quiet);
    catchUp().catch(quiet);
    if (open) refreshReads(open).catch(quiet);
  });
  const stopProfiles = onProfilesChange(() => {
    conversation.redraw();
    renderBoard();
  });

  sidebar.bindSwipe(screen, () => !page && !hasOpenSheet() && !confirm.isOpen() && !viewer.isOpen() && !documentViewer.isOpen());
  onRouteChange(() => void show(currentRoute()));
  void show(currentRoute());
  void refreshThreads().catch(showError);
  // 「n分前」は投稿が届かなくても古くなるので、開いている間は1分ごとに描き直す。
  const clock = window.setInterval(renderBoard, 60_000);

  return {
    element: screen,
    open(route) {
      removePage(false);
      closeOpenSheets();
      if (confirm.isOpen()) confirm.close();
      if (viewer.isOpen()) viewer.close();
      if (documentViewer.isOpen()) documentViewer.close();
      if (sidebar.isOpen()) sidebar.close();
      leaveEdit(() => openOverList(route));
    },
    back() {
      // メニューはその下のサイドバーなどより先に閉じる。
      if (closeOpenSheets()) return true;
      if (confirm.isOpen()) confirm.close();
      else if (viewer.isOpen()) viewer.close();
      else if (documentViewer.isOpen()) documentViewer.close();
      else if (page?.settings?.goBack()) return true;
      else if (page) (page.leave ?? closePage)();
      else if (sidebar.isOpen()) sidebar.close();
      else if (composer.editStatus() !== "none") leaveEdit(() => {});
      else if (view === "thread" || view === "new") backToList();
      else if (inAndroidApp) askExit();
      else return false;
      return true;
    },
    dispose() {
      stop();
      stopSync();
      stopProfiles();
      banner.hide();
      document.removeEventListener("visibilitychange", clearTabMark);
      document.removeEventListener("visibilitychange", markSeenOnReturn);
      document.title = tabTitle;
      removePage(false);
      window.clearTimeout(refreshTimer);
      window.clearInterval(clock);
    },
  };
}
