(() => {
  'use strict';

  // 展開ボタン（data-testid で直接探す。Jira 側で testid が変わったらここを直す）
  const DESCRIPTION_TOGGLE = "button[data-testid='description-field.description-truncation.toggle']";
  const CHILD_SHOW_ALL = "button[data-testid='child-issues-panel.show-all']";
  // リンクされた作業項目の「すべて表示」。testid がボタン自体ではなく包む要素に付いていても中のボタンを押す
  const ISSUE_LINKS_SHOW_ALL = "[data-testid='issue-view-content-issue-links.show-all']";
  const CLICKABLE = 'button, [role="button"], a';

  // 折りたたみボタンを隠すための文言（従来どおり）
  const COLLAPSE_PATTERNS = [
    /サブタスクの表示を減らす/,
    /Show less (subtasks|child work items)/i,
    /詳細説明を非表示/,
    /^(Show less|See less)$/i,
  ];
  const COLLAPSE_CANDIDATES = 'button, a, [role="button"], [role="link"]';

  const HIDDEN_ATTR = 'data-jira-collapse-hidden';
  const STYLE_ID = 'jira-auto-expand-style';
  const DEBOUNCE_MS = 150; // DOM 変化が落ち着いてから実行
  const MAX_WAIT_MS = 500; // 変化が続いても最低この間隔で実行

  // 設定（options.html で変更し、chrome.storage.sync に保存）
  const DEFAULT_SETTINGS = {
    enabled: true, // 全体のオンオフ
    expandDescription: true, // 説明の「さらに表示」を押す
    expandChildIssues: true, // 子課題の「すべて表示」を押す
    expandIssueLinks: true, // リンクされた作業項目の「すべて表示」を押す
    hideCollapseButtons: true, // 「表示を減らす」などの折りたたみボタンを隠す
  };
  let settings = { ...DEFAULT_SETTINGS };

  // 展開ボタンを押す判断のための待ち時間
  const SETTLE_MS = 800; // ボタンが現れてから最初に押すまで待つ（読み込み直後はまだ押しても反応しないことがある）
  const VERIFY_MS = 1200; // 押してから開いたかどうかを確かめるまで待つ（押し直すたびに 1 倍、2 倍、3 倍…と延ばす）
  // 開いたと確かめられないときに押す上限（1 ページ・1 種類あたり）。
  // aria-expanded があれば開いたかどうかが確実にわかるので多めに、ないときは開閉を繰り返さないよう少なめにする
  const MAX_CLICKS_WITH_ARIA = 6;
  const MAX_CLICKS_WITHOUT_ARIA = 3;

  // ページ（課題）ごとに、展開ボタンの状態を種類別に覚える。
  // aria-expanded が付かないボタンでも、開いたと確かめられたらもう押さないので開閉を繰り返さない。
  // 読み込み直後で押しても反応しなかったときは、上限まで押し直す。
  // 別の課題を開いたら覚えた内容を捨てる。URL の一部だけ（追跡用のパラメーターなど）の変化では捨てない。
  let pageKey = '';
  let expandState = new Map(); // 種類 → { firstSeenAt, clicks, label, at, hadAria, container, baseline, done }

  function currentPageKey() {
    // /browse/KEY-1 は pathname で、ボードの ?selectedIssue=KEY-1 はその値で区別する
    const selected = new URLSearchParams(location.search).get('selectedIssue') || '';
    return location.pathname + '|' + selected;
  }

  function syncPage() {
    const key = currentPageKey();
    if (key !== pageKey) {
      pageKey = key;
      expandState = new Map();
    }
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const parent = document.head || document.documentElement;
    if (!parent) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      [${HIDDEN_ATTR}="true"] {
        display: none !important;
        pointer-events: none !important;
      }
    `;
    parent.appendChild(style);
  }

  // 隠したボタンをすべて元に戻す（設定でオフにしたとき）
  function unhideAll() {
    for (const el of document.querySelectorAll(`[${HIDDEN_ATTR}]`)) {
      el.removeAttribute(HIDDEN_ATTR);
    }
  }

  // textContent はレイアウト計算を起こさない（innerText は起こす）
  function getLabel(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function isCollapseLabel(text) {
    return text !== '' && COLLAPSE_PATTERNS.some((p) => p.test(text));
  }

  function hide(el) {
    if (!settings.hideCollapseButtons) return;
    if (el.getAttribute(HIDDEN_ATTR) !== 'true') {
      el.setAttribute(HIDDEN_ATTR, 'true');
    }
  }

  // ボタンのまわりで、開くと増えるもの（要素の数・文字数・高さ）を測るための入れ物
  function findContainer(el) {
    let node = el.parentElement;
    for (let depth = 0; node && node !== document.body && depth < 6; depth += 1) {
      if (node.getElementsByTagName('*').length >= 30) return node;
      if (!node.parentElement || node.parentElement === document.body) return node;
      node = node.parentElement;
    }
    return node || el;
  }

  function measure(container) {
    return {
      count: container.getElementsByTagName('*').length,
      text: (container.textContent || '').length,
      height: container.offsetHeight || 0,
    };
  }

  function hasGrown(container, baseline) {
    const now = measure(container);
    return now.count > baseline.count || now.text > baseline.text + 20 || now.height > baseline.height + 8;
  }

  function press(state, el, label, now) {
    state.clicks += 1;
    state.label = label;
    state.at = now;
    state.hadAria = el.hasAttribute('aria-expanded');
    state.container = findContainer(el);
    state.baseline = measure(state.container);
    el.click();
  }

  // 展開ボタンの扱い（説明・子課題で共通）
  //  1. aria-expanded="true" か折りたたみ側の文言 → 閉じる側なので隠す（開いたと確定）
  //  2. 読み込みが終わり、ボタンが現れてから SETTLE_MS 待って押し、押したときの文言とまわりの大きさを覚える
  //  3. 押したあとで文言が変わった、またはまわりの要素・文字・高さが増えた → 開いたと確定
  //     （文言が変わっていればそのボタンは閉じる側なので隠す）
  //  4. VERIFY_MS 待っても開いた様子がない → 押しても反応しなかったとみなして押し直す（上限まで）
  //  5. 確定したあとは二度と押さない
  // testid の付いた要素がボタンでなければ、中のボタンを対象にする
  function toClickable(el) {
    if (el.matches(CLICKABLE)) return el;
    return el.querySelector(CLICKABLE) || el;
  }

  function handleExpandButtons(kind, selector, root, now) {
    let state = expandState.get(kind);

    for (const found of root.querySelectorAll(selector)) {
      const el = toClickable(found);
      const label = getLabel(el);

      if (!state) {
        state = { firstSeenAt: now, clicks: 0, label: '', at: 0, hadAria: false, container: null, baseline: null, done: false };
        expandState.set(kind, state);
      }

      if (el.getAttribute('aria-expanded') === 'true' || isCollapseLabel(label)) {
        state.done = true;
        hide(el);
        continue;
      }

      if (state.done) {
        if (state.clicks > 0 && label !== state.label) hide(el);
        continue;
      }

      if (state.clicks === 0) {
        // ページの読み込み（load）が終わり、ボタンが現れてから SETTLE_MS たってから押す
        if (document.readyState !== 'complete' || now - state.firstSeenAt < SETTLE_MS || el.disabled) continue;
        press(state, el, label, now);
        continue;
      }

      if (label !== state.label) {
        state.done = true;
        hide(el);
        continue;
      }

      if (now - state.at < VERIFY_MS * state.clicks) continue;

      // aria-expanded があるボタンは false のままなら反応していない。ないボタンはまわりの変化で判断する
      const container = state.container && state.container.isConnected ? state.container : findContainer(el);
      const opened = state.hadAria ? false : hasGrown(container, state.baseline);
      const maxClicks = state.hadAria ? MAX_CLICKS_WITH_ARIA : MAX_CLICKS_WITHOUT_ARIA;
      if (opened || state.clicks >= maxClicks || el.disabled) {
        state.done = true;
        continue;
      }
      press(state, el, label, now);
    }
  }

  function run() {
    if (!settings.enabled) return;
    const root = document.body;
    if (!root) return;

    if (settings.hideCollapseButtons) ensureStyle();
    syncPage();
    const now = Date.now();

    if (settings.expandDescription) {
      handleExpandButtons('description', DESCRIPTION_TOGGLE, root, now);
    }

    if (settings.expandChildIssues) {
      handleExpandButtons('childIssues', CHILD_SHOW_ALL, root, now);
    }

    if (settings.expandIssueLinks) {
      handleExpandButtons('issueLinks', ISSUE_LINKS_SHOW_ALL, root, now);
    }

    // その他の折りたたみボタンも従来どおり隠す
    if (settings.hideCollapseButtons) {
      for (const el of root.querySelectorAll(COLLAPSE_CANDIDATES)) {
        if (el.getAttribute(HIDDEN_ATTR) === 'true') continue;
        if (isCollapseLabel(getLabel(el))) hide(el);
      }
    }
  }

  // debounce（最大待ち時間つき）。変化が続く画面でも実行が止まらないようにする
  let debounceTimer = 0;
  let firstPendingAt = 0;
  function scheduleRun() {
    const now = Date.now();
    if (!firstPendingAt) firstPendingAt = now;
    clearTimeout(debounceTimer);
    const wait = Math.max(0, Math.min(DEBOUNCE_MS, firstPendingAt + MAX_WAIT_MS - now));
    debounceTimer = setTimeout(() => {
      firstPendingAt = 0;
      run();
    }, wait);
  }

  function startObservers() {
    run();

    const observer = new MutationObserver(scheduleRun);
    observer.observe(document.documentElement, { childList: true, subtree: true });

    // リロード直後の遅延マウント対策（最初の約6秒は高頻度、その後は低頻度）
    let ticks = 0;
    const fastTimer = setInterval(() => {
      run();
      ticks += 1;
      if (ticks >= 20) clearInterval(fastTimer);
    }, 300);

    // 属性や文言だけの変化は observer で拾わないので定期実行で補う
    setInterval(run, 1500);
  }

  // 設定が変わったとき。オフにした機能は元に戻し、オンにした機能はこのページでもう一度動かす
  function applySettings(next) {
    const prev = settings;
    settings = { ...DEFAULT_SETTINGS, ...next };

    const wasHiding = prev.enabled && prev.hideCollapseButtons;
    const nowHiding = settings.enabled && settings.hideCollapseButtons;
    if (wasHiding && !nowHiding) unhideAll();

    const turnedOn = (key) => settings.enabled && settings[key] && !(prev.enabled && prev[key]);
    if (turnedOn('expandDescription')) expandState.delete('description');
    if (turnedOn('expandChildIssues')) expandState.delete('childIssues');
    if (turnedOn('expandIssueLinks')) expandState.delete('issueLinks');

    run();
  }

  function loadSettings(callback) {
    const storage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync;
    if (!storage) {
      callback();
      return;
    }
    storage.get(DEFAULT_SETTINGS, (stored) => {
      settings = { ...DEFAULT_SETTINGS, ...(stored || {}) };
      callback();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      const next = { ...settings };
      for (const [key, change] of Object.entries(changes)) {
        if (key in DEFAULT_SETTINGS) next[key] = change.newValue;
      }
      applySettings(next);
    });
  }

  function start() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObservers, { once: true });
    } else {
      startObservers();
    }
    window.addEventListener('load', run, { once: true });
  }

  loadSettings(start);
})();
